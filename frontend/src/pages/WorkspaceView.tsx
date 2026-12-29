import { compact } from '../lib/compact';
import React, { useState, useEffect, useCallback } from 'react';
import { GetTeams, GetPlans, InviteMember, DowngradeWorkspace, CreateInvoice, CreatePaymentTransaction, RemoveWorkspaceUser, DeleteWorkspace, LeaveWorkspace, ResendInvitation, RevokeInvitation, UpdateWorkspaceName } from '../../bindings/github.com/kodahq-cloud/api/app';
import { BrowserOpenURL } from '../lib/wails';
import * as domain from '../../bindings/github.com/kodahq-cloud/api/internal/domain/models';
import { LocalWorkspace } from '../types/workspace';
import { getErrorMessage } from '../utils/error';
import { WorkspaceConfirmModal, WorkspaceActionType } from '../components/WorkspaceConfirmModal';
import { ProjectAccessModal } from '../components/ProjectAccessModal';
import { useToast } from '../components/Toast';
import { useI18n } from '../utils/i18n';
import { useWorkspaceAccess, isUserProActive, isUserExpired } from '../contexts/WorkspaceAccess';
import { useUserStore } from '../stores/userStore';
import { COMMON_PAYMENT_METHODS, formatPaymentMethod } from '../utils/payment';
import { safeWindowOpen } from '../utils/safeOpenUrl';

interface WorkspaceViewProps {
  currentWorkspace?: LocalWorkspace | null;
  workspaceCount?: number;
  onWorkspaceDeleted?: () => void;
  onWorkspaceLeft?: () => void;
  onWorkspaceUpdated?: () => void;
  onShowToast?: (message: string, type: 'success' | 'error') => void;
}

export const WorkspaceView: React.FC<WorkspaceViewProps> = ({
  currentWorkspace,
  workspaceCount,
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
  const [isUpgrading, setIsUpgrading] = useState<boolean>(false);
  const [isRenewing, setIsRenewing] = useState<boolean>(false);
  const [plans, setPlans] = useState<domain.Plan[]>([]);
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

  const proMasterPlan = plans.find((p) => p.type === 'pro');
  const proMonthlyPlan = proMasterPlan?.pricings?.find((pr) => pr.billing_period !== 'yearly');
  const proYearlyPlan = proMasterPlan?.pricings?.find((pr) => pr.billing_period === 'yearly');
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
  const [isRenamingWs, setIsRenamingWs] = useState(false);
  const [renameWsDraft, setRenameWsDraft] = useState(currentWorkspace?.name || '');

  useEffect(() => {
    setRenameWsDraft(currentWorkspace?.name || teamsData?.workspace_name || '');
  }, [currentWorkspace?.name, teamsData?.workspace_name]);

  const handleConfirmRenameWs = async () => {
    const trimmed = renameWsDraft.trim();
    if (!trimmed || !currentWorkspace?.id) {
      setIsRenamingWs(false);
      return;
    }
    try {
      await UpdateWorkspaceName(currentWorkspace.id, trimmed);
      setIsRenamingWs(false);
      onWorkspaceUpdated?.();
      handleShowToast('Workspace renamed successfully', 'success');
    } catch (err: any) {
      handleShowToast(getErrorMessage(err, 'Failed to rename workspace'), 'error');
    }
  };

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
      // 1. Create Subscription Invoice on server with flat plan price and mapped payment method
      const inv = await CreateInvoice(currentWorkspace.id, 'subscription', 1, proDiscountedPrice, selectedPaymentMethod);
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
      const inv = await CreateInvoice(currentWorkspace.id, 'renewal', isEnterprise ? seatsLimit : 1, proDiscountedPrice, selectedPaymentMethod);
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
          'Failed to send invitation. Please try again.'
        )
      );
    } finally {
      setIsInviting(false);
    }
  };

  const getAvatarBg = (role: string, _name: string) => {
    const r = (role || '').toLowerCase();
    if (r === 'owner') return 'bg-primary/20 text-primary border-primary/30';
    if (r === 'admin') return 'bg-primary-hover/20 text-primary border-primary/30';
    if (r === 'member') return 'bg-proto-grpc/20 text-proto-grpc border-proto-grpc/30';
    return 'bg-warning/20 text-warning border-warning/30';
  };

  const filteredMembers = members.filter(
    (m) =>
      m.name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      m.email?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      m.role?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const currentUser = useUserStore((state) => state.user);
  const userPlanType = currentUser
    ? (isUserProActive(currentUser) || isUserExpired(currentUser) ? 'pro' : 'free')
    : '';
  const workspaceType = (teamsData?.type || userPlanType || currentWorkspace?.type || 'free').toLowerCase();
  const isFree = workspaceType === 'free';
  const isPro = workspaceType === 'pro';
  const isEnterprise = workspaceType === 'enterprise';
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
      await DeleteWorkspace(currentWorkspace.id, password || '');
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
            <div className="size-16 rounded-2xl bg-error-container/20 border border-error/30 flex items-center justify-center text-error shadow-inner">
              <span className="material-symbols-outlined text-4xl">cloud_off</span>
            </div>
            <div className="space-y-1.5">
              <h3 className="font-headline-sm text-body-lg font-bold text-on-surface">
                {/unauthorized|forbidden|permission|expired|session/i.test(error)
                  ? 'Access or session error'
                  : 'Unable to connect to server'}
              </h3>
              <p className="font-body-sm text-body-sm text-on-surface-variant max-w-sm">
                {error}
              </p>
            </div>
            <p className="text-xs text-on-surface-variant/80 border-t border-outline-variant/60 pt-3 w-full">
              {/unauthorized|forbidden|permission|expired|session/i.test(error)
                ? 'Please retry or sign in again if your session or workspace permissions changed.'
                : 'Teams & Access Management requires an active server connection.'}
            </p>
            <div className="flex items-center gap-3 w-full pt-1">
              <button
                onClick={() => fetchTeams(currentWorkspace?.id)}
                disabled={isLoading}
                className="flex-1 bg-primary hover:bg-primary-fixed text-on-primary font-label-xs text-label-xs px-4 py-2.5 rounded-xl font-semibold transition-all flex items-center justify-center gap-2 shadow-md active:scale-95 duration-100 disabled:opacity-50"
              >
                <span className={`material-symbols-outlined text-lg ${isLoading ? 'animate-spin' : ''}`}>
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
              <span className="text-2xs uppercase font-bold tracking-wider px-2 py-0.5 rounded bg-primary/10 text-primary border border-primary/20 flex items-center gap-1">
                <span className="size-1.5 rounded-full bg-primary animate-pulse"></span>
                Live Server Data
              </span>

              {/* Plan Badge */}
              {isFree && (
                <span className="text-label font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-surface-container-highest text-on-surface-variant border border-outline-variant flex items-center gap-1">
                  <span className="material-symbols-outlined text-ui">person</span>
                  {t('workspace.freePlan', 'Free Plan')}
                </span>
              )}
              {isPro && !isExpired && (
                <span className="text-label font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-primary/10 text-primary border border-primary/30 flex items-center gap-1">
                  <span className="material-symbols-outlined text-ui">workspace_premium</span>
                  {t('workspace.proActive', 'Pro Active')}
                </span>
              )}
              {isProExpired && (
                <span className="text-label font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-error/10 text-error border border-error/30 flex items-center gap-1">
                  <span className="material-symbols-outlined text-ui">warning</span>
                  {t('workspace.proExpired', 'Pro Expired')}
                </span>
              )}

              {/* Subscription Expiry Badge */}
              {isPro && formattedExpiryDate && (
                <span className={`text-label font-medium px-2 py-0.5 rounded border flex items-center gap-1 ${
                  isExpired || (remainingDays !== null && remainingDays <= 7)
                    ? 'bg-warning/10 text-warning border-warning/30'
                    : 'bg-surface-container-highest text-on-surface-variant border-outline-variant'
                }`}>
                  <span className="material-symbols-outlined text-ui">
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
                <span className="material-symbols-outlined text-base text-primary">rocket_launch</span>
                {t('workspace.upgradePlan', 'Upgrade to Pro')}
              </button>
            )}

            {/* Upgrade / Renew Button in Header if Pro Expired */}
            {isProExpired && (
              <button
                onClick={() => setShowRenewModal(true)}
                className="shrink-0 bg-error hover:bg-error/90 text-on-error font-label-xs text-xs px-3 py-1.5 rounded-md transition-colors flex items-center gap-1.5 font-medium cursor-pointer shadow-2xs"
              >
                <span className="material-symbols-outlined text-base">autorenew</span>
                {t('workspace.renewSubscription', 'Renew Subscription')}
              </button>
            )}

            <button
              onClick={() => fetchTeams(currentWorkspace?.id)}
              disabled={isLoading || !currentWorkspace?.id}
              className="p-1.5 border border-outline-variant hover:border-outline hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface rounded-md transition-colors flex items-center justify-center cursor-pointer disabled:opacity-50"
              title="Refresh Teams"
            >
              <span className={`material-symbols-outlined text-base ${isLoading ? 'animate-spin text-primary' : ''}`}>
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
              <span className="material-symbols-outlined text-base">person_add</span>
              {t('workspace.inviteMember', 'Invite Member')}
            </button>
          </div>
        </div>

        {/* Main Content Area */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
          {/* Team & Subscription Summary Card */}
          <section className="bg-surface-container-low border border-outline-variant/70 rounded-lg p-4 relative overflow-hidden shadow-2xs">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 relative z-10">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-headline-sm text-xs font-semibold text-on-surface flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-on-surface-variant text-base">group</span>
                    {isEnterprise ? t('workspace.seatsUsed', 'Seat Usage & Capacity') : t('workspace.membersSummary', 'Team Members')}
                  </h2>
                  {isEnterprise && isNearLimit && (
                    <span className="px-1.5 py-0.5 text-2xs font-semibold uppercase rounded bg-warning/10 text-warning border border-warning/20 flex items-center gap-1">
                      <span className="material-symbols-outlined text-2xs">warning</span>
                      {isSeatLimitReached ? 'Limit Reached' : 'Near Limit'}
                    </span>
                  )}
                </div>
                <p className="font-body-sm text-label text-on-surface-variant mt-0.5 flex items-center gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1.5 flex-wrap">
                    <span>Active members in workspace</span>
                    {isRenamingWs ? (
                      <span className="inline-flex items-center gap-1">
                        <input
                          autoFocus
                          value={renameWsDraft}
                          onChange={(e) => setRenameWsDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void handleConfirmRenameWs();
                            if (e.key === 'Escape') setIsRenamingWs(false);
                          }}
                          className="h-6 px-2 rounded bg-surface border border-primary text-xs text-on-surface outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => void handleConfirmRenameWs()}
                          className="p-0.5 text-primary hover:bg-surface-container-high rounded cursor-pointer"
                          title="Save"
                        >
                          <span className="material-symbols-outlined text-sm">check</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsRenamingWs(false)}
                          className="p-0.5 text-on-surface-variant hover:bg-surface-container-high rounded cursor-pointer"
                          title="Cancel"
                        >
                          <span className="material-symbols-outlined text-sm">close</span>
                        </button>
                      </span>
                    ) : (
                      <>
                        <span className="font-medium text-on-surface">{currentWorkspace?.name || teamsData?.workspace_name || 'Workspace'}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setRenameWsDraft(currentWorkspace?.name || teamsData?.workspace_name || '');
                            setIsRenamingWs(true);
                          }}
                          className="inline-flex items-center justify-center p-0.5 rounded text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high cursor-pointer"
                          title="Rename Workspace"
                        >
                          <span className="material-symbols-outlined text-xs">edit</span>
                        </button>
                      </>
                    )}
                  </span>
                  {(isPro || isEnterprise) && formattedExpiryDate && (
                    <span className="inline-flex items-center gap-1 font-mono text-label text-warning/90 font-medium">
                      • <span className="material-symbols-outlined text-xs">schedule</span>
                      {isExpired
                        ? `Expired: ${formattedExpiryDate}`
                        : `Masa aktif s/d ${formattedExpiryDate}${remainingDays !== null ? ` (${remainingDays} hari lagi)` : ''}`}
                    </span>
                  )}
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {/* Manual Sync button */}
                {currentWorkspace?.id && (
                  <button
                    type="button"
                    onClick={() => fetchTeams(currentWorkspace.id)}
                    disabled={isLoading}
                    className="bg-surface-container-highest hover:bg-surface-container-high text-on-surface border border-outline-variant px-2.5 py-1 rounded text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
                    title="Sync teams & workspace data from server"
                  >
                    <span className={`material-symbols-outlined text-sm ${isLoading ? 'animate-spin' : ''}`}>cloud_sync</span>
                    <span>{isLoading ? 'Syncing...' : 'Sync'}</span>
                  </button>
                )}

                {/* Pro/Enterprise workspace: Renew button */}
                {(isPro || isEnterprise) && (
                  <button
                    onClick={() => setShowRenewModal(true)}
                    className="bg-primary/10 hover:bg-primary/20 text-primary border border-primary/25 px-2.5 py-1 rounded text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                    title="Perpanjang masa aktif langganan"
                  >
                    <span className="material-symbols-outlined text-sm">autorenew</span>
                    <span>Renew</span>
                  </button>
                )}

                {/* Enterprise workspace: Add Seats button */}
                {isEnterprise && (
                  <button
                    onClick={() => setShowAddLimitModal(true)}
                    className="bg-warning/10 hover:bg-warning/20 text-warning dark:text-warning border border-warning/25 px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1 transition-colors cursor-pointer"
                    title="Tambah kapasitas seat workspace"
                  >
                    <span className="material-symbols-outlined text-sm">add_circle</span>
                    {t('workspace.addSeats', 'Tambah Seat')}
                  </button>
                )}

                {/* Free workspace: Upgrade button */}
                {isFree && (
                  <button
                    onClick={() => setShowUpgradeModal(true)}
                    className="bg-surface-container hover:bg-surface-container-high text-on-surface border border-outline-variant px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-sm text-primary">rocket_launch</span>
                    {t('workspace.upgradePlan', 'Upgrade Plan')}
                  </button>
                )}

                <div className="text-right pl-2">
                  {isEnterprise ? (
                    <>
                      <span className="font-mono text-base font-semibold text-on-surface tracking-tight">
                        {usedSeats}
                        <span className="text-on-surface-variant text-xs font-normal"> / {seatsLimit}</span>
                      </span>
                      <p className="font-label-xs text-2xs text-on-surface-variant uppercase tracking-wider font-medium">
                        Assigned ({seatPercentage}%)
                      </p>
                    </>
                  ) : (
                    <>
                      <span className="font-mono text-base font-semibold text-on-surface tracking-tight">
                        {usedSeats}
                      </span>
                      <p className="font-label-xs text-2xs text-on-surface-variant uppercase tracking-wider font-medium">
                        {t('workspace.activeMembersLabel', 'Active Members')}
                      </p>
                    </>
                  )}
                </div>
              </div>
            </div>

            {isEnterprise && (
              <div className="relative w-full h-1.5 bg-surface-container-highest rounded-full overflow-hidden mt-3 z-10 border border-outline-variant/40">
                <div
                  className={`absolute top-0 left-0 h-full rounded-full transition-all duration-500 ease-out ${
                    isNearLimit ? 'bg-warning' : 'bg-primary'
                  }`}
                  style={{ width: `${seatPercentage}%` }}
                />
              </div>
            )}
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
                <span className="material-symbols-outlined absolute left-3 top-2 text-on-surface-variant text-base">
                  search
                </span>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search member by name or email..."
                  className="w-full pl-8 pr-3 py-1.5 bg-surface-container-lowest border border-outline-variant rounded-lg text-body-sm text-on-surface placeholder:text-on-surface-variant/50 focus:outline-hidden focus:border-primary text-xs"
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
                <span className="material-symbols-outlined text-icon-2xl text-primary animate-spin">
                  sync
                </span>
                <p className="text-sm font-medium">{t('common.loading', 'Fetching team members live from server...')}</p>
              </div>
            )}

            {/* Empty State */}
            {!isLoading && filteredMembers.length === 0 && (
              <div className="p-12 text-center text-on-surface-variant">
                <span className="material-symbols-outlined text-5xl text-outline-variant mb-2">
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
                          className={`size-9 rounded-full flex items-center justify-center font-bold text-xs border ${avatarBg} shrink-0`}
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
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-label-xs text-label font-semibold border ${
                            isMemberOwner
                              ? 'bg-primary/10 text-primary border-primary/30'
                              : isMemberAdmin
                              ? 'bg-primary-hover/10 text-primary border-primary/30'
                              : 'bg-secondary-container/20 text-secondary border-secondary-container/30'
                          }`}
                        >
                          <span className="material-symbols-outlined text-sm">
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
                              <span className="font-code-md text-label px-2 py-0.5 bg-primary/10 border border-primary/30 text-primary rounded-md font-semibold inline-flex items-center gap-1">
                                <span className="material-symbols-outlined text-ui">all_inclusive</span>
                                All Projects (*)
                              </span>
                            ) : member.projects && member.projects.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {member.projects.slice(0, 2).map((proj, idx) => (
                                 <span
                                    key={idx}
                                    className="font-code-md text-label px-1.5 py-0.5 bg-surface-container-lowest border border-outline-variant/60 text-on-surface-variant rounded truncate max-w-[100px]"
                                  >
                                    {proj}
                                  </span>
                                ))}
                                {member.projects.length > 2 && (
                                  <span className="font-code-md text-label px-1.5 py-0.5 bg-surface-container-highest text-primary rounded font-semibold">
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
                          <span className="material-symbols-outlined text-sm text-on-surface-variant opacity-0 group-hover/proj:opacity-100 group-hover/proj:text-primary transition-opacity shrink-0">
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
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-label font-label-xs font-semibold text-primary bg-primary/10 border border-primary/20">
                                <span className="size-1.5 rounded-full bg-primary animate-pulse" />
                                Active
                              </span>
                            );
                          }
                          if (statusLower === 'pending') {
                            const expiry = formatExpiry(member.expires_at_unix, member.is_expired);
                            if (expiry?.isExpired) {
                              return (
                                <div className="flex flex-col items-center">
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-label font-label-xs font-semibold text-error bg-error/10 border border-error/20">
                                    <span className="material-symbols-outlined text-ui">timer_off</span>
                                    Expired
                                  </span>
                                  <span className="text-2xs text-error/80 font-medium">Over 48h</span>
                                </div>
                              );
                            }
                            return (
                              <div className="flex flex-col items-center">
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-label font-label-xs font-semibold text-warning bg-warning/10 border border-warning/20">
                                  <span className="size-1.5 rounded-full bg-warning animate-pulse" />
                                  Pending
                                </span>
                                {expiry && (
                                  <span className="text-2xs text-on-surface-variant font-mono">
                                    {expiry.text}
                                  </span>
                                )}
                              </div>
                            );
                          }
                          return (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-label font-label-xs font-semibold text-on-surface-variant bg-surface-container-highest border border-outline-variant">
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
                                  <span className={`material-symbols-outlined text-icon-md ${isResending ? 'animate-spin' : ''}`}>
                                    {isResending ? 'sync' : 'forward_to_inbox'}
                                  </span>
                                </button>
                                <button
                                  onClick={() => handleRevokeInvitation(member)}
                                  disabled={isResending || isRevoking}
                                  className="text-on-surface-variant hover:text-error transition-colors p-1.5 rounded-lg hover:bg-error/10 cursor-pointer disabled:opacity-50"
                                  title="Revoke / Cancel Invitation"
                                >
                                  <span className="material-symbols-outlined text-icon-md">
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
                                <span className="material-symbols-outlined text-lg">person_remove</span>
                              </button>
                            );
                          }

                          if (isMemberOwner) {
                            return (
                              <span
                                className="text-on-surface-variant/40 p-1.5 cursor-default"
                                title="Owner cannot be removed"
                              >
                                <span className="material-symbols-outlined text-lg">lock</span>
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
                  (workspaceCount ?? 2) <= 1 ? (
                    <span
                      className="px-3 py-2 bg-surface-container-highest text-on-surface-variant border border-outline-variant rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
                      title={t('workspace.lastCannotDelete', 'The last remaining workspace cannot be deleted')}
                    >
                      <span className="material-symbols-outlined text-base">lock</span>
                      {t('workspace.lastCannotDeleteShort', 'Last Workspace (Protected)')}
                    </span>
                  ) : (
                    <button
                      onClick={() => {
                        setActionModalType('delete');
                        setShowActionModal(true);
                      }}
                      className="px-4 py-2 bg-error/15 hover:bg-error text-error hover:text-on-error border border-error/30 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-sm active:scale-95 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-base">delete_forever</span>
                      {t('workspace.deleteWorkspace', 'Delete Workspace')}
                    </button>
                  )
                ) : (
                  <button
                    onClick={() => {
                      setActionModalType('leave');
                      setShowActionModal(true);
                    }}
                    className="px-4 py-2 bg-warning/15 hover:bg-warning text-warning hover:text-black border border-warning/30 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-sm active:scale-95 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-base">exit_to_app</span>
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
                <span className="material-symbols-outlined text-xl">close</span>
              </button>
            </div>

            <form onSubmit={handleInvite} className="space-y-4">
              {inviteError && (
                <div className="p-3 bg-error/10 border border-error/30 rounded-lg text-error text-xs flex items-center gap-2">
                  <span className="material-symbols-outlined text-lg">error</span>
                  <span>{inviteError}</span>
                </div>
              )}

              {inviteSuccess && (
                <div className="p-3 bg-success/10 border border-success/30 rounded-lg text-success text-xs flex items-center gap-2">
                  <span className="material-symbols-outlined text-lg">check_circle</span>
                  <span>{inviteSuccess}</span>
                </div>
              )}

              {/* Free Plan Seat Limit Reached Notice */}
              {isSeatLimitReached && isFree && (
                <div className="p-3.5 bg-warning/10 border border-warning/30 rounded-xl text-xs space-y-2.5">
                  <div className="flex items-start gap-2 text-warning">
                    <span className="material-symbols-outlined text-xl shrink-0">warning</span>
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
                    className="w-full bg-gradient-to-r from-warning to-warning hover:from-warning/90 hover:to-warning/90 text-white font-semibold py-2 px-4 rounded-lg text-xs flex items-center justify-center gap-1.5 transition-all shadow-sm active:scale-95 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-base">rocket_launch</span>
                    Upgrade to Pro Plan
                  </button>
                </div>
              )}

              {/* Pro Plan Seat Capacity Reached Notice */}
              {isSeatLimitReached && isPro && !isProExpired && (
                <div className="p-3.5 bg-warning/10 border border-warning/30 rounded-xl text-xs space-y-2.5">
                  <div className="flex items-start gap-2 text-warning">
                    <span className="material-symbols-outlined text-xl shrink-0">warning</span>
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
                    className="w-full bg-warning hover:bg-warning text-black font-semibold py-2 px-4 rounded-lg text-xs flex items-center justify-center gap-1.5 transition-all shadow-sm active:scale-95 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-base">add_circle</span>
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
                  className="w-full px-3 py-2 bg-surface-container-lowest border border-outline-variant rounded-lg text-body-md text-on-surface placeholder:text-on-surface-variant/50 focus:outline-hidden focus:border-primary disabled:opacity-50 disabled:cursor-not-allowed"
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
                    className="w-full px-3 pr-8 py-2 bg-surface-container-lowest border border-outline-variant rounded-lg text-body-md text-on-surface focus:outline-hidden focus:border-primary disabled:opacity-50 disabled:cursor-not-allowed appearance-none cursor-pointer"
                  >
                    <option value="Admin" className="bg-surface-container-lowest text-on-surface">Admin (Can manage members & projects)</option>
                    <option value="Member" className="bg-surface-container-lowest text-on-surface">Member (Can create & edit collections)</option>
                    <option value="Viewer" className="bg-surface-container-lowest text-on-surface">Viewer (Read-only access)</option>
                  </select>
                  <span className="material-symbols-outlined text-lg text-on-surface-variant pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2">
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
                      <span className="material-symbols-outlined text-base animate-spin">progress_activity</span>
                      <span>Sending...</span>
                    </>
                  ) : (
                    <>
                      <span>Send Invitation</span>
                      <span className="material-symbols-outlined text-base">send</span>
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
                <span className="material-symbols-outlined text-warning">workspace_premium</span>
                <h3 className="font-headline-sm text-headline-sm text-on-surface font-bold">
                  {isProExpired ? 'Renew Pro Subscription' : 'Upgrade to Pro Plan'}
                </h3>
              </div>
              <button
                onClick={() => setShowUpgradeModal(false)}
                className="text-on-surface-variant hover:text-on-surface transition-colors"
              >
                <span className="material-symbols-outlined text-xl">close</span>
              </button>
            </div>

            <div className="space-y-4 text-on-surface">
              <p className="text-sm text-on-surface-variant">
                Unlock full team collaboration capabilities, unlimited projects, and end-to-end encryption key management.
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
                  <span className="text-2xs px-1.5 py-0.2 rounded-full bg-success/20 text-success font-bold">
                    Hemat 2 Bulan
                  </span>
                </button>
              </div>

              <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-4 space-y-3">
                <div className="flex justify-between items-center">
                  <div>
                    <span className="font-semibold text-sm block">Pro Plan</span>
                    <span className="text-label text-success font-medium">Special Launch Promo</span>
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
                    <span className="text-label text-on-surface-variant">/ {proBillingPeriod}</span>
                  </div>
                </div>
                <ul className="text-xs text-on-surface-variant space-y-1.5">
                  <li className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-primary text-base">check_circle</span>
                    Unlimited projects and environments
                  </li>
                  <li className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-primary text-base">check_circle</span>
                    Unlimited team members & cloud sync
                  </li>
                </ul>
              </div>

              {/* Total Cost Summary */}
              <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-3 text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-on-surface-variant">Harga Paket:</span>
                  <span className="font-mono font-semibold">Rp. {proDiscountedPrice.toLocaleString('id-ID')} / {proBillingPeriod}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-on-surface-variant">Metode Pembayaran:</span>
                  <div className="relative">
                    <select
                      value={selectedPaymentMethod}
                      disabled={isUpgrading}
                      onChange={(e) => setSelectedPaymentMethod(e.target.value)}
                      className="bg-surface-container-high border border-outline-variant text-on-surface text-xs font-semibold rounded-md pl-2 pr-6 py-1 focus:outline-hidden focus:border-primary cursor-pointer appearance-none"
                    >
                      {COMMON_PAYMENT_METHODS.map((method) => (
                        <option key={method.code} value={method.code} className="bg-surface-container-high text-on-surface">
                          {method.name}
                        </option>
                      ))}
                    </select>
                    <span className="material-symbols-outlined text-base text-on-surface-variant pointer-events-none absolute right-1 top-1/2 -translate-y-1/2">
                      expand_more
                    </span>
                  </div>
                </div>
                <div className="flex justify-between pt-1.5 border-t border-outline-variant/50 items-baseline">
                  <span className="font-semibold text-on-surface">Total Biaya:</span>
                  <div className="flex items-baseline gap-2">
                    {proOriginalPrice > proDiscountedPrice && (
                      <span className="text-xs line-through text-on-surface-variant font-mono">
                        Rp. {proOriginalPrice.toLocaleString('id-ID')}
                      </span>
                    )}
                    <span className="font-mono font-bold text-base text-warning">
                      Rp. {proDiscountedPrice.toLocaleString('id-ID')}
                    </span>
                    <span className="text-label text-on-surface-variant">/ {proBillingPeriod}</span>
                  </div>
                </div>
                {proOriginalPrice > proDiscountedPrice && (
                  <div className="text-label text-success font-medium text-right">
                    Hemat Rp. {(proOriginalPrice - proDiscountedPrice).toLocaleString('id-ID')} / {proBillingPeriod}
                  </div>
                )}
              </div>

              {/* Payment Notice */}
              <div className="p-2.5 bg-surface-container-lowest border border-warning/20 rounded-lg text-xs text-warning/90 flex items-start gap-2">
                <span className="material-symbols-outlined text-base text-warning mt-0.5 shrink-0">info</span>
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
                  className="px-4 py-2 bg-gradient-to-r from-warning to-warning hover:from-warning/90 hover:to-warning/90 disabled:opacity-50 text-white rounded-lg font-label-xs text-label-xs font-semibold shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  {isUpgrading ? (
                    <>
                      <span className="size-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></span>
                      <span>Creating Invoice...</span>
                    </>
                  ) : (
                    <>
                      <span className="material-symbols-outlined text-base">receipt_long</span>
                      <span>Pay & Upgrade to Pro</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add Limit (Seats) Modal - Exclusive to Enterprise */}
      {showAddLimitModal && isEnterprise && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-md bg-surface-container border border-outline-variant rounded-xl shadow-2xl p-6 relative">
            <div className="flex items-center justify-between pb-4 mb-4 border-b border-outline-variant">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-warning">add_circle</span>
                <h3 className="font-headline-sm text-headline-sm text-on-surface font-bold">Add Workspace Seat Limit</h3>
              </div>
              <button
                onClick={() => setShowAddLimitModal(false)}
                className="text-on-surface-variant hover:text-on-surface transition-colors"
              >
                <span className="material-symbols-outlined text-xl">close</span>
              </button>
            </div>

            {isFree ? (
              <div className="space-y-4 text-on-surface">
                <div className="p-3 bg-warning/10 border border-warning/30 rounded-lg text-xs text-warning">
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
                    className="px-4 py-2 bg-gradient-to-r from-warning to-warning hover:from-warning/90 hover:to-warning/90 text-white rounded-lg font-label-xs text-label-xs font-semibold shadow-sm transition-colors flex items-center gap-1.5"
                  >
                    <span className="material-symbols-outlined text-base">rocket_launch</span>
                    <span>Upgrade to Pro</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4 text-on-surface">
                <p className="text-sm text-on-surface-variant">
                  Your workspace is at <span className="font-semibold text-warning">{seatPercentage}%</span> capacity ({usedSeats} / {seatsLimit} seats used). Add extra seats to invite more collaborators.
                </p>

                <div>
                  <label className="block font-label-xs text-label-xs text-on-surface-variant uppercase tracking-wider mb-1.5">
                    Number of Additional Seats
                  </label>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setAdditionalSeats((prev) => Math.max(1, prev - 1))}
                      className="size-10 rounded-lg border border-outline-variant bg-surface-container-lowest flex items-center justify-center text-lg font-bold hover:bg-surface-container-high"
                    >
                      -
                    </button>
                    <input
                      type="number"
                      min="1"
                      value={additionalSeats}
                      onChange={(e) => setAdditionalSeats(Math.max(1, parseInt(e.target.value) || 1))}
                      className="w-24 text-center px-3 py-2 bg-surface-container-lowest border border-outline-variant rounded-lg text-body-md font-bold text-on-surface focus:outline-hidden focus:border-primary"
                    />
                    <button
                      type="button"
                      onClick={() => setAdditionalSeats((prev) => prev + 1)}
                      className="size-10 rounded-lg border border-outline-variant bg-surface-container-lowest flex items-center justify-center text-lg font-bold hover:bg-surface-container-high"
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
                    <span className="font-mono font-bold text-warning">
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
                        className="bg-surface-container-high border border-outline-variant text-on-surface text-xs font-semibold rounded-md pl-2 pr-6 py-1 focus:outline-hidden focus:border-primary cursor-pointer appearance-none"
                      >
                        {COMMON_PAYMENT_METHODS.map((method) => (
                          <option key={method.code} value={method.code} className="bg-surface-container-high text-on-surface">
                            {method.name}
                          </option>
                        ))}
                      </select>
                      <span className="material-symbols-outlined text-base text-on-surface-variant pointer-events-none absolute right-1 top-1/2 -translate-y-1/2">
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
                    className="px-4 py-2 bg-warning hover:bg-warning disabled:opacity-50 text-black font-semibold rounded-lg font-label-xs text-label-xs shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer"
                  >
                    {isAddingSeats ? (
                      <>
                        <span className="size-4 border-2 border-black/30 border-t-black rounded-full animate-spin"></span>
                        <span>Creating Invoice...</span>
                      </>
                    ) : (
                      <>
                        <span className="material-symbols-outlined text-base">receipt_long</span>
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
                <span className="material-symbols-outlined text-xl">close</span>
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
                  <span className="text-2xs px-1.5 py-0.2 rounded-full bg-success/20 text-success font-bold">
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
                {isEnterprise ? (
                  <>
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
                  </>
                ) : (
                  <div className="flex justify-between">
                    <span className="text-on-surface-variant">Harga Paket:</span>
                    <span className="font-mono font-semibold text-on-surface">
                      Rp. {proDiscountedPrice.toLocaleString('id-ID')} / {proBillingPeriod}
                    </span>
                  </div>
                )}
                <div className="flex justify-between items-center pt-2 border-t border-outline-variant/50">
                  <span className="text-on-surface-variant">Metode Pembayaran:</span>
                  <div className="relative">
                    <select
                      value={selectedPaymentMethod}
                      disabled={isRenewing}
                      onChange={(e) => setSelectedPaymentMethod(e.target.value)}
                      className="bg-surface-container-high border border-outline-variant text-on-surface text-xs font-semibold rounded-md pl-2 pr-6 py-1 focus:outline-hidden focus:border-primary cursor-pointer appearance-none"
                    >
                      {COMMON_PAYMENT_METHODS.map((method) => (
                        <option key={method.code} value={method.code} className="bg-surface-container-high text-on-surface">
                          {method.name}
                        </option>
                      ))}
                    </select>
                    <span className="material-symbols-outlined text-base text-on-surface-variant pointer-events-none absolute right-1 top-1/2 -translate-y-1/2">
                      expand_more
                    </span>
                  </div>
                </div>
                <div className="flex justify-between pt-2 border-t border-outline-variant/50 items-baseline">
                  <span className="font-semibold text-on-surface">Total Biaya:</span>
                  <span className="font-mono font-bold text-base text-primary">
                    Rp. {((isEnterprise ? seatsLimit : 1) * proDiscountedPrice).toLocaleString('id-ID')}
                  </span>
                </div>
              </div>

              {/* Payment Notice */}
              <div className="p-2.5 bg-surface-container-lowest border border-primary/20 rounded-lg text-xs text-primary/90 flex items-start gap-2">
                <span className="material-symbols-outlined text-base text-primary mt-0.5 shrink-0">info</span>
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
                      <span className="size-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></span>
                      <span>Creating Invoice...</span>
                    </>
                  ) : (
                    <>
                      <span className="material-symbols-outlined text-base">receipt_long</span>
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
