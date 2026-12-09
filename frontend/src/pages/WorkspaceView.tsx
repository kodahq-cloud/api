import { compact } from '../lib/compact';
import React, { useState, useEffect, useCallback } from 'react';
import { GetTeams, GetPlans, InviteMember, DowngradeWorkspace, CreateInvoice, CreatePaymentTransaction, RemoveWorkspaceUser, DeleteWorkspace, LeaveWorkspace, ResendInvitation, RevokeInvitation } from '../../bindings/github.com/kodahq-cloud/api/app';
import { BrowserOpenURL } from '../lib/wails';
import * as domain from '../../bindings/github.com/kodahq-cloud/api/internal/domain/models';
import { LocalWorkspace } from '../types/workspace';
import { getErrorMessage } from '../utils/error';
import { WorkspaceConfirmModal, WorkspaceActionType } from '../components/WorkspaceConfirmModal';
import { ProjectAccessModal } from '../components/ProjectAccessModal';
import { useToast } from '../components/Toast';
import { useI18n } from '../utils/i18n';
import { useWorkspaceAccess } from '../contexts/WorkspaceAccess';
import { COMMON_PAYMENT_METHODS, formatPaymentMethod } from '../utils/payment';
import { safeWindowOpen } from '../utils/safeOpenUrl';

interface WorkspaceViewProps {
  currentWorkspace?: LocalWorkspace | null;
  onWorkspaceDeleted?: () => void;
  onWorkspaceLeft?: () => void;
  onWorkspaceUpdated?: () => void;
  onShowToast?: (message: string, type: 'success' | 'error') => void;
}

export const WorkspaceView: React.FC<WorkspaceViewProps> = ({
  currentWorkspace,
  onWorkspaceDeleted,
  onWorkspaceLeft,
  onWorkspaceUpdated,
  onShowToast,
}) => {
  const { t } = useI18n();
  const toast = useToast();
  const handleShowToast = (msg: string, type: 'success' | 'error') => {
    if (onShowToast) onShowToast(msg, type);
    else toast.showToast(msg, type);
  };
  const [teamsData, setTeamsData] = useState<domain.WorkspaceTeamsResponse | null>(null);
  const [members, setMembers] = useState<domain.TeamMember[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [showAddLimitModal, setShowAddLimitModal] = useState(false);
  const [showRenewModal, setShowRenewModal] = useState(false);
  const [upgradeSeats, setUpgradeSeats] = useState<number>(3);
  const [isUpgrading, setIsUpgrading] = useState<boolean>(false);
  const [isRenewing, setIsRenewing] = useState<boolean>(false);
  const [plans, setPlans] = useState<domain.PlanPricing[]>([]);
  const [selectedBillingPeriod, setSelectedBillingPeriod] = useState<'monthly' | 'yearly'>('monthly');

  useEffect(() => {
    if (typeof GetPlans === 'function') {
      GetPlans()
        .then((res) => {
          if (res && res.length > 0) {
            setPlans(compact(res));
          }
        })
        .catch((err) => console.warn('Failed to load plans:', err));
    }
  }, []);

  const proMonthlyPlan = plans.find((p) => p.type === 'pro' && p.billing_period !== 'yearly');
  const proYearlyPlan = plans.find((p) => p.type === 'pro' && p.billing_period === 'yearly');
  const proPlan = selectedBillingPeriod === 'yearly' ? (proYearlyPlan || proMonthlyPlan) : (proMonthlyPlan || proYearlyPlan);
  const proOriginalPrice = proPlan?.original_price_per_seat ?? (selectedBillingPeriod === 'yearly' ? 720000 : 60000);
  const proDiscountedPrice = proPlan?.discounted_price_per_seat ?? (selectedBillingPeriod === 'yearly' ? 300000 : 30000);
  const proBillingPeriod = selectedBillingPeriod === 'yearly' ? 'tahun' : 'bulan';

  // Project Access Modal state
  const [showProjectAccessModal, setShowProjectAccessModal] = useState(false);
  const [selectedMemberForProjects, setSelectedMemberForProjects] = useState<domain.TeamMember | null>(null);

  // Action Confirmation Modal state
  const [showActionModal, setShowActionModal] = useState(false);
  const [actionModalType, setActionModalType] = useState<WorkspaceActionType>('delete');
  const [targetMember, setTargetMember] = useState<domain.TeamMember | null>(null);

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'Admin' | 'Member' | 'Viewer'>('Member');
  const [isInviting, setIsInviting] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteSuccess, setInviteSuccess] = useState<string | null>(null);
  const [additionalSeats, setAdditionalSeats] = useState(1);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<string>('BC');
  const [isAddingSeats, setIsAddingSeats] = useState(false);

  const fetchTeams = useCallback(async (workspaceId?: string) => {
    if (!workspaceId) {
      setTeamsData(null);
      setMembers([]);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const res: any = await GetTeams(workspaceId);
      if (res && res.members) {
        setTeamsData(res);
        setMembers(res.members || []);
      } else if (Array.isArray(res)) {
        // Fallback if raw array is returned
        setTeamsData({
          workspace_id: workspaceId,
          workspace_name: currentWorkspace?.name || 'Workspace',
          type: currentWorkspace?.type || 'free',
          seats_limit: currentWorkspace?.seats || 2,
          seats_used: res.length,
          is_expired: false,
          members: res,
        } as domain.WorkspaceTeamsResponse);
        setMembers(res);
      } else {
        setTeamsData(res);
        setMembers([]);
      }
    } catch (err: any) {
      console.error('Failed to fetch teams online:', err);
      setError(
        getErrorMessage(
          err,
          'Failed to load team members from server. Please check your internet connection and try again.'
        )
      );
      setTeamsData(null);
      setMembers([]);
    } finally {
      setIsLoading(false);
    }
  }, [currentWorkspace?.name, currentWorkspace?.seats, currentWorkspace?.type]);

  useEffect(() => {
    if (currentWorkspace?.id) {
      fetchTeams(currentWorkspace.id);
    }
  }, [currentWorkspace?.id, fetchTeams]);

  const handleUpgradeWorkspace = async () => {
    if (!currentWorkspace?.id) return;
    setIsUpgrading(true);
    try {
      // 1. Create Subscription Invoice on server with selected seats (min 3), plan price, and mapped payment method
      const inv = await CreateInvoice(currentWorkspace.id, 'subscription', upgradeSeats, proDiscountedPrice, selectedPaymentMethod);
      if (!inv || !inv.id) {
        throw new Error('Failed to create subscription invoice');
      }

      // 2. Initiate Payment Transaction via Duitku
      let paymentUrl = (inv as { payment_url?: string }).payment_url;
      try {
        const tx = await CreatePaymentTransaction(inv.id, selectedPaymentMethod);
        if (tx && tx.payment_url) {
          paymentUrl = tx.payment_url;
        }
      } catch (txErr) {
        console.warn('CreatePaymentTransaction fallback warning:', txErr);
      }

      // 3. Open payment URL in browser if available
      if (paymentUrl) {
        try {
          BrowserOpenURL(paymentUrl);
        } catch {
          safeWindowOpen(paymentUrl);
        }
      }

      handleShowToast(
        t('Invoice created! Please complete payment. Workspace remains Free until payment is confirmed.'),
        'success'
      );
      setShowUpgradeModal(false);
      if (onWorkspaceUpdated) onWorkspaceUpdated();
      await fetchTeams(currentWorkspace.id);
    } catch (err: any) {
      handleShowToast(getErrorMessage(err, 'Failed to create upgrade invoice'), 'error');
    } finally {
      setIsUpgrading(false);
    }
  };

  const handleAddSeats = async () => {
    if (!currentWorkspace?.id) return;
    setIsAddingSeats(true);
    try {
      // 1. Create Add-on Invoice on server
      const inv = await CreateInvoice(currentWorkspace.id, 'addon', additionalSeats, 0, selectedPaymentMethod);
      if (!inv || !inv.id) {
        throw new Error('Failed to create add-on invoice');
      }

      // 2. Initiate Payment Transaction via Duitku
      let paymentUrl = (inv as { payment_url?: string }).payment_url;
      try {
        const tx = await CreatePaymentTransaction(inv.id, selectedPaymentMethod);
        if (tx && tx.payment_url) {
          paymentUrl = tx.payment_url;
        }
      } catch (txErr) {
        console.warn('CreatePaymentTransaction fallback warning:', txErr);
      }

      // 3. Open payment URL in browser if available
      if (paymentUrl) {
        try {
          BrowserOpenURL(paymentUrl);
        } catch {
          safeWindowOpen(paymentUrl);
        }
      }

      handleShowToast(
        t('Add-on invoice created! Please complete payment to add seats.'),
        'success'
      );
      setShowAddLimitModal(false);
      if (onWorkspaceUpdated) onWorkspaceUpdated();
      await fetchTeams(currentWorkspace.id);
    } catch (err: any) {
      handleShowToast(getErrorMessage(err, 'Failed to create add-on invoice'), 'error');
    } finally {
      setIsAddingSeats(false);
    }
  };

  const handleRenewWorkspace = async () => {
    if (!currentWorkspace?.id) return;
    setIsRenewing(true);
    try {
      // 1. Create Renewal Invoice on server with selected billing period price
      const inv = await CreateInvoice(currentWorkspace.id, 'renewal', seatsLimit, proDiscountedPrice, selectedPaymentMethod);
      if (!inv || !inv.id) {
        throw new Error('Failed to create renewal invoice');
      }

      // 2. Initiate Payment Transaction via Duitku
      let paymentUrl = (inv as { payment_url?: string }).payment_url;
      try {
        const tx = await CreatePaymentTransaction(inv.id, selectedPaymentMethod);
        if (tx && tx.payment_url) {
          paymentUrl = tx.payment_url;
        }
      } catch (txErr) {
        console.warn('CreatePaymentTransaction fallback warning:', txErr);
      }

      // 3. Open payment URL in browser if available
      if (paymentUrl) {
        try {
          BrowserOpenURL(paymentUrl);
        } catch {
          safeWindowOpen(paymentUrl);
        }
      }

      handleShowToast(
        t('Renewal invoice created! Please complete payment to extend subscription.'),
        'success'
      );
      setShowRenewModal(false);
      if (onWorkspaceUpdated) onWorkspaceUpdated();
      await fetchTeams(currentWorkspace.id);
    } catch (err: any) {
      handleShowToast(getErrorMessage(err, 'Failed to create renewal invoice'), 'error');
    } finally {
      setIsRenewing(false);
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim() || !currentWorkspace?.id) return;

    setIsInviting(true);
    setInviteError(null);
    setInviteSuccess(null);

    try {
      const newMember = await InviteMember(
        currentWorkspace.id,
        '',
        inviteEmail.trim(),
        inviteRole.toLowerCase(),
        []
      );

      if (newMember) {
        setMembers((prev) => {
          const filtered = prev.filter((m) => m.email !== newMember.email);
          return [...filtered, newMember];
        });
      }

      setInviteSuccess('Invitation sent successfully!');
      setInviteEmail('');

      // Refresh team data
      await fetchTeams(currentWorkspace.id);

      setTimeout(() => {
        setShowInviteModal(false);
        setInviteSuccess(null);
      }, 800);
    } catch (err: any) {
      console.error('Failed to invite member:', err);
      setInviteError(
        getErrorMessage(
          err,
          'Failed to send invitation. Please verify seat capacity and try again.'
        )
      );
    } finally {
      setIsInviting(false);
    }
  };

  const getAvatarBg = (role: string, _name: string) => {
    const r = (role || '').toLowerCase();
    if (r === 'owner') return 'bg-primary/20 text-primary border-primary/30';
    if (r === 'admin') return 'bg-blue-500/20 text-blue-400 border-blue-500/30';
    if (r === 'member') return 'bg-purple-500/20 text-purple-400 border-purple-500/30';
    return 'bg-amber-500/20 text-amber-400 border-amber-500/30';
  };

  const filteredMembers = members.filter(
    (m) =>
      m.name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      m.email?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      m.role?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const workspaceType = (teamsData?.type || currentWorkspace?.type || 'free').toLowerCase();
  const isFree = workspaceType === 'free';
  const isPro = workspaceType === 'pro';
  const isExpired = teamsData?.is_expired ?? false;
  const isProExpired = isPro && isExpired;
  const { readOnly: workspaceReadOnly } = useWorkspaceAccess();
  // Inviting and project-access changes are write operations: blocked once the subscription has ended.
  const membersWriteBlocked = workspaceReadOnly || isProExpired;
  const readOnlyMessage = t('workspace.readOnlyToast', 'This workspace is read-only because its subscription has ended.');
  const workspaceRole = (currentWorkspace?.role || '').toLowerCase();
  const isOwner = workspaceRole === 'owner';
  const canManageMembers = isOwner || workspaceRole === 'admin';

  const formatSubscriptionDate = (dateStr?: string) => {
    if (!dateStr) return null;
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return null;
      return d.toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
    } catch {
      return null;
    }
  };

  const getRemainingDays = (dateStr?: string) => {
    if (!dateStr) return null;
    try {
      const target = new Date(dateStr).getTime();
      if (isNaN(target)) return null;
      const now = Date.now();
      const diffMs = target - now;
      const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
      return diffDays;
    } catch {
      return null;
    }
  };

  const subscriptionEndAt = teamsData?.subscription_end_at || currentWorkspace?.subscription_end_at || undefined;
  const formattedExpiryDate = formatSubscriptionDate(subscriptionEndAt);
  const remainingDays = getRemainingDays(subscriptionEndAt);

  const seatsLimit = teamsData?.seats_limit || 0;
  const usedSeats = teamsData?.seats_used !== undefined ? teamsData.seats_used : members.length;
  const seatPercentage = seatsLimit > 0 ? Math.min(100, Math.round((usedSeats / seatsLimit) * 100)) : 0;
  const isNearLimit = false;
  const isSeatLimitReached = false;
  const activeMembersCount = members.filter(
    (m) => (m.status || '').toLowerCase() === 'active'
  ).length;

  const handleActionConfirm = async (password?: string) => {
    if (!currentWorkspace?.id) return;

    if (actionModalType === 'delete') {
      if (!password) throw new Error('Password is required');
      await DeleteWorkspace(currentWorkspace.id, password);
      if (onWorkspaceDeleted) onWorkspaceDeleted();
    } else if (actionModalType === 'leave') {
      if (!password) throw new Error('Password is required');
      await LeaveWorkspace(currentWorkspace.id, password);
      if (onWorkspaceLeft) onWorkspaceLeft();
    } else if (actionModalType === 'downgrade') {
      await DowngradeWorkspace(currentWorkspace.id);
      await fetchTeams(currentWorkspace.id);
      if (onWorkspaceUpdated) onWorkspaceUpdated();
    } else if (actionModalType === 'remove_member') {
      if (!targetMember?.user_id) throw new Error('Target user ID is missing');
      await RemoveWorkspaceUser(currentWorkspace.id, targetMember.user_id);
      setMembers((prev) =>
        prev.filter((m) => m.id !== targetMember.id && m.user_id !== targetMember.user_id)
      );
      await fetchTeams(currentWorkspace.id);
      setTargetMember(null);
    }
  };

  const [resendingUserId, setResendingUserId] = useState<string | null>(null);
  const [revokingUserId, setRevokingUserId] = useState<string | null>(null);

  const formatExpiry = (expiresAtUnix?: number, isExpired?: boolean) => {
    if (!expiresAtUnix) return null;
    const now = Math.floor(Date.now() / 1000);
    const diffSec = expiresAtUnix - now;
    if (isExpired || diffSec <= 0) {
      return { isExpired: true, text: 'Expired' };
    }
    const hours = Math.floor(diffSec / 3600);
    const mins = Math.floor((diffSec % 3600) / 60);
    if (hours > 0) {
      return { isExpired: false, text: `Expires in ${hours}h ${mins > 0 ? `${mins}m` : ''}`.trim() };
    }
    return { isExpired: false, text: `Expires in ${mins}m` };
  };

  const handleResendInvitation = async (member: domain.TeamMember) => {
    if (!currentWorkspace?.id || !member.user_id) return;
    setResendingUserId(member.user_id);
    try {
      const newExpiresAt = await ResendInvitation(currentWorkspace.id, member.user_id);
      handleShowToast(`Invitation resent to ${member.email} (valid for 48h)`, 'success');
      setMembers((prev) =>
        prev.map((m) =>
          m.user_id === member.user_id
            ? { ...m, expires_at_unix: newExpiresAt, is_expired: false }
            : m
        )
      );
    } catch (err: any) {
      handleShowToast(getErrorMessage(err) || 'Failed to resend invitation', 'error');
    } finally {
      setResendingUserId(null);
    }
  };

  const handleRevokeInvitation = async (member: domain.TeamMember) => {
    if (!currentWorkspace?.id || !member.user_id) return;
    setRevokingUserId(member.user_id);
    try {
      await RevokeInvitation(currentWorkspace.id, member.user_id);
      handleShowToast(`Invitation revoked for ${member.email}`, 'success');
      setMembers((prev) => prev.filter((m) => m.user_id !== member.user_id));
      await fetchTeams(currentWorkspace.id);
    } catch (err: any) {
      handleShowToast(getErrorMessage(err) || 'Failed to revoke invitation', 'error');
    } finally {
      setRevokingUserId(null);
    }
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-background overflow-hidden relative">
      {/* Centered Offline / Error Modal Overlay */}
      {error && (
        <div className="absolute inset-0 z-30 flex items-center justify-center p-6 bg-background/60 backdrop-blur-md animate-fade-in">
          <div className="w-full max-w-md bg-surface-container border border-error/30 rounded-2xl p-6 shadow-2xl shadow-black/60 flex flex-col items-center text-center gap-4 animate-scale-up">
            <div className="w-16 h-16 rounded-2xl bg-error-container/20 border border-error/30 flex items-center justify-center text-error shadow-inner">
              <span className="material-symbols-outlined text-[36px]">cloud_off</span>
            </div>
            <div className="space-y-1.5">
              <h3 className="font-headline-sm text-body-lg font-bold text-on-surface">
                Unable to connect to server
              </h3>
              <p className="font-body-sm text-body-sm text-on-surface-variant max-w-sm">
                {error}
              </p>
            </div>
            <p className="text-[12px] text-on-surface-variant/80 border-t border-outline-variant/60 pt-3 w-full">
              Teams & Access Management requires an active server connection.
            </p>
            <div className="flex items-center gap-3 w-full pt-1">
              <button
                onClick={() => fetchTeams(currentWorkspace?.id)}
                disabled={isLoading}
                className="flex-1 bg-primary hover:bg-primary-fixed text-on-primary font-label-xs text-label-xs px-4 py-2.5 rounded-xl font-semibold transition-all flex items-center justify-center gap-2 shadow-md active:scale-95 duration-100 disabled:opacity-50"
              >
                <span className={`material-symbols-outlined text-[18px] ${isLoading ? 'animate-spin' : ''}`}>
                  refresh
                </span>
                <span>{isLoading ? 'Connecting...' : 'Retry Online'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content (Blurred when disconnected) */}
      <div className={`flex-1 flex flex-col h-full overflow-hidden transition-all duration-300 ${
        error ? 'filter blur-[5px] pointer-events-none select-none opacity-30' : ''
      }`}>
        {/* Dashboard Header */}
        <div className="px-6 py-6 border-b border-outline-variant/60 flex flex-col md:flex-row justify-between items-start md:items-center gap-4 shrink-0 bg-surface-container-lowest">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="font-headline-sm text-base font-bold text-on-surface">
                {t('workspace.manageTeam', 'Teams & Access Management')}
              </h1>
              <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded bg-primary/10 text-primary border border-primary/20 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse"></span>
                Live Server Data
              </span>

              {/* Plan Badge */}
              {isFree && (
                <span className="text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-surface-container-highest text-on-surface-variant border border-outline-variant flex items-center gap-1">
                  <span className="material-symbols-outlined text-[13px]">person</span>
                  {t('workspace.freePlan', 'Free Plan')}
                </span>
              )}
              {isPro && !isExpired && (
                <span className="text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-primary/10 text-primary border border-primary/30 flex items-center gap-1">
                  <span className="material-symbols-outlined text-[13px]">workspace_premium</span>
                  {t('workspace.proActive', 'Pro Active')}
                </span>
              )}
              {isProExpired && (
                <span className="text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-error/10 text-error border border-error/30 flex items-center gap-1">
                  <span className="material-symbols-outlined text-[13px]">warning</span>
                  {t('workspace.proExpired', 'Pro Expired')}
                </span>
              )}

              {/* Subscription Expiry Badge */}
              {isPro && formattedExpiryDate && (
                <span className={`text-[11px] font-medium px-2 py-0.5 rounded border flex items-center gap-1 ${
                  isExpired || (remainingDays !== null && remainingDays <= 7)
                    ? 'bg-amber-500/10 text-amber-500 border-amber-500/30'
                    : 'bg-surface-container-highest text-on-surface-variant border-outline-variant'
                }`}>
                  <span className="material-symbols-outlined text-[13px]">
                    {isExpired ? 'event_busy' : 'event'}
                  </span>
                  <span>
                    {isExpired
                      ? `Expired: ${formattedExpiryDate}`
                      : `Expires: ${formattedExpiryDate}${remainingDays !== null ? ` (${remainingDays} hari lagi)` : ''}`}
                  </span>
                </span>
              )}
            </div>
            <p className="font-body-sm text-xs text-on-surface-variant mt-0.5">
              {t('workspace.teamDesc', 'Workspace team members, role assignments, and project access permissions.')}
            </p>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto flex-wrap">
            {/* Upgrade Button in Header if Free */}
            {isFree && (
              <button
                onClick={() => setShowUpgradeModal(true)}
                className="shrink-0 bg-surface-container-highest hover:bg-surface-container-high text-on-surface border border-outline-variant font-label-xs text-xs px-3 py-1.5 rounded-md transition-colors flex items-center gap-1.5 font-medium cursor-pointer shadow-2xs"
              >
                <span className="material-symbols-outlined text-[16px] text-primary">rocket_launch</span>
                {t('workspace.upgradePlan', 'Upgrade to Pro')}
              </button>
            )}

            {/* Upgrade / Renew Button in Header if Pro Expired */}
            {isProExpired && (
              <button
                onClick={() => setShowRenewModal(true)}
                className="shrink-0 bg-error hover:bg-error/90 text-on-error font-label-xs text-xs px-3 py-1.5 rounded-md transition-colors flex items-center gap-1.5 font-medium cursor-pointer shadow-2xs"
              >
                <span className="material-symbols-outlined text-[16px]">autorenew</span>
                {t('workspace.renewSubscription', 'Renew Subscription')}
              </button>
            )}

            <button
              onClick={() => fetchTeams(currentWorkspace?.id)}
              disabled={isLoading || !currentWorkspace?.id}
              className="p-1.5 border border-outline-variant hover:border-outline hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface rounded-md transition-colors flex items-center justify-center cursor-pointer disabled:opacity-50"
              title="Refresh Teams"
            >
              <span className={`material-symbols-outlined text-[16px] ${isLoading ? 'animate-spin text-primary' : ''}`}>
                refresh
              </span>
            </button>
            <button
              disabled={membersWriteBlocked}
              title={membersWriteBlocked ? readOnlyMessage : undefined}
              onClick={() => {
                if (membersWriteBlocked) {
                  handleShowToast(readOnlyMessage, 'error');
                  return;
                }
                if (isFree && isSeatLimitReached) {
                  setShowUpgradeModal(true);
                } else {
                  setShowInviteModal(true);
                }
              }}
              className="shrink-0 bg-primary hover:bg-primary/90 text-on-primary font-label-xs text-xs px-3 py-1.5 rounded-md transition-colors flex items-center gap-1.5 font-medium cursor-pointer shadow-2xs disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <span className="material-symbols-outlined text-[16px]">person_add</span>
              {t('workspace.inviteMember', 'Invite Member')}
            </button>
          </div>
        </div>

        {/* Main Content Area */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
          {/* Seat Usage Card */}
          <section className="bg-surface-container-low border border-outline-variant/70 rounded-lg p-4 relative overflow-hidden shadow-2xs">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 relative z-10">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-headline-sm text-xs font-semibold text-on-surface flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-on-surface-variant text-[16px]">group</span>
                    {t('workspace.seatsUsed', 'Seat Usage & Capacity')}
                  </h2>
                  {isNearLimit && (
                    <span className="px-1.5 py-0.5 text-[10px] font-semibold uppercase rounded bg-amber-500/10 text-amber-500 border border-amber-500/20 flex items-center gap-1">
                      <span className="material-symbols-outlined text-[10px]">warning</span>
                      {isSeatLimitReached ? 'Limit Reached' : 'Near Limit'}
                    </span>
                  )}
                </div>
                <p className="font-body-sm text-[11px] text-on-surface-variant mt-0.5 flex items-center gap-2 flex-wrap">
                  <span>
                    Active members in workspace <span className="font-medium text-on-surface">{currentWorkspace?.name || teamsData?.workspace_name || 'Workspace'}</span>
                  </span>
                  {isPro && formattedExpiryDate && (
                    <span className="inline-flex items-center gap-1 font-mono text-[11px] text-amber-500/90 font-medium">
                      • <span className="material-symbols-outlined text-[12px]">schedule</span>
                      {isExpired
                        ? `Expired: ${formattedExpiryDate}`
                        : `Masa aktif s/d ${formattedExpiryDate}${remainingDays !== null ? ` (${remainingDays} hari lagi)` : ''}`}
                    </span>
                  )}
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {/* Pro workspace: Renew button */}
                {isPro && (
                  <button
                    onClick={() => setShowRenewModal(true)}
                    className="bg-primary/10 hover:bg-primary/20 text-primary border border-primary/25 px-2.5 py-1 rounded text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                    title="Perpanjang masa aktif langganan workspace Pro"
                  >
                    <span className="material-symbols-outlined text-[14px]">autorenew</span>
                    <span>Renew</span>
                  </button>
                )}

                {/* Pro workspace: Always show Add Seats button */}
                {isPro && (
                  <button
                    onClick={() => setShowAddLimitModal(true)}
                    className="bg-amber-500/10 hover:bg-amber-500/20 text-amber-600 dark:text-amber-400 border border-amber-500/25 px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1 transition-colors cursor-pointer"
                    title="Tambah kapasitas seat workspace"
                  >
                    <span className="material-symbols-outlined text-[14px]">add_circle</span>
                    {t('workspace.addSeats', 'Tambah Seat')}
                  </button>
                )}

                {/* Free workspace: Upgrade button */}
                {isFree && (
                  <button
                    onClick={() => setShowUpgradeModal(true)}
                    className="bg-surface-container hover:bg-surface-container-high text-on-surface border border-outline-variant px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[14px] text-primary">rocket_launch</span>
                    {t('workspace.upgradePlan', 'Upgrade Plan')}
                  </button>
                )}

                <div className="text-right pl-2">
                  <span className="font-mono text-base font-semibold text-on-surface tracking-tight">
                    {usedSeats}
                    <span className="text-on-surface-variant text-xs font-normal"> / {seatsLimit}</span>
                  </span>
                  <p className="font-label-xs text-[10px] text-on-surface-variant uppercase tracking-wider font-medium">
                    Assigned ({seatPercentage}%)
                  </p>
                </div>
              </div>
            </div>

            <div className="relative w-full h-1.5 bg-surface-container-highest rounded-full overflow-hidden mt-3 z-10 border border-outline-variant/40">
              <div
                className={`absolute top-0 left-0 h-full rounded-full transition-all duration-500 ease-out ${
                  isNearLimit ? 'bg-amber-500' : 'bg-primary'
                }`}
                style={{ width: `${seatPercentage}%` }}
              />
            </div>
          </section>

          {/* Member Search and List */}
          <section className="bg-surface-container-low border border-outline-variant rounded-xl overflow-hidden shadow-sm">
            <div className="p-4 border-b border-outline-variant flex flex-col sm:flex-row items-center justify-between gap-3 bg-surface-container">
              <h3 className="font-headline-sm text-body-md font-bold text-on-surface flex items-center gap-2">
                <span>{t('workspace.membersTab', 'Active Members')}</span>
                <span className="text-label-xs font-mono bg-surface-container-highest text-primary px-2 py-0.5 rounded-full border border-outline-variant">
                  {filteredMembers.length}
                </span>
              </h3>

              <div className="relative w-full sm:w-72">
                <span className="material-symbols-outlined absolute left-3 top-2 text-on-surface-variant text-[16px]">
                  search
                </span>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search member by name or email..."
                  className="w-full pl-8 pr-3 py-1.5 bg-surface-container-lowest border border-outline-variant rounded-lg text-body-sm text-on-surface placeholder:text-on-surface-variant/50 focus:outline-none focus:border-primary text-xs"
                />
              </div>
            </div>

            {/* Table Header */}
            <div className="grid grid-cols-12 gap-4 px-6 py-3 bg-surface-container-highest/40 border-b border-outline-variant font-label-xs text-label-xs text-on-surface-variant uppercase tracking-wider font-semibold">
              <div className="col-span-4">{t('workspace.tableMember', 'MEMBER')}</div>
              <div className="col-span-2">{t('workspace.tableRole', 'ROLE')}</div>
              <div className="col-span-3">{t('workspace.projectAccess', 'PROJECT ACCESS')}</div>
              <div className="col-span-2 text-center">{t('invoices.tableStatus', 'STATUS')}</div>
              <div className="col-span-1 text-right">{t('workspace.tableActions', 'ACTION')}</div>
            </div>

            {/* Loading Skeleton */}
            {isLoading && (
              <div className="p-8 text-center text-on-surface-variant space-y-3">
                <span className="material-symbols-outlined text-[32px] text-primary animate-spin">
                  sync
                </span>
                <p className="text-sm font-medium">{t('common.loading', 'Fetching team members live from server...')}</p>
              </div>
            )}

            {/* Empty State */}
            {!isLoading && filteredMembers.length === 0 && (
              <div className="p-12 text-center text-on-surface-variant">
                <span className="material-symbols-outlined text-[48px] text-outline-variant mb-2">
                  group_off
                </span>
                <p className="text-sm font-medium text-on-surface">{t('workspace.noMembers', 'No team members found')}</p>
                <p className="text-xs text-on-surface-variant mt-1">
                  {searchQuery ? 'Try adjusting your search query' : 'No active members registered in this workspace.'}
                </p>
              </div>
            )}

            {/* Table Body */}
            {!isLoading && filteredMembers.length > 0 && (
              <div className="divide-y divide-outline-variant/40">
                {filteredMembers.map((member) => {
                  const roleLower = (member.role || 'member').toLowerCase();
                  const isMemberOwner = roleLower === 'owner';
                  const isMemberAdmin = roleLower === 'admin';
                  const avatarBg = getAvatarBg(member.role, member.name);

                  return (
                    <div
                      key={member.id}
                      className="grid grid-cols-12 gap-4 px-6 py-3.5 bg-surface-container hover:bg-surface-container-high transition-colors items-center group"
                    >
                      {/* Member Info */}
                      <div className="col-span-4 flex items-center gap-3 min-w-0">
                        <div
                          className={`w-9 h-9 rounded-full flex items-center justify-center font-bold text-xs border ${avatarBg} shrink-0`}
                        >
                          {(member.name || 'U').charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="font-body-md text-body-md font-semibold text-on-surface truncate">
                            {member.name || 'Unnamed User'}
                          </p>
                          <p className="font-code-md text-xs text-on-surface-variant truncate">{member.email}</p>
                        </div>
                      </div>

                      {/* Role */}
                      <div className="col-span-2">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-label-xs text-[11px] font-semibold border ${
                            isMemberOwner
                              ? 'bg-primary/10 text-primary border-primary/30'
                              : isMemberAdmin
                              ? 'bg-blue-500/10 text-blue-400 border-blue-500/30'
                              : 'bg-secondary-container/20 text-secondary border-secondary-container/30'
                          }`}
                        >
                          <span className="material-symbols-outlined text-[14px]">
                            {isMemberOwner ? 'verified_user' : isMemberAdmin ? 'admin_panel_settings' : 'person'}
                          </span>
                          {member.role ? member.role.charAt(0).toUpperCase() + member.role.slice(1) : 'Member'}
                        </span>
                      </div>

                      {/* Projects Access */}
                      <div className="col-span-3">
                        <button
                          type="button"
                          onClick={() => {
                            if (membersWriteBlocked) {
                              handleShowToast(readOnlyMessage, 'error');
                              return;
                            }
                            setSelectedMemberForProjects(member);
                            setShowProjectAccessModal(true);
                          }}
                          className="w-full text-left p-1 rounded-lg hover:bg-surface-container-highest/60 transition-colors flex items-center justify-between gap-1.5 group/proj cursor-pointer"
                          title={
                            isMemberOwner
                              ? 'Owner has full access to all projects'
                              : 'Click to view or manage project access'
                          }
                        >
                          <div className="min-w-0 flex-1 truncate">
                            {isMemberOwner || (member.projects && member.projects.includes('*')) ? (
                              <span className="font-code-md text-[11px] px-2 py-0.5 bg-primary/10 border border-primary/30 text-primary rounded-md font-semibold inline-flex items-center gap-1">
                                <span className="material-symbols-outlined text-[13px]">all_inclusive</span>
                                All Projects (*)
                              </span>
                            ) : member.projects && member.projects.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {member.projects.slice(0, 2).map((proj, idx) => (
                                 <span
                                    key={idx}
                                    className="font-code-md text-[11px] px-1.5 py-0.5 bg-surface-container-lowest border border-outline-variant/60 text-on-surface-variant rounded truncate max-w-[100px]"
                                  >
                                    {proj}
                                  </span>
                                ))}
                                {member.projects.length > 2 && (
                                  <span className="font-code-md text-[11px] px-1.5 py-0.5 bg-surface-container-highest text-primary rounded font-semibold">
                                    +{member.projects.length - 2}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-xs text-on-surface-variant/70 italic flex items-center gap-1">
                                <span>0 projects</span>
                              </span>
                            )}
                          </div>
                          <span className="material-symbols-outlined text-[14px] text-on-surface-variant opacity-0 group-hover/proj:opacity-100 group-hover/proj:text-primary transition-opacity shrink-0">
                            tune
                          </span>
                        </button>
                      </div>

                      {/* Status */}
                      <div className="col-span-2 flex flex-col items-center justify-center gap-0.5">
                        {(() => {
                          const statusLower = (member.status || '').toLowerCase();
                          if (statusLower === 'active') {
                            return (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-label-xs font-semibold text-primary bg-primary/10 border border-primary/20">
                                <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
                                Active
                              </span>
                            );
                          }
                          if (statusLower === 'pending') {
                            const expiry = formatExpiry(member.expires_at_unix, member.is_expired);
                            if (expiry?.isExpired) {
                              return (
                                <div className="flex flex-col items-center">
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-label-xs font-semibold text-error bg-error/10 border border-error/20">
                                    <span className="material-symbols-outlined text-[13px]">timer_off</span>
                                    Expired
                                  </span>
                                  <span className="text-[10px] text-error/80 font-medium">Over 48h</span>
                                </div>
                              );
                            }
                            return (
                              <div className="flex flex-col items-center">
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-label-xs font-semibold text-amber-400 bg-amber-500/10 border border-amber-500/20">
                                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
                                  Pending
                                </span>
                                {expiry && (
                                  <span className="text-[10px] text-on-surface-variant font-mono">
                                    {expiry.text}
                                  </span>
                                )}
                              </div>
                            );
                          }
                          return (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-label-xs font-semibold text-on-surface-variant bg-surface-container-highest border border-outline-variant">
                              {member.status || 'Unknown'}
                            </span>
                          );
                        })()}
                      </div>

                      {/* Actions */}
                      <div className="col-span-1 flex items-center justify-end gap-1">
                        {(() => {
                          const statusLower = (member.status || '').toLowerCase();
                          if (statusLower === 'pending' && canManageMembers) {
                            const isResending = resendingUserId === member.user_id;
                            const isRevoking = revokingUserId === member.user_id;
                            return (
                              <div className="flex items-center gap-0.5">
                                <button
                                  onClick={() => handleResendInvitation(member)}
                                  disabled={isResending || isRevoking || membersWriteBlocked}
                                  className="text-on-surface-variant hover:text-primary transition-colors p-1.5 rounded-lg hover:bg-primary/10 cursor-pointer disabled:opacity-50"
                                  title="Resend Invitation (refresh 48h validity)"
                                >
                                  <span className={`material-symbols-outlined text-[17px] ${isResending ? 'animate-spin' : ''}`}>
                                    {isResending ? 'sync' : 'forward_to_inbox'}
                                  </span>
                                </button>
                                <button
                                  onClick={() => handleRevokeInvitation(member)}
                                  disabled={isResending || isRevoking}
                                  className="text-on-surface-variant hover:text-error transition-colors p-1.5 rounded-lg hover:bg-error/10 cursor-pointer disabled:opacity-50"
                                  title="Revoke / Cancel Invitation"
                                >
                                  <span className="material-symbols-outlined text-[17px]">
                                    cancel
                                  </span>
                                </button>
                              </div>
                            );
                          }

                          if (canManageMembers && !isMemberOwner) {
                            return (
                              <button
                                onClick={() => {
                                  setTargetMember(member);
                                  setActionModalType('remove_member');
                                  setShowActionModal(true);
                                }}
                                className="text-on-surface-variant hover:text-error transition-colors p-1.5 rounded-lg hover:bg-error/10 cursor-pointer"
                                title="Remove Member"
                              >
                                <span className="material-symbols-outlined text-[18px]">person_remove</span>
                              </button>
                            );
                          }

                          if (isMemberOwner) {
                            return (
                              <span
                                className="text-on-surface-variant/40 p-1.5 cursor-default"
                                title="Owner cannot be removed"
                              >
                                <span className="material-symbols-outlined text-[18px]">lock</span>
                              </span>
                            );
                          }

                          return null;
                        })()}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Danger Zone */}
          <section className="bg-surface-container-low border border-error/30 rounded-xl p-6 relative overflow-hidden shadow-sm">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
              <div>
                <h3 className="font-headline-sm text-body-md font-bold text-error flex items-center gap-2">
                  <span className="material-symbols-outlined text-error">dangerous</span>
                  Danger Zone
                </h3>
                <p className="font-body-sm text-xs text-on-surface-variant mt-1">
                  {isOwner
                    ? 'Permanently delete this workspace, all its projects, and remove all member access.'
                    : 'Leave this workspace and forfeit all access to its projects and resources.'}
                </p>
              </div>

              <div>
                {isOwner ? (
                  currentWorkspace?.is_default ? (
                    <span
                      className="px-3 py-2 bg-surface-container-highest text-on-surface-variant border border-outline-variant rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
                      title={t('workspace.defaultCannotDelete', 'Default workspace cannot be deleted')}
                    >
                      <span className="material-symbols-outlined text-[16px]">lock</span>
                      {t('workspace.defaultCannotDeleteShort', 'Default Workspace (Protected)')}
                    </span>
                  ) : (
                    <button
                      onClick={() => {
                        setActionModalType('delete');
                        setShowActionModal(true);
                      }}
                      className="px-4 py-2 bg-error/15 hover:bg-error text-error hover:text-on-error border border-error/30 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-sm active:scale-95 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[16px]">delete_forever</span>
                      {t('workspace.deleteWorkspace', 'Delete Workspace')}
                    </button>
                  )
                ) : (
                  <button
                    onClick={() => {
                      setActionModalType('leave');
                      setShowActionModal(true);
                    }}
                    className="px-4 py-2 bg-amber-500/15 hover:bg-amber-500 text-amber-400 hover:text-black border border-amber-500/30 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-sm active:scale-95 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px]">exit_to_app</span>
                    {t('workspace.leaveWorkspace', 'Leave Workspace')}
                  </button>
                )}
              </div>
            </div>
          </section>
        </div>
      </div>

      {/* Invite Member Modal */}
      {showInviteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-md bg-surface-container border border-outline-variant rounded-xl shadow-2xl p-6 relative">
            <div className="flex items-center justify-between pb-4 mb-4 border-b border-outline-variant">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-primary">group_add</span>
                <h3 className="font-headline-sm text-headline-sm text-on-surface font-bold">{t('workspace.inviteNewMember', 'Invite New Member')}</h3>
              </div>
              <button
                onClick={() => setShowInviteModal(false)}
                className="text-on-surface-variant hover:text-on-surface transition-colors"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <form onSubmit={handleInvite} className="space-y-4">
              {inviteError && (
                <div className="p-3 bg-error/10 border border-error/30 rounded-lg text-error text-xs flex items-center gap-2">
                  <span className="material-symbols-outlined text-[18px]">error</span>
                  <span>{inviteError}</span>
                </div>
              )}

              {inviteSuccess && (
                <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-lg text-emerald-400 text-xs flex items-center gap-2">
                  <span className="material-symbols-outlined text-[18px]">check_circle</span>
                  <span>{inviteSuccess}</span>
                </div>
              )}

              {/* Free Plan Seat Limit Reached Notice */}
              {isSeatLimitReached && isFree && (
                <div className="p-3.5 bg-amber-500/10 border border-amber-500/30 rounded-xl text-xs space-y-2.5">
                  <div className="flex items-start gap-2 text-amber-400">
                    <span className="material-symbols-outlined text-[20px] shrink-0">warning</span>
                    <div className="space-y-1">
                      <p className="font-semibold text-on-surface">Seat Limit Reached ({usedSeats} / {seatsLimit})</p>
                      <p className="text-on-surface-variant">
                        Free workspaces cannot add individual seats. Upgrade to Pro to get 5+ seats and invite more team members.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowInviteModal(false);
                      setShowUpgradeModal(true);
                    }}
                    className="w-full bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white font-semibold py-2 px-4 rounded-lg text-xs flex items-center justify-center gap-1.5 transition-all shadow-sm active:scale-95 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px]">rocket_launch</span>
                    Upgrade to Pro Plan
                  </button>
                </div>
              )}

              {/* Pro Plan Seat Capacity Reached Notice */}
              {isSeatLimitReached && isPro && !isProExpired && (
                <div className="p-3.5 bg-amber-500/10 border border-amber-500/30 rounded-xl text-xs space-y-2.5">
                  <div className="flex items-start gap-2 text-amber-400">
                    <span className="material-symbols-outlined text-[20px] shrink-0">warning</span>
                    <div className="space-y-1">
                      <p className="font-semibold text-on-surface">Seat Capacity Reached ({usedSeats} / {seatsLimit})</p>
                      <p className="text-on-surface-variant">
                        All seats in your Pro workspace are currently assigned. Add more seats to invite new collaborators.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowInviteModal(false);
                      setShowAddLimitModal(true);
                    }}
                    className="w-full bg-amber-500 hover:bg-amber-600 text-black font-semibold py-2 px-4 rounded-lg text-xs flex items-center justify-center gap-1.5 transition-all shadow-sm active:scale-95 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px]">add_circle</span>
                    Add Seats Limit
                  </button>
                </div>
              )}

              <div>
                <label className="block font-label-xs text-label-xs text-on-surface-variant uppercase tracking-wider mb-1.5">
                  Email Address *
                </label>
                <input
                  type="email"
                  required
                  disabled={isSeatLimitReached}
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="e.g. member@example.com"
                  className="w-full px-3 py-2 bg-surface-container-lowest border border-outline-variant rounded-lg text-body-md text-on-surface placeholder:text-on-surface-variant/50 focus:outline-none focus:border-primary disabled:opacity-50 disabled:cursor-not-allowed"
                />
              </div>

              <div>
                <label className="block font-label-xs text-label-xs text-on-surface-variant uppercase tracking-wider mb-1.5">
                  Workspace Role
                </label>
                <div className="relative">
                  <select
                    disabled={isSeatLimitReached}
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as any)}
                    className="w-full px-3 pr-8 py-2 bg-surface-container-lowest border border-outline-variant rounded-lg text-body-md text-on-surface focus:outline-none focus:border-primary disabled:opacity-50 disabled:cursor-not-allowed appearance-none cursor-pointer"
                  >
                    <option value="Admin" className="bg-surface-container-lowest text-on-surface">Admin (Can manage members & projects)</option>
                    <option value="Member" className="bg-surface-container-lowest text-on-surface">Member (Can create & edit collections)</option>
                    <option value="Viewer" className="bg-surface-container-lowest text-on-surface">Viewer (Read-only access)</option>
                  </select>
                  <span className="material-symbols-outlined text-[18px] text-on-surface-variant pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2">
                    expand_more
                  </span>
                </div>
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-outline-variant mt-6">
                <button
                  type="button"
                  disabled={isInviting}
                  onClick={() => {
                    setShowInviteModal(false);
                    setInviteError(null);
                    setInviteSuccess(null);
                  }}
                  className="px-4 py-2 border border-outline-variant text-on-surface-variant hover:text-on-surface rounded-lg font-label-xs text-label-xs transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isInviting || isSeatLimitReached}
                  className="px-4 py-2 bg-primary hover:bg-primary-fixed text-on-primary rounded-lg font-label-xs text-label-xs font-semibold shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isInviting ? (
                    <>
                      <span className="material-symbols-outlined text-[16px] animate-spin">progress_activity</span>
                      <span>Sending...</span>
                    </>
                  ) : (
                    <>
                      <span>Send Invitation</span>
                      <span className="material-symbols-outlined text-[16px]">send</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Upgrade to Pro / Renew Modal */}
      {showUpgradeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-lg bg-surface-container border border-outline-variant rounded-xl shadow-2xl p-6 relative">
            <div className="flex items-center justify-between pb-4 mb-4 border-b border-outline-variant">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-amber-400">workspace_premium</span>
                <h3 className="font-headline-sm text-headline-sm text-on-surface font-bold">
                  {isProExpired ? 'Renew Pro Subscription' : 'Upgrade to Pro Plan'}
                </h3>
              </div>
              <button
                onClick={() => setShowUpgradeModal(false)}
                className="text-on-surface-variant hover:text-on-surface transition-colors"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <div className="space-y-4 text-on-surface">
              <p className="text-sm text-on-surface-variant">
                Unlock full team collaboration capabilities, unlimited projects, end-to-end encryption key management, and flexible seat allocation.
              </p>

              <div className="flex items-center gap-2 p-1 rounded-lg bg-surface-container-lowest border border-outline-variant">
                <button
                  type="button"
                  onClick={() => setSelectedBillingPeriod('monthly')}
                  className={`flex-1 py-1.5 px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    selectedBillingPeriod === 'monthly'
                      ? 'bg-primary text-on-primary shadow-sm'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  Bulanan
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedBillingPeriod('yearly')}
                  className={`flex-1 py-1.5 px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                    selectedBillingPeriod === 'yearly'
                      ? 'bg-primary text-on-primary shadow-sm'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  <span>Tahunan</span>
                  <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-emerald-500/20 text-emerald-300 font-bold">
                    Hemat 2 Bulan
                  </span>
                </button>
              </div>

              <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-4 space-y-3">
                <div className="flex justify-between items-center">
                  <div>
                    <span className="font-semibold text-sm block">Pro Base Plan</span>
                    <span className="text-[11px] text-emerald-400 font-medium">Special Launch Promo</span>
                  </div>
                  <div className="flex items-baseline gap-2">
                    {proOriginalPrice > proDiscountedPrice && (
                      <span className="text-xs line-through text-on-surface-variant font-mono">
                        Rp. {proOriginalPrice.toLocaleString('id-ID')}
                      </span>
                    )}
                    <span className="text-primary font-bold text-base font-mono">
                      Rp. {proDiscountedPrice.toLocaleString('id-ID')}
                    </span>
                    <span className="text-[11px] text-on-surface-variant">/ user / {proBillingPeriod}</span>
                  </div>
                </div>
                <ul className="text-xs text-on-surface-variant space-y-1.5">
                  <li className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-primary text-[16px]">check_circle</span>
                    Unlimited projects and environments
                  </li>
                  <li className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-primary text-[16px]">check_circle</span>
                    Add extra seats anytime with automatic prorating
                  </li>
                </ul>
              </div>

              {/* Seat Selector (Minimum 3 seats) */}
              <div>
                <label className="block font-label-xs text-label-xs text-on-surface-variant uppercase tracking-wider mb-1.5">
                  Number of Seats (Min. 3 seats)
                </label>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    disabled={upgradeSeats <= 3 || isUpgrading}
                    onClick={() => setUpgradeSeats((prev) => Math.max(3, prev - 1))}
                    className="w-10 h-10 rounded-lg border border-outline-variant bg-surface-container-lowest flex items-center justify-center text-lg font-bold hover:bg-surface-container-high disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    -
                  </button>
                  <input
                    type="number"
                    min="3"
                    value={upgradeSeats}
                    disabled={isUpgrading}
                    onChange={(e) => setUpgradeSeats(Math.max(3, parseInt(e.target.value) || 3))}
                    className="w-24 text-center px-3 py-2 bg-surface-container-lowest border border-outline-variant rounded-lg text-body-md font-bold text-on-surface focus:outline-none focus:border-primary"
                  />
                  <button
                    type="button"
                    disabled={isUpgrading}
                    onClick={() => setUpgradeSeats((prev) => prev + 1)}
                    className="w-10 h-10 rounded-lg border border-outline-variant bg-surface-container-lowest flex items-center justify-center text-lg font-bold hover:bg-surface-container-high transition-colors"
                  >
                    +
                  </button>
                  <span className="text-xs text-on-surface-variant">
                    seats
                  </span>
                </div>
              </div>

              {/* Total Cost Summary */}
              <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-3 text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-on-surface-variant">Rate per Seat:</span>
                  <span className="font-mono font-semibold">Rp. {proDiscountedPrice.toLocaleString('id-ID')} / {proBillingPeriod}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-on-surface-variant">Total Selected Seats:</span>
                  <span className="font-mono font-semibold text-primary">{upgradeSeats} seats</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-on-surface-variant">Metode Pembayaran:</span>
                  <div className="relative">
                    <select
                      value={selectedPaymentMethod}
                      disabled={isUpgrading}
                      onChange={(e) => setSelectedPaymentMethod(e.target.value)}
                      className="bg-surface-container-high border border-outline-variant text-on-surface text-xs font-semibold rounded-md pl-2 pr-6 py-1 focus:outline-none focus:border-primary cursor-pointer appearance-none"
                    >
                      {COMMON_PAYMENT_METHODS.map((method) => (
                        <option key={method.code} value={method.code} className="bg-surface-container-high text-on-surface">
                          {method.name}
                        </option>
                      ))}
                    </select>
                    <span className="material-symbols-outlined text-[16px] text-on-surface-variant pointer-events-none absolute right-1 top-1/2 -translate-y-1/2">
                      expand_more
                    </span>
                  </div>
                </div>
                <div className="flex justify-between pt-1.5 border-t border-outline-variant/50 items-baseline">
                  <span className="font-semibold text-on-surface">Total Biaya:</span>
                  <div className="flex items-baseline gap-2">
                    {proOriginalPrice > proDiscountedPrice && (
                      <span className="text-xs line-through text-on-surface-variant font-mono">
                        Rp. {(upgradeSeats * proOriginalPrice).toLocaleString('id-ID')}
                      </span>
                    )}
                    <span className="font-mono font-bold text-base text-amber-400">
                      Rp. {(upgradeSeats * proDiscountedPrice).toLocaleString('id-ID')}
                    </span>
                    <span className="text-[11px] text-on-surface-variant">/ {proBillingPeriod}</span>
                  </div>
                </div>
                {proOriginalPrice > proDiscountedPrice && (
                  <div className="text-[11px] text-emerald-400 font-medium text-right">
                    Hemat Rp. {((proOriginalPrice - proDiscountedPrice) * upgradeSeats).toLocaleString('id-ID')} / {proBillingPeriod}
                  </div>
                )}
              </div>

              {/* Payment Notice */}
              <div className="p-2.5 bg-surface-container-lowest border border-amber-500/20 rounded-lg text-xs text-amber-300/90 flex items-start gap-2">
                <span className="material-symbols-outlined text-[16px] text-amber-400 mt-0.5 shrink-0">info</span>
                <span>
                  Invoice akan diterbitkan dan Anda akan diarahkan ke halaman pembayaran Duitku. Status workspace tetap <strong>Free</strong> hingga pembayaran invoice terkonfirmasi.
                </span>
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-outline-variant mt-6">
                <button
                  type="button"
                  disabled={isUpgrading}
                  onClick={() => setShowUpgradeModal(false)}
                  className="px-4 py-2 border border-outline-variant text-on-surface-variant hover:text-on-surface rounded-lg font-label-xs text-label-xs transition-colors cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={isUpgrading}
                  onClick={handleUpgradeWorkspace}
                  className="px-4 py-2 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 disabled:opacity-50 text-white rounded-lg font-label-xs text-label-xs font-semibold shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  {isUpgrading ? (
                    <>
                      <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></span>
                      <span>Creating Invoice...</span>
                    </>
                  ) : (
                    <>
                      <span className="material-symbols-outlined text-[16px]">receipt_long</span>
                      <span>Pay & Upgrade to Pro</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add Limit (Seats) Modal - Exclusive to Pro */}
      {showAddLimitModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-md bg-surface-container border border-outline-variant rounded-xl shadow-2xl p-6 relative">
            <div className="flex items-center justify-between pb-4 mb-4 border-b border-outline-variant">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-amber-400">add_circle</span>
                <h3 className="font-headline-sm text-headline-sm text-on-surface font-bold">Add Workspace Seat Limit</h3>
              </div>
              <button
                onClick={() => setShowAddLimitModal(false)}
                className="text-on-surface-variant hover:text-on-surface transition-colors"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            {isFree ? (
              <div className="space-y-4 text-on-surface">
                <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-lg text-xs text-amber-300">
                  Add-on seat expansion is available exclusively for Pro plans. Free workspaces have a fixed 2-seat limit and must upgrade to Pro to add more members.
                </div>
                <div className="pt-3 flex items-center justify-end gap-2 border-t border-outline-variant mt-6">
                  <button
                    type="button"
                    onClick={() => setShowAddLimitModal(false)}
                    className="px-4 py-2 border border-outline-variant text-on-surface-variant hover:text-on-surface rounded-lg font-label-xs text-label-xs transition-colors"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddLimitModal(false);
                      setShowUpgradeModal(true);
                    }}
                    className="px-4 py-2 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white rounded-lg font-label-xs text-label-xs font-semibold shadow-sm transition-colors flex items-center gap-1.5"
                  >
                    <span className="material-symbols-outlined text-[16px]">rocket_launch</span>
                    <span>Upgrade to Pro</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4 text-on-surface">
                <p className="text-sm text-on-surface-variant">
                  Your workspace is at <span className="font-semibold text-amber-400">{seatPercentage}%</span> capacity ({usedSeats} / {seatsLimit} seats used). Add extra seats to invite more collaborators.
                </p>

                <div>
                  <label className="block font-label-xs text-label-xs text-on-surface-variant uppercase tracking-wider mb-1.5">
                    Number of Additional Seats
                  </label>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setAdditionalSeats((prev) => Math.max(1, prev - 1))}
                      className="w-10 h-10 rounded-lg border border-outline-variant bg-surface-container-lowest flex items-center justify-center text-lg font-bold hover:bg-surface-container-high"
                    >
                      -
                    </button>
                    <input
                      type="number"
                      min="1"
                      value={additionalSeats}
                      onChange={(e) => setAdditionalSeats(Math.max(1, parseInt(e.target.value) || 1))}
                      className="w-24 text-center px-3 py-2 bg-surface-container-lowest border border-outline-variant rounded-lg text-body-md font-bold text-on-surface focus:outline-none focus:border-primary"
                    />
                    <button
                      type="button"
                      onClick={() => setAdditionalSeats((prev) => prev + 1)}
                      className="w-10 h-10 rounded-lg border border-outline-variant bg-surface-container-lowest flex items-center justify-center text-lg font-bold hover:bg-surface-container-high"
                    >
                      +
                    </button>
                  </div>
                </div>

                <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-3 text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="text-on-surface-variant">Current Limit:</span>
                    <span className="font-mono font-semibold">{seatsLimit} seats</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-on-surface-variant">New Total Limit:</span>
                    <span className="font-mono font-semibold text-primary">{seatsLimit + additionalSeats} seats</span>
                  </div>
                  <div className="flex justify-between pt-1 border-t border-outline-variant/50">
                    <span className="text-on-surface-variant">Estimated Add-on Price:</span>
                    <span className="font-mono font-bold text-amber-400">
                      Rp. {(additionalSeats * proDiscountedPrice).toLocaleString('id-ID')} (prorated)
                    </span>
                  </div>
                  <div className="flex justify-between items-center pt-1 border-t border-outline-variant/50">
                    <span className="text-on-surface-variant">Metode Pembayaran:</span>
                    <div className="relative">
                      <select
                        value={selectedPaymentMethod}
                        disabled={isAddingSeats}
                        onChange={(e) => setSelectedPaymentMethod(e.target.value)}
                        className="bg-surface-container-high border border-outline-variant text-on-surface text-xs font-semibold rounded-md pl-2 pr-6 py-1 focus:outline-none focus:border-primary cursor-pointer appearance-none"
                      >
                        {COMMON_PAYMENT_METHODS.map((method) => (
                          <option key={method.code} value={method.code} className="bg-surface-container-high text-on-surface">
                            {method.name}
                          </option>
                        ))}
                      </select>
                      <span className="material-symbols-outlined text-[16px] text-on-surface-variant pointer-events-none absolute right-1 top-1/2 -translate-y-1/2">
                        expand_more
                      </span>
                    </div>
                  </div>
                </div>

                <div className="pt-3 flex items-center justify-end gap-2 border-t border-outline-variant mt-6">
                  <button
                    type="button"
                    disabled={isAddingSeats}
                    onClick={() => setShowAddLimitModal(false)}
                    className="px-4 py-2 border border-outline-variant text-on-surface-variant hover:text-on-surface rounded-lg font-label-xs text-label-xs transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={isAddingSeats}
                    onClick={handleAddSeats}
                    className="px-4 py-2 bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-black font-semibold rounded-lg font-label-xs text-label-xs shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer"
                  >
                    {isAddingSeats ? (
                      <>
                        <span className="w-4 h-4 border-2 border-black/30 border-t-black rounded-full animate-spin"></span>
                        <span>Creating Invoice...</span>
                      </>
                    ) : (
                      <>
                        <span className="material-symbols-outlined text-[16px]">receipt_long</span>
                        <span>Pay & Add Seats</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Renew Subscription Modal - Exclusive to Pro */}
      {showRenewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-md bg-surface-container border border-outline-variant rounded-xl shadow-2xl p-6 relative">
            <div className="flex items-center justify-between pb-4 mb-4 border-b border-outline-variant">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-primary">autorenew</span>
                <h3 className="font-headline-sm text-headline-sm text-on-surface font-bold">Renew Pro Subscription</h3>
              </div>
              <button
                onClick={() => setShowRenewModal(false)}
                className="text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <div className="space-y-4 text-on-surface">
              <p className="text-sm text-on-surface-variant">
                Perpanjang masa aktif langganan workspace <span className="font-semibold text-on-surface">{currentWorkspace?.name || 'Workspace'}</span> untuk {selectedBillingPeriod === 'yearly' ? '1 tahun' : '1 bulan'} ke depan.
              </p>

              <div className="flex items-center gap-2 p-1 rounded-lg bg-surface-container-lowest border border-outline-variant">
                <button
                  type="button"
                  disabled={isRenewing}
                  onClick={() => setSelectedBillingPeriod('monthly')}
                  className={`flex-1 py-1.5 px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    selectedBillingPeriod === 'monthly'
                      ? 'bg-primary text-on-primary shadow-sm'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  Bulanan
                </button>
                <button
                  type="button"
                  disabled={isRenewing}
                  onClick={() => setSelectedBillingPeriod('yearly')}
                  className={`flex-1 py-1.5 px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                    selectedBillingPeriod === 'yearly'
                      ? 'bg-primary text-on-primary shadow-sm'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  <span>Tahunan</span>
                  <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-emerald-500/20 text-emerald-300 font-bold">
                    Hemat 2 Bulan
                  </span>
                </button>
              </div>

              <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-3 text-xs space-y-2">
                <div className="flex justify-between">
                  <span className="text-on-surface-variant">Masa Aktif Saat Ini:</span>
                  <span className="font-medium text-on-surface">
                    {formattedExpiryDate ? (isExpired ? `Expired (${formattedExpiryDate})` : `Hingga ${formattedExpiryDate}`) : '-'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-on-surface-variant">Durasi Perpanjangan:</span>
                  <span className="font-semibold text-primary">
                    {selectedBillingPeriod === 'yearly' ? '+1 Tahun' : '+1 Bulan'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-on-surface-variant">Kapasitas Kursi:</span>
                  <span className="font-mono font-semibold text-on-surface">{seatsLimit} seats</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-on-surface-variant">Tarif per Kursi:</span>
                  <span className="font-mono font-semibold text-on-surface">
                    Rp. {proDiscountedPrice.toLocaleString('id-ID')} / {proBillingPeriod}
                  </span>
                </div>
                <div className="flex justify-between items-center pt-2 border-t border-outline-variant/50">
                  <span className="text-on-surface-variant">Metode Pembayaran:</span>
                  <div className="relative">
                    <select
                      value={selectedPaymentMethod}
                      disabled={isRenewing}
                      onChange={(e) => setSelectedPaymentMethod(e.target.value)}
                      className="bg-surface-container-high border border-outline-variant text-on-surface text-xs font-semibold rounded-md pl-2 pr-6 py-1 focus:outline-none focus:border-primary cursor-pointer appearance-none"
                    >
                      {COMMON_PAYMENT_METHODS.map((method) => (
                        <option key={method.code} value={method.code} className="bg-surface-container-high text-on-surface">
                          {method.name}
                        </option>
                      ))}
                    </select>
                    <span className="material-symbols-outlined text-[16px] text-on-surface-variant pointer-events-none absolute right-1 top-1/2 -translate-y-1/2">
                      expand_more
                    </span>
                  </div>
                </div>
                <div className="flex justify-between pt-2 border-t border-outline-variant/50 items-baseline">
                  <span className="font-semibold text-on-surface">Total Biaya:</span>
                  <span className="font-mono font-bold text-base text-primary">
                    Rp. {(seatsLimit * proDiscountedPrice).toLocaleString('id-ID')}
                  </span>
                </div>
              </div>

              {/* Payment Notice */}
              <div className="p-2.5 bg-surface-container-lowest border border-primary/20 rounded-lg text-xs text-primary/90 flex items-start gap-2">
                <span className="material-symbols-outlined text-[16px] text-primary mt-0.5 shrink-0">info</span>
                <span>
                  Invoice perpanjangan akan diterbitkan dan Anda akan diarahkan ke halaman pembayaran Duitku. Langganan diperpanjang otomatis setelah pembayaran berhasil.
                </span>
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-outline-variant mt-6">
                <button
                  type="button"
                  disabled={isRenewing}
                  onClick={() => setShowRenewModal(false)}
                  className="px-4 py-2 border border-outline-variant text-on-surface-variant hover:text-on-surface rounded-lg font-label-xs text-label-xs transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isRenewing}
                  onClick={handleRenewWorkspace}
                  className="px-4 py-2 bg-primary hover:bg-primary/90 disabled:opacity-50 text-on-primary font-semibold rounded-lg font-label-xs text-label-xs shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  {isRenewing ? (
                    <>
                      <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></span>
                      <span>Creating Invoice...</span>
                    </>
                  ) : (
                    <>
                      <span className="material-symbols-outlined text-[16px]">receipt_long</span>
                      <span>Pay & Renew Subscription</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Project Access Control Modal */}
      <ProjectAccessModal
        isOpen={showProjectAccessModal}
        onClose={() => {
          setShowProjectAccessModal(false);
          setSelectedMemberForProjects(null);
        }}
        workspaceId={currentWorkspace?.id || ''}
        targetMember={selectedMemberForProjects}
        currentUserRole={workspaceRole}
        onSuccess={() => {
          if (currentWorkspace?.id) {
            fetchTeams(currentWorkspace.id);
          }
        }}
        onShowToast={onShowToast}
      />

      {/* Action Confirmation Modal (Delete, Leave, Downgrade, Remove Member) */}
      <WorkspaceConfirmModal
        isOpen={showActionModal}
        type={actionModalType}
        workspaceName={currentWorkspace?.name || teamsData?.workspace_name || 'Workspace'}
        targetMemberName={targetMember?.name}
        targetMemberEmail={targetMember?.email}
        activeMemberCount={activeMembersCount}
        onClose={() => {
          setShowActionModal(false);
          setTargetMember(null);
        }}
        onConfirm={handleActionConfirm}
      />
    </div>
  );
};

export default WorkspaceView;
