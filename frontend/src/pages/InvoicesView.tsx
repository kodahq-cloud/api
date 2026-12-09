import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  ListInvoices,
  GetPlans,
  GetPaymentMethods,
  CreateSubscriptionInvoice,
  CreatePaymentTransaction,
  CheckPaymentStatus,
  RefreshCurrentUser,
  DowngradeToFree,
} from '../../bindings/github.com/kodahq-cloud/api/app';
import { isUserExpired, isUserProActive } from '../contexts/WorkspaceAccess';
import { BrowserOpenURL } from '../lib/wails';
import * as domain from '../../bindings/github.com/kodahq-cloud/api/internal/domain/models';
import { useI18n } from '../utils/i18n';
import { formatPaymentMethod } from '../utils/payment';
import { safeWindowOpen } from '../utils/safeOpenUrl';

export interface InvoiceItem {
  id: string;
  workspace_id: string;
  plan_id?: string;
  type: string;
  seats: number;
  price: number;
  total_amount: number;
  period_start?: string;
  period_end?: string;
  status: string;
  payment_method?: string;
  payment_url?: string;
  payment_reference?: string;
  paid_at?: string;
  created_at: string;
  updated_at: string;
}

export interface InvoicesViewProps {
  currentWorkspace?: {
    id: string;
    name: string;
    type?: string;
    seats?: number;
  } | null;
  user?: any;
  onUserUpdated?: (updatedUser: any) => void;
  onDowngraded?: () => void;
}

export type InvoiceStatus = 'paid' | 'pending' | 'cancelled' | 'failed';

const ALL_STATUSES: { value: InvoiceStatus; labelKey: string; defaultLabel: string; dotClass: string }[] = [
  { value: 'paid', labelKey: 'invoices.statusPaid', defaultLabel: 'Paid', dotClass: 'bg-emerald-500' },
  { value: 'pending', labelKey: 'invoices.statusPending', defaultLabel: 'Pending', dotClass: 'bg-amber-500 animate-pulse' },
  { value: 'cancelled', labelKey: 'invoices.statusCancelled', defaultLabel: 'Cancelled', dotClass: 'bg-rose-500' },
  { value: 'failed', labelKey: 'invoices.statusFailed', defaultLabel: 'Failed', dotClass: 'bg-rose-500' },
];

export const InvoicesView: React.FC<InvoicesViewProps> = ({
  currentWorkspace,
  user,
  onUserUpdated,
  onDowngraded,
}) => {
  const { t } = useI18n();

  const [showSubscribeModal, setShowSubscribeModal] = useState(false);
  const [plans, setPlans] = useState<domain.PlanPricing[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<string>('plan_pro');
  const [paymentMethods, setPaymentMethods] = useState<domain.PaymentFeeItem[]>([]);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<string>('BC');
  const [isSubscribing, setIsSubscribing] = useState(false);
  const [subscribeError, setSubscribeError] = useState<string | null>(null);

  const userProActive = isUserProActive(user);
  const userProExpired = isUserExpired(user);
  const [invoices, setInvoices] = useState<InvoiceItem[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [page, setPage] = useState<number>(1);
  const [limit, setLimit] = useState<number>(10);
  const [selectedStatuses, setSelectedStatuses] = useState<InvoiceStatus[]>([]);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [isDropdownOpen, setIsDropdownOpen] = useState<boolean>(false);

  // Selected Invoice Detail Modal State
  const [selectedInvoice, setSelectedInvoice] = useState<InvoiceItem | null>(null);
  const [paymentTransaction, setPaymentTransaction] = useState<domain.PaymentTransactionResponse | null>(null);
  const [isLoadingPayment, setIsLoadingPayment] = useState<boolean>(false);
  const [isCheckingPayment, setIsCheckingPayment] = useState<boolean>(false);
  const [isCopiedVA, setIsCopiedVA] = useState<boolean>(false);
  const [modalMessage, setModalMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Debounce search query changes
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Fetch invoices online directly from server
  const fetchInvoices = useCallback(async () => {
    setIsLoading(true);
    setError(null);

    const statusesToSend =
      selectedStatuses.length === 0 || selectedStatuses.length === ALL_STATUSES.length
        ? []
        : selectedStatuses;

    try {
      const res: any = await ListInvoices(
        currentWorkspace?.id || '',
        page,
        limit,
        statusesToSend,
        debouncedSearch
      );

      if (res) {
        setInvoices(res.invoices || []);
        setTotal(res.total || 0);
        setTotalPages(res.total_pages || (res.total ? Math.ceil(res.total / limit) : 1));
      } else {
        setInvoices([]);
        setTotal(0);
        setTotalPages(1);
      }
    } catch (err: any) {
      console.error('Failed to fetch invoices from server:', err);
      setError(err?.message || 'Failed to connect to server. Check your connection and try again.');
      setInvoices([]);
      setTotal(0);
      setTotalPages(1);
    } finally {
      setIsLoading(false);
    }
  }, [currentWorkspace?.id, page, limit, selectedStatuses, debouncedSearch]);

  useEffect(() => {
    fetchInvoices();
  }, [fetchInvoices]);

  // When an invoice is opened in detail modal
  const handleOpenInvoice = async (inv: InvoiceItem) => {
    setSelectedInvoice(inv);
    setPaymentTransaction(null);
    setModalMessage(null);
    setIsCopiedVA(false);

    if (inv.status === 'pending') {
      const defaultMethod = inv.payment_method || 'BC';

      // Initiate or retrieve existing payment transaction
      setIsLoadingPayment(true);
      try {
        const txRes = await CreatePaymentTransaction(inv.id, defaultMethod);
        if (txRes && txRes.status_code === '00') {
          setPaymentTransaction(txRes);
        }
      } catch (err) {
        console.warn('Could not auto-fetch transaction:', err);
      } finally {
        setIsLoadingPayment(false);
      }
    }
  };

  const handleOpenPaymentGateway = () => {
    const url = paymentTransaction?.payment_url || selectedInvoice?.payment_url;
    if (url) {
      try {
        BrowserOpenURL(url);
      } catch (err) {
        console.warn('Failed to open BrowserOpenURL, falling back to window.open:', err);
        safeWindowOpen(url);
      }
    }
  };

  const handleCopyVA = (vaNumber: string) => {
    if (vaNumber) {
      navigator.clipboard.writeText(vaNumber);
      setIsCopiedVA(true);
      setTimeout(() => setIsCopiedVA(false), 2500);
    }
  };

  const handleCheckStatus = async () => {
    if (!selectedInvoice?.id) return;
    setIsCheckingPayment(true);
    setModalMessage(null);
    try {
      const res = await CheckPaymentStatus(selectedInvoice.id);
      if (res && res.is_paid) {
        setModalMessage({ type: 'success', text: t('workspace.paymentSuccess', 'Pembayaran Berhasil & Ruang Kerja Aktif!') });
        setSelectedInvoice((prev) => (prev ? { ...prev, status: 'paid' } : null));
        fetchInvoices();
      } else {
        setModalMessage({ type: 'error', text: 'Pembayaran belum terkonfirmasi dari payment gateway.' });
      }
    } catch (err: any) {
      console.error('Failed to check payment status:', err);
      setModalMessage({ type: 'error', text: err?.message || 'Gagal memeriksa status pembayaran.' });
    } finally {
      setIsCheckingPayment(false);
    }
  };

  const handleToggleStatus = (status: InvoiceStatus) => {
    setSelectedStatuses((prev) => {
      const exists = prev.includes(status);
      const next = exists ? prev.filter((s) => s !== status) : [...prev, status];
      return next;
    });
    setPage(1);
  };

  const handleToggleSelectAll = () => {
    if (selectedStatuses.length === ALL_STATUSES.length) {
      setSelectedStatuses([]);
    } else {
      setSelectedStatuses(ALL_STATUSES.map((s) => s.value));
    }
    setPage(1);
  };

  const handleClearAllFilters = () => {
    setSelectedStatuses([]);
    setSearchQuery('');
    setPage(1);
  };

  const handleLimitChange = (newLimit: number) => {
    setLimit(newLimit);
    setPage(1);
  };

  const formatDate = (dateStr?: string) => {
    if (!dateStr) return '-';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return dateStr;
      return d.toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return dateStr;
    }
  };

  const formatAmount = (amount: number) => {
    if (amount === 0) return 'Free';
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0,
    }).format(amount);
  };

  const renderStatusBadge = (status: string) => {
    const lower = (status || '').toLowerCase();
    switch (lower) {
      case 'paid':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-500 dark:text-emerald-400 border border-emerald-500/20 font-mono text-[11px] font-bold">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
            {t('invoices.statusPaid', 'Paid')}
          </span>
        );
      case 'pending':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-500 dark:text-amber-400 border border-amber-500/20 font-mono text-[11px] font-bold">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse"></span>
            {t('invoices.statusPending', 'Pending')}
          </span>
        );
      case 'cancelled':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-500/10 text-rose-500 dark:text-rose-400 border border-rose-500/20 font-mono text-[11px] font-bold">
            <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
            {t('invoices.statusCancelled', 'Cancelled')}
          </span>
        );
      case 'failed':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-500/10 text-rose-500 dark:text-rose-400 border border-rose-500/20 font-mono text-[11px] font-bold">
            <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
            {t('invoices.statusFailed', 'Failed')}
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-surface-container-high text-on-surface-variant border border-outline-variant font-mono text-[11px] font-medium uppercase">
            {status || 'Unknown'}
          </span>
        );
    }
  };

  const isAllChecked = selectedStatuses.length === ALL_STATUSES.length;
  const isPartiallyChecked = selectedStatuses.length > 0 && selectedStatuses.length < ALL_STATUSES.length;

  const getDropdownButtonLabel = () => {
    if (selectedStatuses.length === 0 || selectedStatuses.length === ALL_STATUSES.length) {
      return `${t('invoices.filterStatus', 'Status')}: ${t('invoices.allStatuses', 'All')}`;
    }
    if (selectedStatuses.length === 1) {
      const match = ALL_STATUSES.find((s) => s.value === selectedStatuses[0]);
      return `${t('invoices.filterStatus', 'Status')}: ${match ? t(match.labelKey, match.defaultLabel) : selectedStatuses[0]}`;
    }
    return `${t('invoices.filterStatus', 'Status')} (${selectedStatuses.length})`;
  };

  const startRecord = total === 0 ? 0 : (page - 1) * limit + 1;
  const endRecord = Math.min(page * limit, total);

  return (
    <div className="flex-1 flex flex-col h-full bg-background overflow-hidden relative">
      {/* Page Header */}
      <div className="px-6 py-4 border-b border-outline-variant/60 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 shrink-0 bg-surface-container-low">
        <div>
          <h1 className="font-headline-sm text-base font-semibold text-on-surface">
            {t('invoices.overview', 'Invoices & Billing History')}
          </h1>
          <p className="font-body-sm text-xs text-on-surface-variant mt-0.5">
            {currentWorkspace?.name
              ? `Real-time invoice records and payment history for workspace "${currentWorkspace.name}".`
              : t('invoices.overviewDesc', 'Real-time online invoice history for your active workspace.')}
          </p>
        </div>

        <button
          onClick={fetchInvoices}
          disabled={isLoading}
          className="shrink-0 bg-surface-container hover:bg-surface-container-high text-on-surface border border-outline-variant font-label-xs text-xs px-3 py-1.5 rounded-md transition-colors flex items-center gap-1.5 font-medium disabled:opacity-50 cursor-pointer"
          title="Refresh invoices"
        >
          <span className={`material-symbols-outlined text-[16px] text-on-surface-variant ${isLoading ? 'animate-spin text-primary' : ''}`}>
            refresh
          </span>
          {t('common.refresh', 'Refresh')}
        </button>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 overflow-y-auto px-6 py-5 space-y-3.5">
        {/* Account Subscription Overview Card */}
        {user && !user.is_guest && (
          <div className="p-4 rounded-xl bg-surface-container border border-outline-variant/80 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border bg-primary/10 text-primary border-primary/20">
                  {userProActive
                    ? t('subscription.proActive', 'Pro Plan')
                    : userProExpired
                      ? t('subscription.proExpired', 'Pro Expired (Locked)')
                      : t('subscription.freeOffline', 'Free (Offline)')}
                </span>
                {user.subscription_end_at && (
                  <span className="text-xs text-on-surface-variant">
                    {userProExpired ? 'Expired on ' : 'Valid until '}
                    {new Date(user.subscription_end_at).toLocaleDateString()}
                  </span>
                )}
              </div>
              <p className="text-xs text-on-surface-variant">
                {userProActive
                  ? t('subscription.proDesc', 'Unlimited workspaces, cloud sync, and team collaboration are active for your account.')
                  : userProExpired
                    ? t('subscription.expiredDesc', 'Your Pro subscription has ended. Renew Pro to unlock all workspaces & sync, or switch back to Free (offline default workspace).')
                    : t('subscription.freeDesc', 'You are on the Free offline plan (default workspace only, no cloud sync). Upgrade to Pro to unlock unlimited workspaces & sync.')}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {userProExpired && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const updated = await DowngradeToFree();
                      if (updated && onUserUpdated) onUserUpdated(updated);
                      if (onDowngraded) onDowngraded();
                    } catch (err) {
                      console.error('Failed to downgrade to free:', err);
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg border border-outline-variant hover:bg-surface-container-highest text-xs font-semibold text-on-surface cursor-pointer"
                >
                  {t('workspace.downgradeToFree', 'Switch to Free')}
                </button>
              )}
              <button
                type="button"
                onClick={async () => {
                  setSubscribeError(null);
                  setShowSubscribeModal(true);
                  try {
                    const fetched = await GetPlans();
                    const proPlans = (fetched || []).filter(
                      (p): p is NonNullable<typeof p> => Boolean(p && p.type === 'pro')
                    );
                    setPlans(proPlans);
                    if (proPlans.length > 0 && !proPlans.some((p) => p.id === selectedPlanId)) {
                      setSelectedPlanId(proPlans[0].id);
                    }
                    const amt = proPlans[0]?.discounted_price_per_seat || 30000;
                    const pmRes = await GetPaymentMethods(Math.round(amt));
                    if (pmRes?.payment_fee) {
                      const validFees = pmRes.payment_fee.filter(
                        (m): m is NonNullable<typeof m> => Boolean(m)
                      );
                      setPaymentMethods(validFees);
                      if (
                        validFees.length > 0 &&
                        !validFees.some((m) => m.payment_method === selectedPaymentMethod)
                      ) {
                        setSelectedPaymentMethod(validFees[0].payment_method);
                      }
                    }
                  } catch (err) {
                    console.error('Failed to load plans:', err);
                  }
                }}
                className="px-3.5 py-1.5 rounded-lg bg-primary hover:bg-primary-hover text-on-primary text-xs font-bold transition-all shadow-sm cursor-pointer"
              >
                {userProActive
                  ? t('subscription.renewPro', 'Extend Pro')
                  : userProExpired
                    ? t('subscription.renewProNow', 'Renew Pro')
                    : t('subscription.upgradePro', 'Upgrade to Pro')}
              </button>
            </div>
          </div>
        )}

        {/* Error Alert */}
        {error && (
          <div className="p-3 bg-error/10 border border-error/20 rounded-lg flex items-center justify-between text-error text-xs">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-[18px]">error</span>
              <p className="font-medium">{error}</p>
            </div>
            <button
              onClick={fetchInvoices}
              className="text-[11px] font-semibold px-2.5 py-1 bg-error/20 hover:bg-error/30 rounded transition-colors cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {/* Toolbar: Search and Status Multi-Select Dropdown */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
          {/* Search Input */}
          <div className="relative flex-1 min-w-[220px]">
            <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-on-surface-variant text-[16px]">
              search
            </span>
            <input
              type="text"
              placeholder={t('invoices.searchPlaceholder', 'Search by invoice ID...')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-8 pr-7 py-1.5 bg-surface-container border border-outline-variant rounded-md text-xs text-on-surface placeholder:text-on-surface-variant/60 focus:outline-none focus:border-primary transition-colors"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-on-surface-variant hover:text-on-surface cursor-pointer"
              >
                <span className="material-symbols-outlined text-[14px]">close</span>
              </button>
            )}
          </div>

          {/* Status Filter Dropdown */}
          <div className="relative shrink-0" ref={dropdownRef}>
            <button
              type="button"
              onClick={() => setIsDropdownOpen((prev) => !prev)}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-md border text-xs font-medium transition-all cursor-pointer ${
                isPartiallyChecked
                  ? 'bg-primary/10 border-primary/40 text-primary'
                  : 'bg-surface-container border-outline-variant text-on-surface hover:bg-surface-container-high'
              }`}
              title="Filter by status"
              aria-expanded={isDropdownOpen}
              aria-haspopup="true"
            >
              <span className="material-symbols-outlined text-[16px] text-on-surface-variant">
                tune
              </span>
              <span>{getDropdownButtonLabel()}</span>
              {isPartiallyChecked && (
                <span className="w-1.5 h-1.5 rounded-full bg-primary shrink-0"></span>
              )}
              <span className={`material-symbols-outlined text-[16px] text-on-surface-variant transition-transform duration-150 ${isDropdownOpen ? 'rotate-180' : ''}`}>
                expand_more
              </span>
            </button>

            {/* Dropdown Menu */}
            {isDropdownOpen && (
              <div className="absolute right-0 mt-1.5 w-56 bg-surface-container-high border border-outline-variant rounded-xl shadow-xl z-30 py-2 animate-fade-in divide-y divide-outline-variant/60">
                {/* Select All / Deselect All Action Header */}
                <div className="px-3 pb-2 flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-on-surface-variant uppercase tracking-wider">
                    Status Filter
                  </span>
                  <button
                    type="button"
                    onClick={handleToggleSelectAll}
                    className="text-[11px] font-medium text-primary hover:underline cursor-pointer"
                  >
                    {isAllChecked ? 'Deselect All' : 'Select All'}
                  </button>
                </div>

                {/* Checkbox Options List */}
                <div className="py-1.5 px-1 space-y-0.5">
                  {ALL_STATUSES.map((status) => {
                    const checked = selectedStatuses.includes(status.value);
                    return (
                      <label
                        key={status.value}
                        className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg hover:bg-surface-container-highest transition-colors cursor-pointer text-xs select-none"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => handleToggleStatus(status.value)}
                          className="w-3.5 h-3.5 rounded border-outline-variant text-primary focus:ring-primary focus:ring-offset-0 bg-surface cursor-pointer accent-primary"
                        />
                        <span className={`w-2 h-2 rounded-full ${status.dotClass} shrink-0`}></span>
                        <span className="flex-1 text-on-surface font-medium capitalize">
                          {t(status.labelKey, status.defaultLabel)}
                        </span>
                      </label>
                    );
                  })}
                </div>

                {/* Dropdown Footer Active Selection Hint */}
                {isPartiallyChecked && (
                  <div className="pt-2 px-3 flex items-center justify-between text-[11px]">
                    <span className="text-on-surface-variant">
                      {selectedStatuses.length} selected
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedStatuses([]);
                        setPage(1);
                      }}
                      className="text-error hover:underline font-medium cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Invoices Table Card */}
        <div className="border border-outline-variant/70 rounded-lg bg-surface-container-low overflow-hidden shadow-2xs flex flex-col">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-outline-variant bg-surface-container-high/40">
                  <th className="px-4 py-2.5 font-label-xs text-[11px] text-on-surface-variant font-medium uppercase tracking-wider">
                    Invoice ID
                  </th>
                  <th className="px-4 py-2.5 font-label-xs text-[11px] text-on-surface-variant font-medium uppercase tracking-wider">
                    Date
                  </th>
                  <th className="px-4 py-2.5 font-label-xs text-[11px] text-on-surface-variant font-medium uppercase tracking-wider">
                    Type
                  </th>
                  <th className="px-4 py-2.5 font-label-xs text-[11px] text-on-surface-variant font-medium uppercase tracking-wider">
                    Plan
                  </th>
                  <th className="px-4 py-2.5 font-label-xs text-[11px] text-on-surface-variant font-medium uppercase tracking-wider">
                    Amount
                  </th>
                  <th className="px-4 py-2.5 font-label-xs text-[11px] text-on-surface-variant font-medium uppercase tracking-wider">
                    Payment Method
                  </th>
                  <th className="px-4 py-2.5 font-label-xs text-[11px] text-on-surface-variant font-medium uppercase tracking-wider">
                    Status
                  </th>
                  <th className="px-4 py-2.5 font-label-xs text-[11px] text-on-surface-variant font-medium uppercase tracking-wider text-right">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/40">
                {isLoading ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-12 text-center text-on-surface-variant">
                      <div className="flex flex-col items-center justify-center gap-2">
                        <span className="material-symbols-outlined text-[24px] text-primary animate-spin">
                          progress_activity
                        </span>
                        <p className="text-xs font-medium">{t('common.loading', 'Fetching invoices online...')}</p>
                      </div>
                    </td>
                  </tr>
                ) : invoices.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-12 text-center text-on-surface-variant">
                      <div className="flex flex-col items-center justify-center gap-1.5">
                        <span className="material-symbols-outlined text-[28px] text-on-surface-variant/40">
                          receipt_long
                        </span>
                        <p className="text-xs font-semibold text-on-surface">{t('invoices.noInvoices', 'No invoices found')}</p>
                        <p className="text-[11px] text-on-surface-variant">
                          {isPartiallyChecked || searchQuery
                            ? t('invoices.noInvoicesDesc', 'No invoices match the current filter or search criteria.')
                            : t('invoices.noInvoicesDesc', 'There are no billing invoices recorded for this workspace yet.')}
                        </p>
                        {(isPartiallyChecked || searchQuery) && (
                          <button
                            onClick={handleClearAllFilters}
                            className="mt-1 text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                          >
                            Clear all filters
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ) : (
                  invoices.map((inv) => (
                    <tr
                      key={inv.id}
                      onClick={() => handleOpenInvoice(inv)}
                      className="hover:bg-surface-container-high/60 transition-colors cursor-pointer group"
                    >
                      <td className="px-4 py-3 text-on-surface font-mono text-xs font-semibold group-hover:text-primary transition-colors">
                        {inv.id}
                      </td>
                      <td className="px-4 py-3 text-on-surface-variant text-xs">
                        {formatDate(inv.created_at)}
                      </td>
                      <td className="px-4 py-3 text-on-surface text-xs font-medium capitalize">
                        {inv.type || 'Subscription'}
                      </td>
                      <td className="px-4 py-3 text-on-surface-variant font-mono text-xs">
                        {inv.plan_id?.toLowerCase().includes('enterprise')
                          ? `${inv.seats} seats`
                          : plans.find((p) => p.id === inv.plan_id)?.name || (inv.plan_id === 'plan_pro_yearly' ? 'Pro (Tahunan)' : 'Pro')}
                      </td>
                      <td className="px-4 py-3 text-on-surface font-mono text-xs font-semibold">
                        {formatAmount(inv.total_amount)}
                      </td>
                      <td className="px-4 py-3 text-on-surface text-xs font-medium">
                        {formatPaymentMethod(inv.payment_method)}
                      </td>
                      <td className="px-4 py-3">
                        {renderStatusBadge(inv.status)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenInvoice(inv);
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline cursor-pointer bg-primary/10 hover:bg-primary/20 px-2.5 py-1 rounded-lg transition-colors"
                        >
                          {inv.status === 'pending' ? t('invoices.payNow', 'Bayar') : t('invoices.viewReceipt', 'Rincian')}
                          <span className="material-symbols-outlined text-[14px]">chevron_right</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Controls */}
          <div className="px-4 py-3 border-t border-outline-variant/60 flex flex-col sm:flex-row items-center justify-between gap-3 bg-surface-container">
            {/* Range and Total Info */}
            <div className="flex items-center gap-3 text-xs text-on-surface-variant">
              <span>
                Showing <strong className="text-on-surface font-mono">{startRecord}</strong> to{' '}
                <strong className="text-on-surface font-mono">{endRecord}</strong> of{' '}
                <strong className="text-on-surface font-mono">{total}</strong> invoices
              </span>

              {/* Rows per page selector */}
              <div className="flex items-center gap-1.5">
                <span>Per page:</span>
                <div className="relative">
                  <select
                    value={limit}
                    onChange={(e) => handleLimitChange(Number(e.target.value))}
                    className="bg-surface-container-lowest border border-outline-variant rounded pl-2 pr-6 py-0.5 text-xs text-on-surface focus:outline-none focus:border-primary appearance-none cursor-pointer"
                  >
                    <option value={5} className="bg-surface-container-lowest text-on-surface">5</option>
                    <option value={10} className="bg-surface-container-lowest text-on-surface">10</option>
                    <option value={20} className="bg-surface-container-lowest text-on-surface">20</option>
                    <option value={50} className="bg-surface-container-lowest text-on-surface">50</option>
                  </select>
                  <span className="material-symbols-outlined text-[14px] text-on-surface-variant pointer-events-none absolute right-1 top-1/2 -translate-y-1/2">
                    expand_more
                  </span>
                </div>
              </div>
            </div>

            {/* Page Buttons */}
            <div className="flex items-center gap-1">
              <button
                onClick={() => setPage(1)}
                disabled={page <= 1 || isLoading}
                className="p-1 rounded border border-outline-variant hover:bg-surface-container-highest text-on-surface-variant disabled:opacity-40 disabled:hover:bg-transparent transition-colors cursor-pointer"
                title="First Page"
              >
                <span className="material-symbols-outlined text-[15px]">first_page</span>
              </button>
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1 || isLoading}
                className="p-1 rounded border border-outline-variant hover:bg-surface-container-highest text-on-surface-variant disabled:opacity-40 disabled:hover:bg-transparent transition-colors cursor-pointer"
                title={t('invoices.prev', 'Previous Page')}
              >
                <span className="material-symbols-outlined text-[15px]">chevron_left</span>
              </button>

              <span className="px-2.5 py-0.5 text-xs font-mono text-on-surface font-medium bg-surface-container-high rounded border border-outline-variant">
                {t('invoices.page', 'Page')} {page} {t('invoices.of', 'of')} {Math.max(1, totalPages)}
              </span>

              <button
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages || isLoading}
                className="p-1 rounded border border-outline-variant hover:bg-surface-container-highest text-on-surface-variant disabled:opacity-40 disabled:hover:bg-transparent transition-colors cursor-pointer"
                title={t('invoices.next', 'Next Page')}
              >
                <span className="material-symbols-outlined text-[15px]">chevron_right</span>
              </button>
              <button
                onClick={() => setPage(totalPages)}
                disabled={page >= totalPages || isLoading}
                className="p-1 rounded border border-outline-variant hover:bg-surface-container-highest text-on-surface-variant disabled:opacity-40 disabled:hover:bg-transparent transition-colors cursor-pointer"
                title="Last Page"
              >
                <span className="material-symbols-outlined text-[15px]">last_page</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Invoice Detail & Payment Modal */}
      {selectedInvoice && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-2xl bg-surface-container border border-outline-variant rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            {/* Header */}
            <div className="p-5 border-b border-outline-variant flex items-center justify-between bg-surface-container-high shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
                  <span className="material-symbols-outlined text-[22px]">receipt_long</span>
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-headline-sm text-base font-bold text-on-surface">
                      Invoice #{selectedInvoice.id.slice(0, 8)}...
                    </h3>
                    {renderStatusBadge(selectedInvoice.status)}
                  </div>
                  <p className="text-xs text-on-surface-variant font-mono">
                    ID: {selectedInvoice.id}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setSelectedInvoice(null)}
                className="p-1.5 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest transition-colors cursor-pointer"
              >
                <span className="material-symbols-outlined text-[22px]">close</span>
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto space-y-5 flex-1">
              {/* Alert Feedback */}
              {modalMessage && (
                <div
                  className={`p-3.5 rounded-xl border flex items-start gap-2.5 text-xs animate-fade-in ${
                    modalMessage.type === 'success'
                      ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                      : 'bg-error/10 border-error/20 text-error'
                  }`}
                >
                  <span className="material-symbols-outlined text-[18px] shrink-0 mt-0.5">
                    {modalMessage.type === 'success' ? 'verified' : 'error'}
                  </span>
                  <span>{modalMessage.text}</span>
                </div>
              )}

              {/* Invoice Summary Card */}
              <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant/60 space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                  <div>
                    <span className="text-[10px] text-on-surface-variant uppercase tracking-wider block">Tipe / Paket</span>
                    <span className="font-bold text-on-surface capitalize">{selectedInvoice.type || 'Subscription'}</span>
                    {selectedInvoice.plan_id?.toLowerCase().includes('enterprise') && (
                      <span className="text-[11px] text-on-surface-variant font-mono block">({selectedInvoice.seats} seats)</span>
                    )}
                  </div>
                  <div>
                    <span className="text-[10px] text-on-surface-variant uppercase tracking-wider block">Total Tagihan</span>
                    <span className="font-bold text-primary text-sm font-mono block">
                      {formatAmount(selectedInvoice.total_amount)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-on-surface-variant uppercase tracking-wider block">Metode Pembayaran</span>
                    <span className="font-bold text-on-surface text-xs block">
                      {formatPaymentMethod(selectedInvoice.payment_method)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-on-surface-variant uppercase tracking-wider block">Tanggal Terbit</span>
                    <span className="text-on-surface font-medium block">{formatDate(selectedInvoice.created_at)}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-on-surface-variant uppercase tracking-wider block">Status</span>
                    <div className="mt-0.5">{renderStatusBadge(selectedInvoice.status)}</div>
                  </div>
                </div>
              </div>

              {/* Active Paid State */}
              {selectedInvoice.status === 'paid' ? (
                <div className="p-5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-center space-y-3">
                  <div className="w-12 h-12 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto">
                    <span className="material-symbols-outlined text-[28px]">verified</span>
                  </div>
                  <h4 className="text-base font-bold text-emerald-300">Tagihan Sudah Lunas</h4>
                  <p className="text-xs text-emerald-400/80">
                    {selectedInvoice.plan_id?.toLowerCase().includes('enterprise')
                      ? `Pembayaran telah diverifikasi. Kapasitas ${selectedInvoice.seats} seat aktif untuk workspace Anda.`
                      : 'Pembayaran telah diverifikasi. Langganan Pro Anda telah aktif.'}
                  </p>
                  {selectedInvoice.paid_at && (
                    <p className="text-[11px] text-on-surface-variant font-mono">
                      Waktu Bayar: {formatDate(selectedInvoice.paid_at)}
                    </p>
                  )}
                </div>
              ) : selectedInvoice.status === 'pending' ? (
                /* Pending Payment Options & Details */
                <div className="space-y-4">
                  {/* Payment Details Box */}
                  <div className="p-5 rounded-2xl bg-surface-container-high border border-outline-variant space-y-4">
                    {isLoadingPayment ? (
                      <div className="py-8 text-center space-y-2">
                        <span className="material-symbols-outlined text-[28px] text-primary animate-spin">
                          progress_activity
                        </span>
                        <p className="text-xs font-medium text-on-surface-variant">Memuat rincian pembayaran...</p>
                      </div>
                    ) : (
                      <>
                        {/* Virtual Account Number */}
                        {paymentTransaction?.va_number && (
                          <div className="space-y-2">
                            <label className="block text-xs font-semibold text-on-surface uppercase tracking-wider">
                              {t('workspace.vaNumber', 'Nomor Virtual Account')}
                            </label>
                            <div className="flex items-center justify-between p-4 rounded-xl bg-surface-container-lowest border border-primary/40 shadow-inner">
                              <span className="text-xl font-mono font-black text-on-surface tracking-wider">
                                {paymentTransaction.va_number}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopyVA(paymentTransaction.va_number)}
                                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-primary text-on-primary hover:bg-primary-hover transition-colors shadow-sm cursor-pointer"
                              >
                                <span className="material-symbols-outlined text-[16px]">
                                  {isCopiedVA ? 'check' : 'content_copy'}
                                </span>
                                {isCopiedVA ? t('workspace.copiedVA', 'Tersalin!') : t('workspace.copyVA', 'Salin')}
                              </button>
                            </div>
                          </div>
                        )}

                        {/* QRIS / QR String */}
                        {paymentTransaction?.qr_string && (
                          <div className="space-y-2 text-center p-4 rounded-xl bg-surface-container-lowest border border-outline-variant">
                            <span className="block text-xs font-semibold text-on-surface uppercase tracking-wider mb-2">
                              {t('workspace.scanQRIS', 'Pindai QRIS untuk Membayar')}
                            </span>
                            <div className="w-44 h-44 bg-white p-2 rounded-xl mx-auto flex items-center justify-center shadow-md">
                              <img
                                src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(
                                  paymentTransaction.qr_string
                                )}`}
                                alt="QRIS Code"
                                className="w-full h-full object-contain"
                              />
                            </div>
                          </div>
                        )}

                        {/* Open Payment Gateway Button */}
                        {(paymentTransaction?.payment_url || selectedInvoice.payment_url) && (
                          <button
                            type="button"
                            onClick={handleOpenPaymentGateway}
                            className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-xs font-bold bg-secondary text-on-secondary hover:bg-secondary-hover transition-colors cursor-pointer shadow-sm"
                          >
                            <span className="material-symbols-outlined text-[18px]">open_in_new</span>
                            {t('workspace.openPaymentPage', 'Buka Halaman Pembayaran')}
                          </button>
                        )}

                        {/* Status Check Bar */}
                        <div className="pt-3 border-t border-outline-variant/60 flex items-center justify-between text-xs">
                          <span className="text-on-surface-variant text-[11px]">
                            Menunggu konfirmasi pembayaran...
                          </span>
                          <button
                            type="button"
                            onClick={handleCheckStatus}
                            disabled={isCheckingPayment}
                            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-semibold text-primary hover:bg-primary/10 transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <span className={`material-symbols-outlined text-[16px] ${isCheckingPayment ? 'animate-spin' : ''}`}>
                              refresh
                            </span>
                            {t('workspace.checkStatus', 'Cek Status Pembayaran')}
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              ) : null}
            </div>

            {/* Footer */}
            <div className="p-4 border-t border-outline-variant flex items-center justify-end bg-surface-container-high shrink-0">
              <button
                type="button"
                onClick={() => setSelectedInvoice(null)}
                className="px-5 py-2 rounded-xl text-xs font-semibold bg-surface-container-highest text-on-surface hover:bg-surface-container-highest/80 transition-colors cursor-pointer"
              >
                {t('common.close', 'Tutup')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pro Subscription Modal */}
      {showSubscribeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-fade-in">
          <div className="w-full max-w-md bg-surface-container border border-outline-variant rounded-2xl shadow-2xl overflow-hidden flex flex-col">
            <div className="px-6 py-4 border-b border-outline-variant/60 flex items-center justify-between bg-surface-container-low">
              <h2 className="font-headline-sm text-base font-bold text-on-surface">
                {userProActive || userProExpired
                  ? t('subscription.renewTitle', 'Renew Pro Subscription')
                  : t('subscription.upgradeTitle', 'Upgrade to Pro')}
              </h2>
              <button
                type="button"
                onClick={() => setShowSubscribeModal(false)}
                className="p-1.5 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            <div className="p-6 space-y-4">
              {subscribeError && (
                <div className="p-3 rounded-xl bg-error/10 border border-error/30 text-error text-xs font-medium">
                  {subscribeError}
                </div>
              )}

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-on-surface-variant">
                  {t('subscription.selectPlan', 'Select Pro Plan')}
                </label>
                <div className="grid grid-cols-1 gap-2">
                  {plans.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedPlanId(p.id)}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between ${
                        selectedPlanId === p.id
                          ? 'border-primary bg-primary/10'
                          : 'border-outline-variant bg-surface-container-low hover:bg-surface-container-high'
                      }`}
                    >
                      <div>
                        <div className="text-xs font-bold text-on-surface">{p.name}</div>
                        <div className="text-[11px] text-on-surface-variant capitalize">{p.billing_period}</div>
                      </div>
                      <div className="text-sm font-bold text-primary font-mono">
                        Rp {Number(p.discounted_price_per_seat || 0).toLocaleString('id-ID')}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {paymentMethods.length > 0 && (
                <div className="space-y-2">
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

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowSubscribeModal(false)}
                  disabled={isSubscribing}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-on-surface-variant hover:bg-surface-container-highest cursor-pointer"
                >
                  {t('common.cancel', 'Cancel')}
                </button>
                <button
                  type="button"
                  disabled={isSubscribing}
                  onClick={async () => {
                    setIsSubscribing(true);
                    setSubscribeError(null);
                    try {
                      const invType = userProActive || userProExpired ? 'renewal' : 'subscription';
                      const inv = await CreateSubscriptionInvoice(selectedPlanId, invType, selectedPaymentMethod);
                      if (!inv?.id) throw new Error('Failed to create invoice');
                      const tx = await CreatePaymentTransaction(inv.id, selectedPaymentMethod);
                      setShowSubscribeModal(false);
                      await fetchInvoices();
                      if (tx?.payment_url) {
                        try {
                          BrowserOpenURL(tx.payment_url);
                        } catch {
                          safeWindowOpen(tx.payment_url);
                        }
                      }
                      const updated = await RefreshCurrentUser();
                      if (updated && onUserUpdated) onUserUpdated(updated);
                    } catch (err: any) {
                      setSubscribeError(err?.message || String(err) || 'Failed to initiate payment');
                    } finally {
                      setIsSubscribing(false);
                    }
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-primary hover:bg-primary-hover text-on-primary shadow-md disabled:opacity-50 cursor-pointer"
                >
                  {isSubscribing ? t('common.processing', 'Processing...') : t('subscription.payNow', 'Continue to Payment')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default InvoicesView;
