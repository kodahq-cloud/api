import { compact } from '../lib/compact';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  GetPlans,
  GetPaymentMethods,
  GetLocalWorkspaces,
  CreateWorkspace,
  CreateWorkspaceWithBilling,
  CheckPaymentStatus,
} from '../../bindings/github.com/kodahq-cloud/api/app';
import { BrowserOpenURL } from '../lib/wails';
import * as domain from '../../bindings/github.com/kodahq-cloud/api/internal/domain/models';
import { useI18n } from '../utils/i18n';
import { safeWindowOpen } from '../utils/safeOpenUrl';

interface CreateWorkspaceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (newWorkspace: domain.Workspace) => void;
}

export const CreateWorkspaceModal: React.FC<CreateWorkspaceModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
}) => {
  const { t } = useI18n();

  // Form State
  const [step, setStep] = useState<'config' | 'payment'>('config');
  const [name, setName] = useState('');
  const [plans, setPlans] = useState<domain.PlanPricing[]>([]);
  const [selectedPlanKey, setSelectedPlanKey] = useState<string>('plan_pro');
  const getPlanKey = (p: domain.PlanPricing) => p.id || `${p.type}_${p.billing_period || 'monthly'}`;
  const [seats, setSeats] = useState<number>(5);
  const [hasExistingFreeWS, setHasExistingFreeWS] = useState<boolean>(false);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<string>('BC'); // Default BCA VA
  const [paymentMethods, setPaymentMethods] = useState<domain.PaymentFeeItem[]>([]);
  const [isLoadingMethods, setIsLoadingMethods] = useState(false);
  const [isLoadingPlans, setIsLoadingPlans] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Helper function to categorize payment gateway methods
  const getPaymentCategory = (pm: domain.PaymentFeeItem): 'bank' | 'qris' | 'merchant' | 'other' => {
    const code = (pm.payment_method || '').toUpperCase();
    const name = (pm.payment_name || '').toLowerCase();

    // 1. QRIS
    if (code.includes('QR') || code === 'SP' || code === 'NQ' || code === 'GQ' || code === 'LQ' || name.includes('qris') || name.includes('qr code')) {
      return 'qris';
    }

    // 2. Retail / Merchant
    if (code === 'IR' || code === 'FT' || code === 'AL' || code === 'MD' || name.includes('indomaret') || name.includes('alfamart') || name.includes('alfamidi') || name.includes('retail') || name.includes('pos') || name.includes('pegadaian') || name.includes('merchant') || name.includes('outlet')) {
      return 'merchant';
    }

    // 3. Bank / Virtual Account
    if (code === 'BC' || code === 'M2' || code === 'I1' || code === 'BR' || code === 'B1' || code === 'BT' || code === 'A1' || code === 'NC' || code === 'B2' || code === 'HN' || code === 'AG' || code === 'S1' || code === 'VA' || code === 'MV' || name.includes('va') || name.includes('virtual account') || name.includes('bank') || name.includes('atm')) {
      return 'bank';
    }

    // 4. E-Wallet / Other
    return 'other';
  };

  // Payment Result State
  const [billingResult, setBillingResult] = useState<domain.CreateWorkspaceWithBillingResult | null>(null);
  const [isCheckingStatus, setIsCheckingStatus] = useState(false);
  const [isPaidSuccess, setIsPaidSuccess] = useState(false);
  const [copiedVA, setCopiedVA] = useState(false);

  // Fetch server plans & check existing Free workspace
  useEffect(() => {
    if (isOpen) {
      setIsLoadingPlans(true);
      GetPlans()
        .then((fetchedPlans) => {
          if (fetchedPlans && fetchedPlans.length > 0) {
            const compacted = compact(fetchedPlans);
            setPlans(compacted);
            const defaultPro = compacted.find((p) => p.type === 'pro') || compacted[0];
            if (defaultPro) {
              setSelectedPlanKey((prev) =>
                compacted.some((p) => getPlanKey(p) === prev) ? prev : getPlanKey(defaultPro)
              );
            }
          }
        })
        .catch((err) => {
          console.warn('Failed to fetch plan pricing from server:', err);
        })
        .finally(() => {
          setIsLoadingPlans(false);
        });

      GetLocalWorkspaces()
        .then((list) => {
          if (list && Array.isArray(list)) {
            const hasFree = compact(list).some(
              (w) => (w.role === 'owner' || !w.role) && w.type === 'free' && (w.status === 'active' || !w.status)
            );
            setHasExistingFreeWS(hasFree);
            if (hasFree) {
              const proFallback = plans.find((p) => p.type === 'pro');
              setSelectedPlanKey(proFallback ? getPlanKey(proFallback) : 'plan_pro');
            }
          }
        })
        .catch((err) => {
          console.warn('Failed to check existing local workspaces:', err);
        });
    }
  }, [isOpen]);

  // Current active plan
  const currentPlan =
    plans.find((p) => getPlanKey(p) === selectedPlanKey) ||
    plans.find((p) => p.type === 'pro') ||
    plans[0] ||
    ({} as domain.PlanPricing);

  const isFreePlan = currentPlan.type === 'free';

  // Pricing calculations
  const originalPricePerSeat = currentPlan.original_price_per_seat || 0;
  const discountedPricePerSeat = currentPlan.discounted_price_per_seat || 0;
  const currency = currentPlan.currency || 'IDR';
  const minSeats = isFreePlan ? 2 : (currentPlan.min_seats || 1);
  const maxSeats = isFreePlan ? 2 : (currentPlan.max_seats || 100);
  const subtotal = isFreePlan ? 0 : seats * discountedPricePerSeat;

  // Find fee for currently selected payment method
  const selectedFeeItem = paymentMethods.find((pm) => pm.payment_method === selectedPaymentMethod);
  const feeAmount = !isFreePlan && selectedFeeItem ? parseInt(selectedFeeItem.total_fee || '0', 10) || 0 : 0;
  const totalAmount = isFreePlan ? 0 : subtotal + feeAmount;

  // Format currency
  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: currency,
      maximumFractionDigits: 0,
    }).format(val);
  };

  // Fetch payment methods from server / Duitku
  const fetchMethods = useCallback(async (amount: number) => {
    if (amount <= 0) return;
    setIsLoadingMethods(true);
    try {
      const res = await GetPaymentMethods(amount);
      if (res && res.payment_fee && res.payment_fee.length > 0) {
        setPaymentMethods(compact(res.payment_fee));
        if (!compact(res.payment_fee).some((f) => f.payment_method === selectedPaymentMethod)) {
          setSelectedPaymentMethod(compact(res.payment_fee)[0].payment_method);
        }
      }
    } catch (err) {
      console.warn('Failed to fetch payment methods from gateway:', err);
      setPaymentMethods([]);
    } finally {
      setIsLoadingMethods(false);
    }
  }, [selectedPaymentMethod]);

  useEffect(() => {
    if (isOpen && step === 'config' && !isFreePlan) {
      fetchMethods(subtotal);
    }
  }, [isOpen, fetchMethods, subtotal, step, isFreePlan]);

  // Polling ref for payment verification
  const pollingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const checkStatus = useCallback(async () => {
    if (!billingResult?.invoice?.id || isPaidSuccess) return;
    setIsCheckingStatus(true);
    try {
      const statusRes = await CheckPaymentStatus(billingResult.invoice.id);
      if (statusRes && statusRes.is_paid) {
        setIsPaidSuccess(true);
        if (pollingTimerRef.current) {
          clearInterval(pollingTimerRef.current);
          pollingTimerRef.current = null;
        }
      }
    } catch (err) {
      console.warn('Payment check error:', err);
    } finally {
      setIsCheckingStatus(false);
    }
  }, [billingResult, isPaidSuccess]);

  // Start polling when on payment step
  useEffect(() => {
    if (step === 'payment' && billingResult?.invoice?.id && !isPaidSuccess) {
      pollingTimerRef.current = setInterval(() => {
        checkStatus();
      }, 4000);
    }
    return () => {
      if (pollingTimerRef.current) {
        clearInterval(pollingTimerRef.current);
        pollingTimerRef.current = null;
      }
    };
  }, [step, billingResult, isPaidSuccess, checkStatus]);

  if (!isOpen) return null;

  const handleSeatChange = (newSeats: number) => {
    if (newSeats < minSeats) newSeats = minSeats;
    if (newSeats > maxSeats) newSeats = maxSeats;
    setSeats(newSeats);
  };

  const handleSelectPlan = (plan: domain.PlanPricing) => {
    const planType = plan.type;
    if (planType === 'free' && hasExistingFreeWS) {
      setErrorMessage(
        t('workspace.freeLimitReached', 'Maksimal 1 Ruang Kerja Gratis per akun. Anda sudah memiliki 1 Ruang Kerja Gratis aktif. Silakan pilih paket Pro.')
      );
      return;
    }
    setErrorMessage(null);
    setSelectedPlanKey(getPlanKey(plan));
    if (planType === 'free') {
      setSeats(2);
    } else if (planType === 'enterprise') {
      setSeats((prev) => Math.max(prev, 10));
    } else {
      setSeats((prev) => (prev > 100 || prev < 1 ? 5 : prev));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMessage(t('workspace.nameRequired', 'Workspace name is required.'));
      return;
    }

    if (isFreePlan && hasExistingFreeWS) {
      setErrorMessage(
        t('workspace.freeLimitReached', 'Maksimal 1 Ruang Kerja Gratis per akun. Anda sudah memiliki 1 Ruang Kerja Gratis aktif. Silakan pilih paket Pro.')
      );
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      if (isFreePlan) {
        // Create Free Workspace directly without payment step
        const newWs = await CreateWorkspace(trimmedName);
        if (newWs && newWs.id) {
          onSuccess(newWs);
          onClose();
        } else {
          throw new Error('Failed to create workspace');
        }
      } else {
        // Create Paid Workspace with seats & Duitku invoice inquiry
        if (!selectedPaymentMethod) {
          setErrorMessage(t('workspace.selectPaymentRequired', 'Please select a payment method.'));
          setIsSubmitting(false);
          return;
        }

        const res = await CreateWorkspaceWithBilling(trimmedName, seats, selectedPaymentMethod, discountedPricePerSeat);
        if (res && res.workspace) {
          setBillingResult(res);
          setStep('payment');
        } else {
          throw new Error('Failed to create workspace with billing');
        }
      }
    } catch (err: any) {
      console.error('Failed to create workspace:', err);
      const msg = typeof err === 'string' ? err : err?.message || 'Transaction failed. Please check connection and try again.';
      setErrorMessage(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyVA = () => {
    if (billingResult?.payment?.va_number) {
      navigator.clipboard.writeText(billingResult.payment.va_number);
      setCopiedVA(true);
      setTimeout(() => setCopiedVA(false), 2500);
    }
  };

  const handleOpenPaymentURL = () => {
    const url = billingResult?.payment?.payment_url;
    if (url) {
      try {
        BrowserOpenURL(url);
      } catch (err) {
        console.warn('Failed to open URL via BrowserOpenURL, falling back to window.open:', err);
        safeWindowOpen(url);
      }
    }
  };

  const handleFinish = () => {
    if (billingResult?.workspace) {
      onSuccess(billingResult.workspace);
    }
    onClose();
  };

  // Grouping payment methods into 4 vertical categories
  const bankMethods = paymentMethods.filter((pm) => getPaymentCategory(pm) === 'bank');
  const qrisMethods = paymentMethods.filter((pm) => getPaymentCategory(pm) === 'qris');
  const ewalletMethods = paymentMethods.filter((pm) => getPaymentCategory(pm) === 'other');
  const merchantMethods = paymentMethods.filter((pm) => getPaymentCategory(pm) === 'merchant');

  const paymentGroups = [
    { id: 'bank', title: t('workspace.catBank', 'Bank (Virtual Account)'), icon: 'account_balance', items: bankMethods },
    { id: 'qris', title: t('workspace.catQris', 'QRIS (Instant QR)'), icon: 'qr_code_2', items: qrisMethods },
    { id: 'other', title: t('workspace.catOther', 'E-Wallet & Lainnya'), icon: 'wallet', items: ewalletMethods },
    { id: 'merchant', title: t('workspace.catMerchant', 'Retail / Merchant'), icon: 'storefront', items: merchantMethods },
  ].filter((g) => g.items.length > 0);

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
      <div className="w-full max-w-5xl bg-surface-container border border-outline-variant rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh] h-[86vh]">
        {/* Header */}
        <div className="p-5 border-b border-outline-variant flex items-center justify-between bg-surface-container-high shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
              <span className="material-symbols-outlined text-[22px]">
                {step === 'config' ? 'domain_add' : 'receipt_long'}
              </span>
            </div>
            <div>
              <h3 className="font-headline-sm text-lg font-bold text-on-surface">
                {step === 'config'
                  ? t('workspace.createTitle', 'Create New Workspace')
                  : t('workspace.paymentCreatedTitle', 'Payment Instructions')}
              </h3>
              <p className="text-xs text-on-surface-variant">
                {step === 'config'
                  ? t('workspace.createDesc', 'Specify workspace name, choose subscription plan and seat capacity as needed.')
                  : billingResult?.workspace?.name}
              </p>
            </div>
          </div>
          <button
            onClick={isPaidSuccess ? handleFinish : onClose}
            className="p-1.5 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-[22px]">close</span>
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 flex-1 overflow-hidden flex flex-col min-h-0">
          {errorMessage && (
            <div className="p-3.5 mb-4 rounded-xl bg-error/10 border border-error/20 text-error flex items-start gap-2.5 text-xs animate-shake shrink-0">
              <span className="material-symbols-outlined text-[18px] shrink-0 mt-0.5">error</span>
              <span>{errorMessage}</span>
            </div>
          )}

          {step === 'config' ? (
            <form id="create-ws-form" onSubmit={handleSubmit} className="h-full flex flex-col min-h-0">
              <div className={`grid gap-6 h-full min-h-0 ${isFreePlan ? 'grid-cols-1 max-w-2xl mx-auto overflow-y-auto' : 'grid-cols-1 lg:grid-cols-12'}`}>
                {/* Left Column: Workspace Config & Static Non-Scrolling Billing Details */}
                <div className={`${isFreePlan ? 'w-full' : 'lg:col-span-5'} flex flex-col justify-between space-y-3.5 overflow-y-auto lg:overflow-y-visible pr-1`}>
                  {/* Workspace Name Input */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-on-surface uppercase tracking-wider">
                      {t('workspace.nameLabel', 'Workspace Name')} <span className="text-error">*</span>
                    </label>
                    <div className="relative">
                      <span className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-on-surface-variant text-[18px]">
                        corporate_fare
                      </span>
                      <input
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder={t('workspace.namePlaceholder', 'e.g., Acme Innovations')}
                        autoFocus
                        required
                        className="w-full bg-surface-container-low border border-outline-variant rounded-xl pl-10 pr-4 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/50 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-colors"
                      />
                    </div>
                  </div>

                  {/* Plan Selection Cards */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="block text-xs font-semibold text-on-surface uppercase tracking-wider">
                        {t('workspace.selectPlan', 'Choose Workspace Plan')}
                      </label>
                      {isLoadingPlans && (
                        <span className="text-[11px] text-primary flex items-center gap-1">
                          <span className="material-symbols-outlined text-[13px] animate-spin">sync</span>
                          {t('common.loading', 'Loading...')}
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      {plans.length === 0 ? (
                        <div className="col-span-2 p-6 rounded-xl bg-surface-container-low border border-outline-variant/60 flex items-center justify-center text-on-surface-variant text-xs gap-2">
                          <span className="material-symbols-outlined text-[18px] animate-spin text-primary">progress_activity</span>
                          <span>{t('workspace.loadingPlans', 'Loading pricing plans from server...')}</span>
                        </div>
                      ) : (
                        plans.map((plan) => {
                        const planKey = getPlanKey(plan);
                        const isSelected = getPlanKey(currentPlan) === planKey;
                        const isFree = plan.type === 'free';
                        const priceFormatted = isFree
                          ? 'Rp 0'
                          : formatCurrency(plan.discounted_price_per_seat);

                        return (
                          <div
                            key={planKey}
                            onClick={() => handleSelectPlan(plan)}
                            className={`p-3 rounded-xl border transition-all cursor-pointer relative overflow-hidden flex flex-col justify-between ${
                              isSelected
                                ? 'bg-primary/10 border-primary shadow-sm ring-1 ring-primary'
                                : isFree && hasExistingFreeWS
                                ? 'bg-surface-container-low/60 border-outline-variant/40 opacity-75 hover:border-amber-500/40'
                                : 'bg-surface-container-low border-outline-variant/60 hover:bg-surface-container-high'
                            }`}
                          >
                            <div>
                              <div className="flex items-center justify-between pb-1">
                                <span className={`text-xs font-bold ${isSelected ? 'text-primary' : 'text-on-surface'}`}>
                                  {plan.name}
                                </span>
                                {isFree ? (
                                  hasExistingFreeWS ? (
                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                                      {t('workspace.freeLimitBadge', 'Maks 1 Akun')}
                                    </span>
                                  ) : (
                                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-surface-container-highest text-on-surface-variant">
                                      {t('workspace.freeBadge', 'Free Forever')}
                                    </span>
                                  )
                                ) : plan.discount_percentage > 0 ? (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                                    HEMAT {Math.round(plan.discount_percentage)}%
                                  </span>
                                ) : (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary/20 text-primary border border-primary/30">
                                    {plan.billing_period || 'Monthly'}
                                  </span>
                                )}
                              </div>
                              <div className="text-base font-black text-on-surface pt-0.5">
                                {priceFormatted}
                                <span className="text-[11px] font-normal text-on-surface-variant">
                                  {isFree ? ' / forever' : ` / seat / ${plan.billing_period === 'yearly' ? 'tahun' : 'bulan'}`}
                                </span>
                              </div>
                              <p className="text-[11px] text-on-surface-variant mt-1 leading-snug">
                                {plan.features && plan.features.length > 0
                                  ? plan.features.slice(0, 2).join(', ')
                                  : isFree
                                  ? `${plan.included_seats || 2} Seats, Local SQLite Storage`
                                  : `Custom Seats (1-${plan.max_seats || 100}), Cloud Sync`}
                              </p>
                            </div>
                          </div>
                        );
                      })
                    )}
                    </div>
                  </div>

                  {/* Seats Counter (Active on Paid Plans) */}
                  {!isFreePlan ? (
                    <div className="space-y-2.5 p-3.5 rounded-xl bg-surface-container-low border border-outline-variant/60 animate-fade-in">
                      <div className="flex items-center justify-between">
                        <div>
                          <label className="block text-xs font-semibold text-on-surface uppercase tracking-wider">
                            {t('workspace.seatsLabel', 'Seat Capacity')} ({currentPlan.name})
                          </label>
                          <p className="text-[11px] text-on-surface-variant mt-0.5">
                            {t('workspace.seatsDesc', 'Number of team members who can collaborate in this workspace.')}
                          </p>
                        </div>
                        <span className="px-2 py-0.5 rounded-lg text-xs font-bold bg-primary/10 text-primary border border-primary/20 font-mono">
                          {seats} {t('workspace.seatsCount', 'Seats')}
                        </span>
                      </div>

                      {/* Counter buttons */}
                      <div className="flex items-center gap-3 pt-0.5">
                        <div className="flex items-center bg-surface-container border border-outline-variant rounded-xl overflow-hidden shadow-inner">
                          <button
                            type="button"
                            onClick={() => handleSeatChange(seats - 1)}
                            disabled={seats <= minSeats}
                            className="px-3 py-1.5 text-on-surface hover:bg-surface-container-highest disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
                          >
                            <span className="material-symbols-outlined text-[16px]">remove</span>
                          </button>
                          <input
                            type="number"
                            min={minSeats}
                            max={maxSeats}
                            value={seats}
                            onChange={(e) => handleSeatChange(parseInt(e.target.value, 10) || minSeats)}
                            className="w-14 text-center text-sm font-bold bg-transparent text-on-surface focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleSeatChange(seats + 1)}
                            disabled={seats >= maxSeats}
                            className="px-3 py-1.5 text-on-surface hover:bg-surface-container-highest disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
                          >
                            <span className="material-symbols-outlined text-[16px]">add</span>
                          </button>
                        </div>

                        {/* Preset quick buttons */}
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {[5, 10, 20, 50].filter(p => p >= minSeats && p <= maxSeats).map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => handleSeatChange(preset)}
                              className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                                seats === preset
                                  ? 'bg-primary text-on-primary border-primary shadow-sm'
                                  : 'bg-surface-container border-outline-variant/60 text-on-surface hover:bg-surface-container-high'
                              }`}
                            >
                              {preset}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="p-3.5 rounded-xl bg-surface-container-low border border-outline-variant/60 space-y-2 text-xs text-on-surface-variant animate-fade-in">
                      <div className="flex items-center gap-2 font-semibold text-on-surface">
                        <span className="material-symbols-outlined text-primary text-[18px]">verified</span>
                        <span>Fitur Termasuk pada {currentPlan.name || 'Plan'}:</span>
                      </div>
                      <ul className="space-y-1.5 pl-6 list-disc text-[11px] text-on-surface-variant">
                        {currentPlan.features && currentPlan.features.length > 0 ? (
                          currentPlan.features.map((feat, idx) => (
                            <li key={idx}>{feat}</li>
                          ))
                        ) : (
                          <>
                            <li>Kapasitas {isFreePlan ? (currentPlan.included_seats || 2) : seats} Seat Anggota Tim</li>
                            <li>Penyimpanan Lokal SQLite Terenkripsi Penuh</li>
                            <li>Client-side Zero-Knowledge Encryption (RSA-4096 & AES-256)</li>
                          </>
                        )}
                      </ul>
                    </div>
                  )}
                </div>

                {/* Right Column: Billing Details Card on Top, Scrollable Payment Methods Below */}
                {!isFreePlan && (
                  <div className="lg:col-span-7 flex flex-col min-h-0 h-full space-y-3 animate-fade-in border-t lg:border-t-0 lg:border-l border-outline-variant/60 lg:pl-6">
                    {/* Billing Details Card (Placed above Payment Methods) */}
                    <div className="p-3.5 rounded-xl bg-gradient-to-br from-primary/10 via-surface-container-high to-surface-container border border-primary/20 space-y-2.5 shrink-0 shadow-sm">
                      <div className="flex items-center justify-between pb-1.5 border-b border-outline-variant/40">
                        <div className="flex items-center gap-2">
                          <span className="material-symbols-outlined text-primary text-[17px]">receipt_long</span>
                          <span className="text-xs font-bold text-on-surface uppercase tracking-wider">
                            {t('workspace.billingSimulation', 'Billing Details')}
                          </span>
                        </div>
                        {currentPlan.discount_percentage > 0 && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black tracking-wider uppercase bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                            HEMAT {Math.round(currentPlan.discount_percentage)}%
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs text-on-surface-variant">
                        <div>
                          <span className="text-[10px] text-on-surface-variant/80 block">{t('workspace.pricePerSeat', 'Price per seat')}</span>
                          <div className="flex items-center gap-1 mt-0.5">
                            {originalPricePerSeat > discountedPricePerSeat && (
                              <span className="line-through text-on-surface-variant/60 text-[10px]">
                                {formatCurrency(originalPricePerSeat)}
                              </span>
                            )}
                            <span className="font-semibold text-on-surface text-xs">
                              {formatCurrency(discountedPricePerSeat)}
                            </span>
                          </div>
                        </div>

                        <div>
                          <span className="text-[10px] text-on-surface-variant/80 block">{t('workspace.subtotal', 'Subtotal')} ({seats} seats)</span>
                          <span className="font-semibold text-on-surface font-mono text-xs block mt-0.5">{formatCurrency(subtotal)}</span>
                        </div>

                        <div>
                          <span className="text-[10px] text-on-surface-variant/80 block">{t('workspace.paymentFee', 'Gateway Fee')}</span>
                          <span className="font-semibold text-on-surface font-mono text-xs block mt-0.5">
                            {feeAmount > 0 ? formatCurrency(feeAmount) : 'Gratis'}
                          </span>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-outline-variant/60 flex items-center justify-between">
                        <span className="text-xs font-bold text-on-surface">
                          {t('workspace.totalBill', 'Total Tagihan')}:
                        </span>
                        <span className="text-lg font-black text-primary font-mono tracking-tight">
                          {formatCurrency(totalAmount)}
                        </span>
                      </div>
                    </div>

                    {/* Payment Methods Section Header */}
                    <div className="flex items-center justify-between pb-1 border-b border-outline-variant/60 shrink-0">
                      <div className="flex items-center gap-2">
                        <span className="material-symbols-outlined text-primary text-[18px]">payments</span>
                        <label className="block text-xs font-bold text-on-surface uppercase tracking-wider">
                          {t('workspace.selectPaymentMethod', 'Select Payment Method')}
                        </label>
                      </div>
                      {isLoadingMethods && (
                        <span className="text-[11px] text-primary flex items-center gap-1">
                          <span className="material-symbols-outlined text-[13px] animate-spin">sync</span>
                          {t('common.loading', 'Loading channels...')}
                        </span>
                      )}
                    </div>

                    {/* Exclusively Scrollable Payment Groups Container */}
                    <div className="flex-1 overflow-y-auto pr-2 space-y-4 min-h-0">
                      {paymentGroups.map((group) => (
                        <div key={group.id} className="space-y-2">
                          {/* Group Subheader */}
                          <div className="flex items-center gap-2 px-1 text-xs font-bold text-on-surface sticky top-0 bg-surface-container py-1 z-10 backdrop-blur-sm">
                            <span className="material-symbols-outlined text-[16px] text-primary">{group.icon}</span>
                            <span>{group.title}</span>
                            <span className="text-[10px] px-1.5 py-0.2 rounded-full font-semibold bg-surface-container-highest text-on-surface-variant font-mono">
                              {group.items.length}
                            </span>
                          </div>

                          {/* Group Channels Grid */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {group.items.map((pm) => {
                              const isSelected = selectedPaymentMethod === pm.payment_method;
                              const feeNum = parseInt(pm.total_fee || '0', 10) || 0;

                              return (
                                <div
                                  key={pm.payment_method}
                                  onClick={() => setSelectedPaymentMethod(pm.payment_method)}
                                  className={`flex items-center justify-between p-2.5 rounded-xl border transition-all cursor-pointer ${
                                    isSelected
                                      ? 'bg-primary/10 border-primary shadow-sm text-primary font-semibold ring-1 ring-primary'
                                      : 'bg-surface-container-low border-outline-variant/60 hover:bg-surface-container-high text-on-surface'
                                  }`}
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    {pm.payment_image ? (
                                      <img
                                        src={pm.payment_image}
                                        alt={pm.payment_name}
                                        className="w-9 h-6 object-contain bg-white rounded p-0.5 shrink-0"
                                      />
                                    ) : (
                                      <div className="w-9 h-6 rounded bg-surface-container-highest flex items-center justify-center text-[9px] font-bold text-on-surface-variant shrink-0">
                                        {pm.payment_method}
                                      </div>
                                    )}
                                    <div className="min-w-0">
                                      <span className="text-xs font-medium text-on-surface truncate block">
                                        {pm.payment_name}
                                      </span>
                                      <span className="text-[10px] text-on-surface-variant">
                                        + Fee: {feeNum > 0 ? formatCurrency(feeNum) : 'Rp 0'}
                                      </span>
                                    </div>
                                  </div>

                                  <div
                                    className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ml-2 ${
                                      isSelected ? 'border-primary bg-primary' : 'border-outline-variant'
                                    }`}
                                  >
                                    {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-on-primary"></span>}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </form>
          ) : (
            /* Step 2: Payment Instructions & Live Polling */
            <div className="max-w-2xl mx-auto space-y-5 animate-fade-in py-2 overflow-y-auto h-full flex-1">
              {/* Payment Success Banner */}
              {isPaidSuccess ? (
                <div className="p-6 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-center space-y-3 animate-bounce-short">
                  <div className="w-14 h-14 rounded-full bg-emerald-500/20 flex items-center justify-center mx-auto text-emerald-400">
                    <span className="material-symbols-outlined text-[32px]">verified</span>
                  </div>
                  <h4 className="text-base font-bold text-emerald-300">
                    {t('workspace.paymentSuccess', 'Pembayaran Berhasil & Ruang Kerja Aktif!')}
                  </h4>
                  <p className="text-xs text-emerald-400/80">
                    Workspace <span className="font-bold text-emerald-200">{billingResult?.workspace?.name}</span> siap digunakan dengan {billingResult?.invoice?.seats} seat Pro.
                  </p>
                </div>
              ) : (
                /* Payment Waiting Box */
                <div className="p-5 rounded-2xl bg-surface-container-high border border-outline-variant space-y-5">
                  <div className="flex items-center justify-between pb-3 border-b border-outline-variant/60">
                    <div>
                      <span className="text-[11px] uppercase tracking-wider text-on-surface-variant block font-semibold">
                        Total Tagihan
                      </span>
                      <span className="text-2xl font-black text-primary font-mono">
                        {formatCurrency(totalAmount)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-400 text-xs font-semibold">
                      <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping"></span>
                      {t('workspace.paymentPending', 'Menunggu Pembayaran')}
                    </div>
                  </div>

                  {/* Virtual Account Display */}
                  {billingResult?.payment?.va_number && (
                    <div className="space-y-2">
                      <label className="block text-xs font-semibold text-on-surface uppercase tracking-wider">
                        {t('workspace.vaNumber', 'Nomor Virtual Account')} ({selectedFeeItem?.payment_name || 'VA'})
                      </label>
                      <div className="flex items-center justify-between p-4 rounded-xl bg-surface-container-lowest border border-primary/40 shadow-inner">
                        <span className="text-xl font-mono font-black text-on-surface tracking-wider">
                          {billingResult.payment.va_number}
                        </span>
                        <button
                          type="button"
                          onClick={handleCopyVA}
                          className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-primary text-on-primary hover:bg-primary-hover transition-colors shadow-sm cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-[16px]">
                            {copiedVA ? 'check' : 'content_copy'}
                          </span>
                          {copiedVA ? t('workspace.copiedVA', 'Tersalin!') : t('workspace.copyVA', 'Salin')}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* QRIS / QR String */}
                  {billingResult?.payment?.qr_string && (
                    <div className="space-y-2 text-center p-4 rounded-xl bg-surface-container-lowest border border-outline-variant">
                      <span className="block text-xs font-semibold text-on-surface uppercase tracking-wider mb-2">
                        {t('workspace.scanQRIS', 'Pindai QRIS untuk Membayar')}
                      </span>
                      <div className="w-48 h-48 bg-white p-2 rounded-xl mx-auto flex items-center justify-center shadow-md">
                        <img
                          src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(
                            billingResult.payment.qr_string
                          )}`}
                          alt="QRIS Code"
                          className="w-full h-full object-contain"
                        />
                      </div>
                    </div>
                  )}

                  {/* Payment URL */}
                  {billingResult?.payment?.payment_url && (
                    <div className="pt-2">
                      <button
                        type="button"
                        onClick={handleOpenPaymentURL}
                        className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-xs font-bold bg-secondary text-on-secondary hover:bg-secondary-hover transition-colors cursor-pointer shadow-sm"
                      >
                        <span className="material-symbols-outlined text-[18px]">open_in_new</span>
                        {t('workspace.openPaymentPage', 'Buka Halaman Pembayaran')}
                      </button>
                    </div>
                  )}

                  {/* Status Check Bar */}
                  <div className="pt-3 border-t border-outline-variant/60 flex items-center justify-between text-xs">
                    <span className="text-on-surface-variant text-[11px]">
                      Invoice ID: <span className="font-mono text-on-surface">{billingResult?.invoice?.id}</span>
                    </span>
                    <button
                      type="button"
                      onClick={checkStatus}
                      disabled={isCheckingStatus}
                      className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-semibold text-primary hover:bg-primary/10 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <span className={`material-symbols-outlined text-[16px] ${isCheckingStatus ? 'animate-spin' : ''}`}>
                        refresh
                      </span>
                      {t('workspace.checkStatus', 'Cek Status')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="p-4 border-t border-outline-variant flex items-center justify-end gap-3 bg-surface-container-high shrink-0">
          {step === 'config' ? (
            <>
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="px-5 py-2.5 rounded-xl text-xs font-semibold text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest transition-colors cursor-pointer"
              >
                {t('common.cancel', 'Cancel')}
              </button>
              <button
                type="submit"
                form="create-ws-form"
                disabled={isSubmitting || !name.trim()}
                className="flex items-center gap-2 px-6 py-2.5 rounded-xl text-xs font-bold bg-primary text-on-primary hover:bg-primary-hover transition-all shadow-md shadow-primary/20 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <span className="material-symbols-outlined text-[16px] animate-spin">sync</span>
                    {t('workspace.creatingPayment', 'Memproses...')}
                  </>
                ) : isFreePlan ? (
                  <>
                    <span className="material-symbols-outlined text-[16px]">add_circle</span>
                    {t('workspace.createFree', 'Create Free Workspace')}
                  </>
                ) : (
                  <>
                    <span className="material-symbols-outlined text-[16px]">payment</span>
                    {t('workspace.createAndPay', 'Create Workspace & Pay')}
                  </>
                )}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={handleFinish}
              className={`flex items-center gap-2 px-6 py-2.5 rounded-xl text-xs font-bold transition-all shadow-md cursor-pointer ${
                isPaidSuccess
                  ? 'bg-emerald-500 text-white hover:bg-emerald-600 shadow-emerald-500/20'
                  : 'bg-primary text-on-primary hover:bg-primary-hover shadow-primary/20'
              }`}
            >
              <span className="material-symbols-outlined text-[16px]">
                {isPaidSuccess ? 'check_circle' : 'done'}
              </span>
              {t('workspace.done', 'Done')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
