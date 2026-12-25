import React, { useEffect, useMemo, useState } from 'react';
import {
  CancelInvoice,
  CheckPaymentStatus,
  CreatePaymentTransaction,
  CreateSubscriptionInvoice,
  GetPaymentMethods,
  GetPlans,
  RefreshCurrentUser,
  ValidateVoucher,
} from '../../bindings/github.com/kodahq-cloud/api/app';
import * as domain from '../../bindings/github.com/kodahq-cloud/api/internal/domain/models';
import { BrowserOpenURL } from '../lib/wails';
import { QrCodeImage } from './QrCodeImage';
import { useI18n } from '../utils/i18n';
import { safeWindowOpen } from '../utils/safeOpenUrl';

export interface PlanSelectionModalProps {
  isOpen: boolean;
  includeFree?: boolean;
  isOnboarding?: boolean;
  isRenewal?: boolean;
  onClose?: () => void;
  onSelectFree?: () => void;
  onInvoicesChanged?: () => void;
  onPaymentCompleted?: (updatedUser?: domain.User | null) => void;
}

interface PlanOption {
  id: string;
  plan_id: string;
  name: string;
  type: string;
  billing_period: string;
  duration_days: number;
  original_price_per_seat: number;
  discounted_price_per_seat: number;
  discount_percentage: number;
  currency: string;
  features: string[];
  products?: string[];
}

function getPlanDescription(plan: PlanOption, t: (key: string, fallback: string) => string): string {
  if (plan.type === 'free') {
    return t(
      'subscription.planFreeDesc',
      'Offline-first for personal use in 1 default workspace without cloud sync.'
    );
  }
  if (plan.billing_period === 'yearly') {
    return t(
      'subscription.planProYearlyDesc',
      'Full Pro features billed yearly — save up to 2 months.'
    );
  }
  return t(
    'subscription.planProMonthlyDesc',
    'Cloud sync, unlimited workspaces & flexible team collaboration billed monthly.'
  );
}

export const PlanSelectionModal: React.FC<PlanSelectionModalProps> = ({
  isOpen,
  includeFree = false,
  isOnboarding = false,
  isRenewal = false,
  onClose,
  onSelectFree,
  onInvoicesChanged,
  onPaymentCompleted,
}) => {
  const { t } = useI18n();
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<string>(includeFree ? 'plan_free_monthly' : 'plan_pro_monthly');
  const [paymentMethods, setPaymentMethods] = useState<domain.PaymentFeeItem[]>([]);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<string>('');
  const [isLoadingPlans, setIsLoadingPlans] = useState<boolean>(false);
  const [isLoadingMethods, setIsLoadingMethods] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState<number>(0);
  const [planTab, setPlanTab] = useState<'free' | 'pro' | 'all'>(includeFree ? 'free' : 'pro');

  // In-app payment modal step (no auto web redirect)
  const [paymentStep, setPaymentStep] = useState<{
    invoice: domain.Invoice;
    tx: domain.PaymentTransactionResponse;
    planName: string;
    amount: number;
  } | null>(null);
  const [isCopiedVA, setIsCopiedVA] = useState<boolean>(false);
  const [isCheckingStatus, setIsCheckingStatus] = useState<boolean>(false);
  const [isCancelling, setIsCancelling] = useState<boolean>(false);
  const [paymentFeedback, setPaymentFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Voucher state
  const [voucherInput, setVoucherInput] = useState<string>('');
  const [appliedVoucher, setAppliedVoucher] = useState<domain.VoucherValidation | null>(null);
  const [voucherError, setVoucherError] = useState<string | null>(null);
  const [isValidatingVoucher, setIsValidatingVoucher] = useState<boolean>(false);

  useEffect(() => {
    if (!isOpen) {
      setPaymentStep(null);
      setPaymentFeedback(null);
      setError(null);
      setVoucherInput('');
      setAppliedVoucher(null);
      setVoucherError(null);
      return;
    }
    let cancelled = false;
    setError(null);

    const load = async () => {
      setIsLoadingPlans(true);
      try {
        const fetched = await GetPlans();
        const valid = (fetched || []).filter((p): p is domain.Plan => Boolean(p));
        const flattened: PlanOption[] = valid.flatMap((p) =>
          (p.pricings || []).map((pr) => ({
            id: pr.id,
            plan_id: p.id,
            name: p.name,
            type: p.type,
            billing_period: pr.billing_period,
            duration_days: pr.duration_days,
            original_price_per_seat: pr.original_price_per_seat,
            discounted_price_per_seat: pr.discounted_price_per_seat,
            discount_percentage: pr.discount_percentage,
            currency: pr.currency,
            features: p.features || [],
            products: (p as any).products || ((p as any).product ? [(p as any).product] : ['api']),
          }))
        );
        const hasFreePlan = flattened.some((p) => p.type === 'free');
        const serverFree = valid.find((p) => p.type === 'free');
        const freeFallback: PlanOption = {
          id: 'plan_free_monthly',
          plan_id: serverFree?.id || 'free',
          name: serverFree?.name || 'Free',
          type: 'free',
          billing_period: 'monthly',
          duration_days: 0,
          original_price_per_seat: 0,
          discounted_price_per_seat: 0,
          discount_percentage: 0,
          currency: 'IDR',
          features:
            serverFree?.features && serverFree.features.length > 0
              ? serverFree.features
              : [
                  t('subscription.freeFeat1', 'Offline-first local workspace'),
                  t('subscription.freeFeat2', '1 default workspace without cloud sync'),
                  t('subscription.freeFeat3', 'REST, GraphQL & WebSocket client'),
                ],
          products: ['api'],
        };
        const filtered = hasFreePlan ? flattened : [freeFallback, ...flattened];

        if (!cancelled) {
          setPlans(filtered);
          if (filtered.length > 0 && !filtered.some((p) => p.id === selectedPlanId)) {
            const preferred =
              filtered.find((p) => (includeFree ? p.type === 'free' : p.type !== 'free')) ||
              filtered[0];
            setSelectedPlanId(preferred.id);
          }
        }
      } catch (err: any) {
        if (!cancelled) {
          setPlans([]);
          setError(
            err?.message ||
              String(err) ||
              t('subscription.loadPlansError', 'Failed to load plans from server.')
          );
        }
      } finally {
        if (!cancelled) setIsLoadingPlans(false);
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [isOpen, includeFree, reloadToken]);

  const selectedPlan = plans.find((p) => p.id === selectedPlanId) || plans[0];
  const isFreeSelected = selectedPlan?.type === 'free';
  const originalPrice = isFreeSelected ? 0 : Number(selectedPlan?.original_price_per_seat || 0);
  const baseAmount = isFreeSelected ? 0 : Number(selectedPlan?.discounted_price_per_seat || 0);
  const hasDirectDiscount = !isFreeSelected && originalPrice > 0 && originalPrice > baseAmount;
  const directDiscountAmount = hasDirectDiscount ? originalPrice - baseAmount : 0;
  const directDiscountPct = hasDirectDiscount
    ? Math.round(selectedPlan?.discount_percentage || (directDiscountAmount / originalPrice) * 100)
    : 0;
  const voucherDiscountAmount =
    !isFreeSelected && appliedVoucher?.valid ? Number(appliedVoucher.discount_amount || 0) : 0;
  const selectedAmount = isFreeSelected
    ? 0
    : appliedVoucher?.valid
      ? Number(appliedVoucher.final_amount || 0)
      : baseAmount;
  const selectedMethodItem =
    !isFreeSelected && selectedAmount > 0
      ? paymentMethods.find((m) => m.payment_method === selectedPaymentMethod)
      : undefined;
  const paymentFee = selectedMethodItem ? Number(selectedMethodItem.total_fee || 0) : 0;
  const grandTotal = selectedAmount + paymentFee;

  // Reset applied voucher when user switches plan
  useEffect(() => {
    setAppliedVoucher(null);
    setVoucherError(null);
  }, [selectedPlan?.id]);

  // Load & filter payment methods whenever selected paid plan or discounted amount changes
  useEffect(() => {
    if (!isOpen || !selectedPlan || isFreeSelected || paymentStep || selectedAmount <= 0) {
      return;
    }
    let cancelled = false;

    const loadMethods = async () => {
      if (typeof GetPaymentMethods !== 'function') return;
      setIsLoadingMethods(true);
      try {
        const amt = Math.round(selectedAmount || 30000);
        const pmRes = await GetPaymentMethods(amt);
        if (!cancelled) {
          const filteredFees = (pmRes?.payment_fee || []).filter(
            (m): m is domain.PaymentFeeItem => Boolean(m)
          );
          setPaymentMethods(filteredFees);
          if (filteredFees.length > 0) {
            if (!filteredFees.some((m) => m.payment_method === selectedPaymentMethod)) {
              setSelectedPaymentMethod(filteredFees[0].payment_method);
            }
          } else {
            setSelectedPaymentMethod('');
          }
        }
      } catch {
        if (!cancelled) {
          setPaymentMethods([]);
        }
      } finally {
        if (!cancelled) setIsLoadingMethods(false);
      }
    };

    loadMethods();
    return () => {
      cancelled = true;
    };
  }, [isOpen, selectedPlan?.id, isFreeSelected, selectedAmount, paymentStep]);

  const categorizedMethods = useMemo(() => {
    const groupMap = new Map<
      string,
      { key: string; label: string; sortOrder: number; items: domain.PaymentFeeItem[] }
    >();
    const other: domain.PaymentFeeItem[] = [];

    for (const pm of paymentMethods) {
      const gid = (pm.group_id || '').trim();
      if (gid) {
        const existing = groupMap.get(gid);
        if (existing) {
          existing.items.push(pm);
        } else {
          groupMap.set(gid, {
            key: gid,
            label: (pm.group_name || '').trim() || 'Other',
            sortOrder: pm.group_sort_order ?? 0,
            items: [pm],
          });
        }
      } else {
        other.push(pm);
      }
    }

    const groups = Array.from(groupMap.values())
      .sort((a, b) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label))
      .map((g) => ({
        key: g.key,
        label: g.label,
        items: [...g.items].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)),
      }));

    if (other.length > 0) {
      groups.push({
        key: 'other',
        label: t('subscription.otherPaymentMethods', 'Other'),
        items: [...other].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)),
      });
    }
    return groups;
  }, [paymentMethods, t]);

  if (!isOpen) return null;

  const handleApplyVoucher = async () => {
    if (!selectedPlan || isFreeSelected) return;
    const code = voucherInput.trim().toUpperCase();
    if (!code) {
      setVoucherError(t('subscription.voucherRequired', 'Please enter a voucher code.'));
      return;
    }
    setIsValidatingVoucher(true);
    setVoucherError(null);
    try {
      const res = await ValidateVoucher(selectedPlan.id, code);
      if (res?.valid) {
        setAppliedVoucher(res);
        setVoucherError(null);
      } else {
        setAppliedVoucher(null);
        setVoucherError(res?.message || t('subscription.voucherInvalid', 'Voucher is invalid.'));
      }
    } catch (err: any) {
      setAppliedVoucher(null);
      setVoucherError(err?.message || String(err) || t('subscription.voucherInvalid', 'Failed to validate voucher.'));
    } finally {
      setIsValidatingVoucher(false);
    }
  };

  const handleClearVoucher = () => {
    setVoucherInput('');
    setAppliedVoucher(null);
    setVoucherError(null);
  };

  const handleConfirm = async () => {
    if (!selectedPlan) return;
    setError(null);

    if (isFreeSelected) {
      if (onSelectFree) {
        onSelectFree();
      } else {
        onClose?.();
      }
      return;
    }

    if (selectedAmount > 0 && !selectedPaymentMethod) {
      setError(t('subscription.selectPaymentMethodRequired', 'Please select a payment method.'));
      return;
    }

    setIsSubmitting(true);
    try {
      const invType = isRenewal ? 'renewal' : 'subscription';
      const voucherCode = appliedVoucher?.valid ? (appliedVoucher.code || '') : '';
      const methodToUse = selectedAmount <= 0 ? 'VOUCHER' : selectedPaymentMethod;
      const inv = await CreateSubscriptionInvoice(selectedPlan.id, invType, methodToUse, voucherCode);
      if (!inv?.id) throw new Error('Failed to create invoice');

      // 100% discount voucher: invoice is already paid and Pro is active
      if (inv.status === 'paid' || Number(inv.total_amount || 0) <= 0) {
        const updated = typeof RefreshCurrentUser === 'function' ? await RefreshCurrentUser() : null;
        onPaymentCompleted?.(updated);
        return;
      }

      onInvoicesChanged?.();

      const tx = await CreatePaymentTransaction(inv.id, selectedPaymentMethod);
      if (!tx) throw new Error('Failed to create payment transaction');

      setPaymentFeedback(null);
      setIsCopiedVA(false);
      setPaymentStep({
        invoice: inv,
        tx,
        planName:
          selectedPlan.type === 'pro'
            ? selectedPlan.billing_period === 'yearly'
              ? t('subscription.proYearlyName', 'Pro (Yearly)')
              : t('subscription.proMonthlyName', 'Pro (Monthly)')
            : selectedPlan.name,
        amount: Number(tx.amount || 0) || grandTotal,
      });
    } catch (err: any) {
      setError(err?.message || String(err) || 'Failed to initiate payment');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCheckPayment = async () => {
    if (!paymentStep?.invoice?.id) return;
    setIsCheckingStatus(true);
    setPaymentFeedback(null);
    try {
      const res = await CheckPaymentStatus(paymentStep.invoice.id);
      if (res?.is_paid) {
        setPaymentFeedback({
          type: 'success',
          text: t('workspace.paymentSuccess', 'Pembayaran Berhasil & Akun Pro Aktif!'),
        });
        const updated = typeof RefreshCurrentUser === 'function' ? await RefreshCurrentUser() : null;
        setTimeout(() => {
          onPaymentCompleted?.(updated);
        }, 700);
      } else {
        setPaymentFeedback({
          type: 'error',
          text: t('workspace.paymentNotConfirmed', 'Payment has not been confirmed by the payment gateway yet.'),
        });
      }
    } catch (err: any) {
      setPaymentFeedback({
        type: 'error',
        text: err?.message || String(err) || t('workspace.checkStatusError', 'Failed to check payment status.'),
      });
    } finally {
      setIsCheckingStatus(false);
    }
  };

  const handleCancelCreatedInvoice = async () => {
    if (!paymentStep?.invoice?.id) return;
    setIsCancelling(true);
    setPaymentFeedback(null);
    try {
      await CancelInvoice(paymentStep.invoice.id);
      setPaymentStep(null);
      setError(null);
      onInvoicesChanged?.();
    } catch (err: any) {
      setPaymentFeedback({
        type: 'error',
        text: err?.message || String(err) || t('invoices.cancelError', 'Failed to cancel invoice.'),
      });
    } finally {
      setIsCancelling(false);
    }
  };

  const handleCopyVA = (vaNumber: string) => {
    if (!vaNumber) return;
    navigator.clipboard.writeText(vaNumber);
    setIsCopiedVA(true);
    setTimeout(() => setIsCopiedVA(false), 2500);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4 animate-fade-in overflow-y-auto">
      <div
        className={`w-full ${
          paymentStep
            ? 'max-w-lg'
            : plans.length > 0
              ? 'max-w-[1400px]'
              : 'max-w-3xl'
        } bg-surface-container border border-outline-variant rounded-2xl shadow-2xl overflow-hidden flex flex-col my-auto`}
      >
        <div className="px-6 py-4 border-b border-outline-variant/60 flex items-center justify-between bg-surface-container-low">
          <div>
            <h2 className="font-headline-sm text-base font-bold text-on-surface">
              {paymentStep
                ? t('workspace.paymentCreatedTitle', 'Payment Instructions')
                : isOnboarding
                  ? t('subscription.choosePlanTitle', 'Choose Your Plan')
                  : isRenewal
                    ? t('subscription.renewTitle', 'Renew Pro Subscription')
                    : t('subscription.upgradeTitle', 'Upgrade to Pro')}
            </h2>
            <p className="text-xs text-on-surface-variant mt-0.5">
              {paymentStep
                ? `${paymentStep.planName} — Rp ${Number(paymentStep.amount || 0).toLocaleString('id-ID')}`
                : isOnboarding
                  ? t(
                      'subscription.choosePlanSubtitle',
                      'Select the plan that best fits your needs before getting started.'
                    )
                  : t(
                      'subscription.upgradeSubtitle',
                      'Compare each plan and choose the best fit for your workflow.'
                    )}
            </p>
          </div>
          {!isOnboarding && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          )}
        </div>

        {paymentStep ? (
          <div className="p-6 space-y-4">
            {paymentFeedback && (
              <div
                className={`p-3 rounded-xl border text-xs font-medium flex items-start gap-2 ${
                  paymentFeedback.type === 'success'
                    ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                    : 'bg-error/10 border-error/30 text-error'
                }`}
              >
                <span className="material-symbols-outlined text-[16px] shrink-0 mt-0.5">
                  {paymentFeedback.type === 'success' ? 'verified' : 'error'}
                </span>
                <span>{paymentFeedback.text}</span>
              </div>
            )}

            <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant/60 flex items-center justify-between text-xs">
              <div>
                <span className="text-[10px] text-on-surface-variant uppercase tracking-wider block">
                  Invoice ID
                </span>
                <span className="font-mono font-semibold text-on-surface">{paymentStep.invoice.id}</span>
              </div>
              <div className="text-right">
                <span className="text-[10px] text-on-surface-variant uppercase tracking-wider block">
                  Total
                </span>
                <span className="font-mono font-bold text-primary text-sm">
                  Rp {Number(paymentStep.amount || 0).toLocaleString('id-ID')}
                </span>
              </div>
            </div>

            {paymentStep.tx.va_number && (
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-on-surface uppercase tracking-wider">
                  {t('workspace.vaNumber', 'Virtual Account Number')}
                </label>
                <div className="flex items-center justify-between p-4 rounded-xl bg-surface-container-lowest border border-primary/40">
                  <span className="text-lg font-mono font-black text-on-surface tracking-wider">
                    {paymentStep.tx.va_number}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyVA(paymentStep.tx.va_number)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-primary text-on-primary hover:bg-primary-hover cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[15px]">
                      {isCopiedVA ? 'check' : 'content_copy'}
                    </span>
                    {isCopiedVA ? t('workspace.copiedVA', 'Copied!') : t('workspace.copyVA', 'Copy')}
                  </button>
                </div>
              </div>
            )}

            {paymentStep.tx.qr_string && (
              <div className="space-y-2 text-center p-4 rounded-xl bg-surface-container-lowest border border-outline-variant">
                <span className="block text-xs font-semibold text-on-surface uppercase tracking-wider mb-2">
                  {t('workspace.scanQRIS', 'Scan QRIS to Pay')}
                </span>
                <QrCodeImage
                  qrString={paymentStep.tx.qr_string}
                  loadingText={t('workspace.loadingQRIS', 'Memuat QR Code...')}
                  errorText={t('workspace.errorQRIS', 'Gagal memuat QR Code')}
                />
              </div>
            )}

            {paymentStep.tx.payment_url && (
              <button
                type="button"
                onClick={() => {
                  try {
                    BrowserOpenURL(paymentStep.tx.payment_url);
                  } catch {
                    safeWindowOpen(paymentStep.tx.payment_url);
                  }
                }}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-bold bg-surface-container-highest hover:bg-surface-container-high border border-outline-variant text-on-surface cursor-pointer"
              >
                <span className="material-symbols-outlined text-[16px]">open_in_new</span>
                <span>{t('workspace.openPaymentPage', 'Open Payment Page')}</span>
              </button>
            )}

            <div className="flex items-center justify-between gap-2 pt-3 border-t border-outline-variant/50">
              <button
                type="button"
                disabled={isCancelling || isCheckingStatus}
                onClick={handleCancelCreatedInvoice}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-error hover:bg-error/10 border border-error/30 cursor-pointer disabled:opacity-50"
              >
                {isCancelling ? 'Cancelling...' : t('invoices.cancelInvoice', 'Cancel Invoice')}
              </button>
              <button
                type="button"
                disabled={isCheckingStatus || isCancelling}
                onClick={handleCheckPayment}
                className="px-5 py-2.5 rounded-xl text-xs font-bold bg-primary hover:bg-primary-hover text-on-primary shadow-md disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
              >
                <span className={`material-symbols-outlined text-[16px] ${isCheckingStatus ? 'animate-spin' : ''}`}>
                  {isCheckingStatus ? 'progress_activity' : 'refresh'}
                </span>
                <span>{isCheckingStatus ? 'Checking...' : t('workspace.checkStatus', 'Check Payment Status')}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="relative p-6 space-y-5 max-h-[82vh] overflow-y-auto">
            {isSubmitting && (
              <div
                role="status"
                aria-live="polite"
                className="absolute inset-0 z-10 bg-surface-container/85 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2.5 p-6 text-center"
              >
                <span className="material-symbols-outlined text-[32px] text-primary animate-spin">
                  progress_activity
                </span>
                <p className="text-xs font-semibold text-on-surface">
                  {t('workspace.loadingPaymentDetails', 'Memuat rincian pembayaran...')}
                </p>
                <p className="text-[11px] text-on-surface-variant">
                  {t('workspace.preparingPaymentHint', 'Sedang menyiapkan QR Code / informasi Virtual Account')}
                </p>
              </div>
            )}
            {error && (
              <div className="p-3 rounded-xl bg-error/10 border border-error/30 text-error text-xs font-medium">
                {error}
              </div>
            )}

            {isLoadingPlans && plans.length === 0 ? (
              <div className="py-10 flex items-center justify-center text-on-surface-variant text-xs gap-2">
                <span className="material-symbols-outlined animate-spin text-[18px]">progress_activity</span>
                <span>{t('subscription.loadingPlans', 'Loading plans from server...')}</span>
              </div>
            ) : plans.length === 0 ? (
              <div className="py-8 flex flex-col items-center justify-center text-center gap-3">
                <p className="text-xs text-on-surface-variant">
                  {t('subscription.noPlans', 'No plans are available from server yet.')}
                </p>
                <button
                  type="button"
                  onClick={() => setReloadToken((v) => v + 1)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-surface-container-highest hover:bg-surface-container-high border border-outline-variant text-on-surface cursor-pointer flex items-center gap-1.5"
                >
                  <span className="material-symbols-outlined text-[16px]">refresh</span>
                  <span>{t('common.retry', 'Retry')}</span>
                </button>
              </div>
            ) : (
              <div className="flex flex-col md:flex-row gap-5 items-start">
                <div className="flex-1 min-w-0 w-full space-y-4">
                  {(() => {
                    const isAllPlan = (p: PlanOption) =>
                      (p.products && p.products.length > 1) ||
                      p.name?.toLowerCase().includes('all product') ||
                      p.type?.toLowerCase() === 'bundle';
                    const freePlans = plans.filter((p) => p.type === 'free');
                    const proPlans = plans.filter((p) => p.type !== 'free' && !isAllPlan(p));
                    const allPlans = plans.filter((p) => p.type !== 'free' && isAllPlan(p));
                    const effectiveTab: 'free' | 'pro' | 'all' = planTab;
                    const visiblePlans =
                      effectiveTab === 'free'
                        ? freePlans
                        : effectiveTab === 'all'
                        ? allPlans
                        : proPlans;
                    const handleSelectTab = (tab: 'free' | 'pro' | 'all') => {
                      setPlanTab(tab);
                      const nextList =
                        tab === 'free' ? freePlans : tab === 'all' ? allPlans : proPlans;
                      if (nextList.length > 0 && !nextList.some((p) => p.id === selectedPlanId)) {
                        setSelectedPlanId(nextList[0].id);
                      }
                    };
                    return (
                      <>
                        <div className="inline-flex rounded-xl border border-outline-variant bg-surface-container-low p-1 gap-1">
                          {freePlans.length > 0 && (
                            <button
                              type="button"
                              onClick={() => handleSelectTab('free')}
                              className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                                effectiveTab === 'free'
                                  ? 'bg-primary/15 text-primary border border-primary/40'
                                  : 'text-on-surface-variant hover:text-on-surface border border-transparent'
                              }`}
                            >
                              Free
                            </button>
                          )}
                          {proPlans.length > 0 && (
                            <button
                              type="button"
                              onClick={() => handleSelectTab('pro')}
                              className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                                effectiveTab === 'pro'
                                  ? 'bg-primary/15 text-primary border border-primary/40'
                                  : 'text-on-surface-variant hover:text-on-surface border border-transparent'
                              }`}
                            >
                              Pro
                            </button>
                          )}
                          {allPlans.length > 0 && (
                            <button
                              type="button"
                              onClick={() => handleSelectTab('all')}
                              className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                                effectiveTab === 'all'
                                  ? 'bg-primary/15 text-primary border border-primary/40'
                                  : 'text-on-surface-variant hover:text-on-surface border border-transparent'
                              }`}
                            >
                              All Products
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {visiblePlans.map((p) => {
                  const isSelected = selectedPlan?.id === p.id;
                  const isYearly = p.billing_period === 'yearly';
                  const isFree = p.type === 'free';
                  const hasDiscount =
                    !isFree &&
                    p.original_price_per_seat > 0 &&
                    p.original_price_per_seat > p.discounted_price_per_seat;
                  const discountPct = hasDiscount
                    ? Math.round(
                        p.discount_percentage ||
                          ((p.original_price_per_seat - p.discounted_price_per_seat) /
                            p.original_price_per_seat) *
                            100
                      )
                    : 0;
                  const features = (p.features || []).filter(Boolean);

                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedPlanId(p.id)}
                      className={`relative p-4 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-3.5 ${
                        isSelected
                          ? 'border-primary bg-primary/10 ring-1 ring-primary/40 shadow-md'
                          : 'border-outline-variant bg-surface-container-low hover:bg-surface-container-high'
                      }`}
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-sm font-bold text-on-surface flex items-center gap-1.5 flex-wrap">
                              <span>
                                {p.type === 'pro' && (!p.products || p.products.length <= 1)
                                  ? isYearly
                                    ? t('subscription.proYearlyName', 'Pro (Yearly)')
                                    : t('subscription.proMonthlyName', 'Pro (Monthly)')
                                  : p.name}
                              </span>
                              {p.products && p.products.length > 1 && (
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                                  {p.products.map((pr) => (pr === 'db' ? 'Koda DB' : 'Koda API')).join(' + ')}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-on-surface-variant capitalize">
                              {isFree
                                ? t('subscription.foreverFree', 'Free Forever')
                                : isYearly
                                  ? t('subscription.yearly', 'Yearly')
                                  : t('subscription.monthly', 'Monthly')}
                            </div>
                          </div>
                          {isYearly && (
                            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 shrink-0">
                              Best Value
                            </span>
                          )}
                          {!isYearly && hasDiscount && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary/15 text-primary border border-primary/30 shrink-0">
                              -{discountPct}%
                            </span>
                          )}
                        </div>

                        <div className="pt-0.5">
                          {hasDiscount && (
                            <div className="text-[11px] text-on-surface-variant line-through font-mono">
                              Rp {Number(p.original_price_per_seat).toLocaleString('id-ID')}
                            </div>
                          )}
                          <div className="flex items-baseline gap-1">
                            <span className="text-xl font-extrabold text-primary font-mono">
                              {isFree
                                ? 'Rp 0'
                                : `Rp ${Number(p.discounted_price_per_seat || 0).toLocaleString('id-ID')}`}
                            </span>
                            {!isFree && (
                              <span className="text-[11px] text-on-surface-variant">
                                /{isYearly ? t('subscription.perYear', 'year') : t('subscription.perMonth', 'month')}
                              </span>
                            )}
                          </div>
                        </div>

                        <p className="text-[11px] text-on-surface-variant leading-relaxed">
                          {getPlanDescription(p, t)}
                        </p>

                        {features.length > 0 && (
                          <ul className="space-y-1.5 pt-2 border-t border-outline-variant/50">
                            {features.map((feat, idx) => {
                              const displayFeat =
                                feat === 'Hemat 2 Bulan (Bayar 10 Bulan)'
                                  ? t('subscription.saveTwoMonths', 'Save 2 Months (Pay for 10 Months)')
                                  : feat;
                              return (
                                <li key={idx} className="flex items-start gap-2 text-[11px] text-on-surface">
                                  <span className="material-symbols-outlined text-[15px] text-primary shrink-0 mt-0.5">
                                    check_circle
                                  </span>
                                  <span>{displayFeat}</span>
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>

                      <div className="pt-1 flex items-center gap-1.5 text-[11px] font-semibold">
                        <span
                          className={`material-symbols-outlined text-[16px] ${
                            isSelected ? 'text-primary' : 'text-on-surface-variant'
                          }`}
                        >
                          {isSelected ? 'radio_button_checked' : 'radio_button_unchecked'}
                        </span>
                        <span className={isSelected ? 'text-primary' : 'text-on-surface-variant'}>
                          {isSelected
                            ? t('subscription.selected', 'Selected')
                            : t('subscription.chooseThis', 'Choose This Plan')}
                        </span>
                      </div>
                    </button>
                  );
                })}
                        </div>
                      </>
                    );
                  })()}

            {/* Categorized Payment Methods List (QRIS only when amount < 100,000) */}
            {!isFreeSelected && plans.length > 0 && selectedAmount > 0 && (
              <div className="space-y-3 pt-2 border-t border-outline-variant/40">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-on-surface">
                    {t('subscription.paymentMethod', 'Payment Method')}
                  </label>
                </div>

                {isLoadingMethods ? (
                  <div className="py-4 flex items-center gap-2 text-xs text-on-surface-variant">
                    <span className="material-symbols-outlined animate-spin text-[16px]">progress_activity</span>
                    <span>Loading payment methods...</span>
                  </div>
                ) : categorizedMethods.length === 0 ? (
                  <p className="text-xs text-on-surface-variant">
                    No payment methods available.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {categorizedMethods.map((group) => (
                      <div key={group.key} className="space-y-1.5">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
                          {group.label}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2">
                          {group.items.map((pm) => {
                            const active = selectedPaymentMethod === pm.payment_method;
                            const feeNum = Number(pm.total_fee || 0);
                            return (
                              <button
                                key={pm.payment_method}
                                type="button"
                                onClick={() => setSelectedPaymentMethod(pm.payment_method)}
                                className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
                                  active
                                    ? 'border-primary bg-primary/10 ring-1 ring-primary/30'
                                    : 'border-outline-variant bg-surface-container-low hover:bg-surface-container-high'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  {pm.payment_image ? (
                                    <img
                                      src={pm.payment_image}
                                      alt={pm.payment_name}
                                      className="h-5 w-8 object-contain bg-white rounded px-0.5 shrink-0"
                                    />
                                  ) : (
                                    <span className="material-symbols-outlined text-[16px] text-primary shrink-0">
                                      {group.key === 'qris' ? 'qr_code_2' : group.key === 'va' ? 'account_balance' : 'wallet'}
                                    </span>
                                  )}
                                  <div className="min-w-0">
                                    <div className="text-[11px] font-semibold text-on-surface leading-tight">
                                      {pm.payment_name}
                                    </div>
                                    {feeNum > 0 && (
                                      <div className="text-[10px] text-on-surface-variant font-mono">
                                        +Rp {feeNum.toLocaleString('id-ID')}
                                      </div>
                                    )}
                                  </div>
                                </div>
                                <span
                                  className={`material-symbols-outlined text-[16px] shrink-0 ${
                                    active ? 'text-primary' : 'text-on-surface-variant'
                                  }`}
                                >
                                  {active ? 'radio_button_checked' : 'radio_button_unchecked'}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
                </div>

                {/* Right-hand Order Summary & Total */}
                {selectedPlan && (
                  <aside
                    aria-label={t('subscription.orderSummary', 'Order Summary')}
                    className="w-full md:w-72 lg:w-80 shrink-0 md:sticky md:top-0 rounded-2xl border border-outline-variant bg-surface-container-low p-5 space-y-4 shadow-xl"
                  >
                    <div className="space-y-3 pb-3 border-b border-outline-variant/50">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="text-xs font-bold uppercase tracking-wider text-on-surface-variant">
                            {t('subscription.orderSummary', 'Order Summary')}
                          </h3>
                          <p className="text-sm font-bold text-on-surface mt-1">
                            {selectedPlan.type === 'pro' && (!selectedPlan.products || selectedPlan.products.length <= 1)
                              ? selectedPlan.billing_period === 'yearly'
                                ? t('subscription.proYearlyName', 'Pro (Yearly)')
                                : t('subscription.proMonthlyName', 'Pro (Monthly)')
                              : selectedPlan.name}
                          </p>
                        </div>
                        <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-primary/15 text-primary border border-primary/30 shrink-0">
                          {isFreeSelected
                            ? t('subscription.foreverFree', 'Free Forever')
                            : selectedPlan.billing_period === 'yearly'
                              ? t('subscription.yearly', 'Yearly')
                              : t('subscription.monthly', 'Monthly')}
                        </span>
                      </div>

                      {/* Voucher Code Section directly below Plan Title */}
                      {!isFreeSelected && (
                        <div className="space-y-2">
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={voucherInput}
                              onChange={(e) => setVoucherInput(e.target.value.toUpperCase())}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  void handleApplyVoucher();
                                }
                              }}
                              disabled={isValidatingVoucher || Boolean(appliedVoucher?.valid)}
                              placeholder={t('subscription.voucherPlaceholder', 'Enter voucher code (e.g. HEMAT20)')}
                              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl border border-outline-variant bg-surface-container text-xs font-mono uppercase text-on-surface placeholder:text-on-surface-variant/60 focus:outline-none focus:border-primary disabled:opacity-60"
                            />
                            {appliedVoucher?.valid ? (
                              <button
                                type="button"
                                onClick={handleClearVoucher}
                                className="px-2.5 py-1.5 rounded-xl text-xs font-semibold text-error bg-error/10 hover:bg-error/20 border border-error/30 cursor-pointer shrink-0"
                              >
                                {t('common.remove', 'Remove')}
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={isValidatingVoucher || !voucherInput.trim()}
                                onClick={() => void handleApplyVoucher()}
                                className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-surface-container-highest hover:bg-surface-container-high border border-outline-variant text-on-surface cursor-pointer disabled:opacity-50 flex items-center gap-1 shrink-0"
                              >
                                {isValidatingVoucher && (
                                  <span className="material-symbols-outlined animate-spin text-[14px]">progress_activity</span>
                                )}
                                <span>{t('subscription.applyVoucher', 'Apply')}</span>
                              </button>
                            )}
                          </div>
                          {voucherError && (
                            <p className="text-[11px] text-error font-medium">{voucherError}</p>
                          )}
                          {appliedVoucher?.valid && appliedVoucher.description && (
                            <p className="text-[11px] text-emerald-400 whitespace-pre-line">
                              {appliedVoucher.description}
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="space-y-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-on-surface-variant">
                          {hasDirectDiscount
                            ? t('subscription.originalPrice', 'Original Price')
                            : t('subscription.planPrice', 'Plan Price')}
                        </span>
                        <span
                          className={`font-mono ${
                            hasDirectDiscount
                              ? 'text-on-surface-variant line-through'
                              : 'font-semibold text-on-surface'
                          }`}
                        >
                          Rp {(hasDirectDiscount ? originalPrice : baseAmount).toLocaleString('id-ID')}
                        </span>
                      </div>

                      {hasDirectDiscount && (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-on-surface-variant">
                              {t('subscription.directDiscount', 'Direct Discount')} (-{directDiscountPct}%)
                            </span>
                            <span className="font-mono font-semibold text-emerald-400">
                              -Rp {directDiscountAmount.toLocaleString('id-ID')}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-on-surface-variant">
                              {t('subscription.priceAfterDiscount', 'Subtotal')}
                            </span>
                            <span className="font-mono font-semibold text-on-surface">
                              Rp {baseAmount.toLocaleString('id-ID')}
                            </span>
                          </div>
                        </>
                      )}

                      {!isFreeSelected && appliedVoucher?.valid && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-on-surface-variant truncate">
                            {t('subscription.voucherDiscount', 'Voucher')} ({appliedVoucher.code})
                          </span>
                          <span className="font-mono font-semibold text-emerald-400 shrink-0">
                            -Rp {voucherDiscountAmount.toLocaleString('id-ID')}
                          </span>
                        </div>
                      )}

                      {paymentFee > 0 && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-on-surface-variant truncate">
                            {t('subscription.paymentFee', 'Payment Gateway Fee')}
                            {selectedMethodItem?.payment_name ? ` (${selectedMethodItem.payment_name})` : ''}
                          </span>
                          <span className="font-mono font-semibold text-on-surface shrink-0">
                            +Rp {paymentFee.toLocaleString('id-ID')}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="pt-3 border-t border-outline-variant/60 flex items-baseline justify-between gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-on-surface">
                        {t('subscription.total', 'Total')}
                      </span>
                      <span className="text-lg font-extrabold font-mono text-primary">
                        Rp {grandTotal.toLocaleString('id-ID')}
                      </span>
                    </div>

                    <div className="space-y-2 pt-1">
                      <button
                        type="button"
                        disabled={
                          isSubmitting ||
                          !selectedPlan ||
                          (!isFreeSelected && selectedAmount > 0 && !selectedPaymentMethod)
                        }
                        onClick={handleConfirm}
                        className="w-full px-5 py-2.5 rounded-xl text-xs font-bold bg-primary hover:bg-primary-hover text-on-primary shadow-md disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1.5"
                      >
                        {isSubmitting ? (
                          <>
                            <span className="material-symbols-outlined animate-spin text-[16px]">
                              progress_activity
                            </span>
                            <span>{t('common.processing', 'Processing...')}</span>
                          </>
                        ) : isFreeSelected ? (
                          <span>{t('subscription.continueFree', 'Continue with Free Plan')}</span>
                        ) : (
                          <span>{t('subscription.payNow', 'Continue to Payment')}</span>
                        )}
                      </button>
                      {!isOnboarding && onClose && (
                        <button
                          type="button"
                          onClick={onClose}
                          disabled={isSubmitting}
                          className="w-full px-4 py-2 rounded-xl text-xs font-semibold text-on-surface-variant hover:bg-surface-container-highest cursor-pointer"
                        >
                          {t('common.cancel', 'Cancel')}
                        </button>
                      )}
                    </div>
                  </aside>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default PlanSelectionModal;
