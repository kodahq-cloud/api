import React, { useEffect, useState } from 'react';
import {
  CreatePaymentTransaction,
  CreateSubscriptionInvoice,
  GetPaymentMethods,
  GetPlans,
  RefreshCurrentUser,
} from '../../bindings/github.com/kodahq-cloud/api/app';
import * as domain from '../../bindings/github.com/kodahq-cloud/api/internal/domain/models';
import { BrowserOpenURL } from '../lib/wails';
import { useI18n } from '../utils/i18n';
import { safeWindowOpen } from '../utils/safeOpenUrl';

export interface PlanSelectionModalProps {
  isOpen: boolean;
  includeFree?: boolean;
  isOnboarding?: boolean;
  isRenewal?: boolean;
  onClose?: () => void;
  onSelectFree?: () => void;
  onPaymentCompleted?: (updatedUser?: domain.User | null) => void;
}

function getPlanDescription(plan: domain.PlanPricing, t: (key: string, fallback: string) => string): string {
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
  onPaymentCompleted,
}) => {
  const { t } = useI18n();
  const [plans, setPlans] = useState<domain.PlanPricing[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<string>(includeFree ? 'plan_free' : 'plan_pro');
  const [paymentMethods, setPaymentMethods] = useState<domain.PaymentFeeItem[]>([]);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<string>('BC');
  const [isLoadingPlans, setIsLoadingPlans] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState<number>(0);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setError(null);

    const load = async () => {
      setIsLoadingPlans(true);
      try {
        const fetched = await GetPlans();
        const valid = (fetched || []).filter((p): p is domain.PlanPricing => Boolean(p));
        const filtered = includeFree
          ? valid.filter((p) => p.type === 'free' || p.type === 'pro')
          : valid.filter((p) => p.type === 'pro');

        if (!cancelled) {
          setPlans(filtered);
          if (filtered.length > 0 && !filtered.some((p) => p.id === selectedPlanId)) {
            setSelectedPlanId(filtered[0].id);
          }

          const firstPaid = filtered.find((p) => p.type !== 'free');
          const amt = firstPaid?.discounted_price_per_seat || 30000;
          if (firstPaid && typeof GetPaymentMethods === 'function') {
            try {
              const pmRes = await GetPaymentMethods(Math.round(amt));
              if (!cancelled && pmRes?.payment_fee) {
                const validFees = pmRes.payment_fee.filter(
                  (m): m is domain.PaymentFeeItem => Boolean(m)
                );
                setPaymentMethods(validFees);
                if (
                  validFees.length > 0 &&
                  !validFees.some((m) => m.payment_method === selectedPaymentMethod)
                ) {
                  setSelectedPaymentMethod(validFees[0].payment_method);
                }
              }
            } catch {
              // Payment methods fetch failure is handled when submitting payment
            }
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

  if (!isOpen) return null;

  const selectedPlan = plans.find((p) => p.id === selectedPlanId) || plans[0];
  const isFreeSelected = selectedPlan?.type === 'free';

  const handleConfirm = async () => {
    if (!selectedPlan) return;
    setError(null);

    if (isFreeSelected) {
      onSelectFree?.();
      return;
    }

    setIsSubmitting(true);
    try {
      const invType = isRenewal ? 'renewal' : 'subscription';
      const inv = await CreateSubscriptionInvoice(selectedPlan.id, invType, selectedPaymentMethod);
      if (!inv?.id) throw new Error('Failed to create invoice');
      const tx = await CreatePaymentTransaction(inv.id, selectedPaymentMethod);
      if (tx?.payment_url) {
        try {
          BrowserOpenURL(tx.payment_url);
        } catch {
          safeWindowOpen(tx.payment_url);
        }
      }
      const updated = typeof RefreshCurrentUser === 'function' ? await RefreshCurrentUser() : null;
      onPaymentCompleted?.(updated);
    } catch (err: any) {
      setError(err?.message || String(err) || 'Failed to initiate payment');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4 animate-fade-in overflow-y-auto">
      <div
        className={`w-full ${
          includeFree ? 'max-w-4xl' : 'max-w-3xl'
        } bg-surface-container border border-outline-variant rounded-2xl shadow-2xl overflow-hidden flex flex-col my-auto`}
      >
        <div className="px-6 py-4 border-b border-outline-variant/60 flex items-center justify-between bg-surface-container-low">
          <div>
            <h2 className="font-headline-sm text-base font-bold text-on-surface">
              {isOnboarding
                ? t('subscription.choosePlanTitle', 'Choose Your Plan')
                : isRenewal
                  ? t('subscription.renewTitle', 'Renew Pro Subscription')
                  : t('subscription.upgradeTitle', 'Upgrade to Pro')}
            </h2>
            <p className="text-xs text-on-surface-variant mt-0.5">
              {isOnboarding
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

        <div className="p-6 space-y-5">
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
            <div
              className={`grid grid-cols-1 ${
                plans.length >= 3 ? 'md:grid-cols-3' : 'md:grid-cols-2'
              } gap-4`}
            >
              {plans.map((p) => {
                const isSelected = selectedPlan?.id === p.id;
                const isYearly = p.billing_period === 'yearly';
                const isFree = p.type === 'free';
                const hasDiscount =
                  !isFree &&
                  p.original_price_per_seat > 0 &&
                  p.original_price_per_seat > p.discounted_price_per_seat;
                const features = (p.features || []).filter(Boolean);

                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedPlanId(p.id)}
                    className={`relative p-5 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-4 ${
                      isSelected
                        ? 'border-primary bg-primary/10 ring-1 ring-primary/40 shadow-md'
                        : 'border-outline-variant bg-surface-container-low hover:bg-surface-container-high'
                    }`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-sm font-bold text-on-surface">{p.name}</div>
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
                            -{Math.round(p.discount_percentage)}%
                          </span>
                        )}
                      </div>

                      <div className="pt-1">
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

                      <p className="text-xs text-on-surface-variant leading-relaxed">
                        {getPlanDescription(p, t)}
                      </p>

                      {features.length > 0 && (
                        <ul className="space-y-1.5 pt-2 border-t border-outline-variant/50">
                          {features.map((feat, idx) => (
                            <li key={idx} className="flex items-start gap-2 text-[11px] text-on-surface">
                              <span className="material-symbols-outlined text-[15px] text-primary shrink-0 mt-0.5">
                                check_circle
                              </span>
                              <span>{feat}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="pt-2 flex items-center gap-1.5 text-[11px] font-semibold">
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
          )}

          {!isFreeSelected && paymentMethods.length > 0 && (
            <div className="space-y-2 pt-1">
              <label className="block text-xs font-semibold text-on-surface-variant">
                {t('subscription.paymentMethod', 'Payment Method')}
              </label>
              <select
                value={selectedPaymentMethod}
                onChange={(e) => setSelectedPaymentMethod(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-surface-container-lowest border border-outline-variant text-xs text-on-surface"
              >
                {paymentMethods.map((pm) => (
                  <option key={pm.payment_method} value={pm.payment_method}>
                    {pm.payment_name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-outline-variant/40">
            {!isOnboarding && onClose && (
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-on-surface-variant hover:bg-surface-container-highest cursor-pointer"
              >
                {t('common.cancel', 'Cancel')}
              </button>
            )}
            <button
              type="button"
              disabled={isSubmitting || !selectedPlan}
              onClick={handleConfirm}
              className="px-5 py-2.5 rounded-xl text-xs font-bold bg-primary hover:bg-primary-hover text-on-primary shadow-md disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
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
          </div>
        </div>
      </div>
    </div>
  );
};

export default PlanSelectionModal;
