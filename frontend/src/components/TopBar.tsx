import { compact } from '../lib/compact';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { ListInvitations, AcceptInvitation, RejectInvitation, CheckServerStatus } from '../../bindings/github.com/kodahq-cloud/api/app';
import * as domain from '../../bindings/github.com/kodahq-cloud/api/internal/domain/models';
import { useI18n } from '../utils/i18n';
import logoImg from '../assets/images/logo.png';
import { useUserStore } from '../stores/userStore';
import { isUserProActive, isUserExpired, getSubscriptionDaysRemaining } from '../contexts/WorkspaceAccess';
import {
  useWindowControls,
  TrafficLightControls,
  WindowsWindowControls,
  dragStyle,
  noDragStyle,
} from './WindowControls';

interface TopBarProps {
  activeTab?: string;
  isRequestView?: boolean;
  user: any;
  onLogout: () => void;
  onOpenProfile?: () => void;
  onOpenKeyVault?: () => void;
  onOpenSettings?: (tab?: 'appearance' | 'users' | 'about') => void;
  onOpenTrash?: () => void;
  onRefreshWorkspaces?: () => Promise<void> | void;
  onOpenCommandPalette?: () => void;
  onOpenChat?: () => void;
  onOpenHelp?: () => void;
  onOpenFeedback?: () => void;
  activeProjectId?: string;
  isChatOpen?: boolean;
  onUpgradeToPro?: () => void;
  updateInfo?: { has_update?: boolean; latest_version?: string } | null;
  isUpdateModalOpen?: boolean;
  onOpenUpdate?: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  isRequestView,
  user: propUser,
  onLogout,
  onOpenProfile,
  onOpenKeyVault,
  onOpenSettings,
  onOpenTrash,
  onRefreshWorkspaces,
  onOpenCommandPalette,
  onOpenChat,
  onOpenHelp,
  onOpenFeedback,
  activeProjectId,
  isChatOpen,
  onUpgradeToPro,
  updateInfo,
  isUpdateModalOpen,
  onOpenUpdate,
}) => {
  const storeUser = useUserStore((state) => state.user);
  const user = propUser || storeUser;
  const isProActive = Boolean(user) && !user.is_guest && isUserProActive(user);
  const isFreeUser = Boolean(user) && !user.is_guest && !isProActive && !isUserExpired(user);
  const isExpiredUser = Boolean(user) && !user.is_guest && isUserExpired(user);
  const daysRemaining = getSubscriptionDaysRemaining(user);
  const isExpiringSoon = daysRemaining !== null && daysRemaining < 8;
  const { t } = useI18n();
  const [showUserDropdown, setShowUserDropdown] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const userDropdownRef = useRef<HTMLDivElement>(null);
  const notificationsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showUserDropdown && !showNotifications) return;

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (showUserDropdown && userDropdownRef.current && !userDropdownRef.current.contains(target)) {
        setShowUserDropdown(false);
      }
      if (showNotifications && notificationsRef.current && !notificationsRef.current.contains(target)) {
        setShowNotifications(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowUserDropdown(false);
        setShowNotifications(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showUserDropdown, showNotifications]);
  const [invitations, setInvitations] = useState<domain.WorkspaceInvitation[]>([]);
  const [isLoadingInvs, setIsLoadingInvs] = useState(false);
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const {
    isMaximised,
    controlsOnLeft,
    handleMinimize,
    handleToggleMaximize,
    handleCloseWindow,
  } = useWindowControls();

  const checkStatus = useCallback(async () => {
    try {
      const status = await CheckServerStatus();
      setIsOnline(Boolean(status));
      if (!status) {
        setInvitations([]);
      }
    } catch {
      setIsOnline(false);
      setInvitations([]);
    }
  }, []);

  const fetchInvitations = useCallback(async () => {
    if (!isOnline) {
      setInvitations([]);
      return;
    }

    setIsLoadingInvs(true);
    try {
      const list = await ListInvitations();
      setInvitations(compact(list));
    } catch (err) {
      console.warn('Failed to load invitations:', err);
      setInvitations([]);
    } finally {
      setIsLoadingInvs(false);
    }
  }, [isOnline]);

  useEffect(() => {
    if (user?.is_guest) {
      setIsOnline(false);
      setInvitations([]);
      return;
    }
    checkStatus();
    const interval = setInterval(checkStatus, 5000);
    const handleFocus = () => checkStatus();
    window.addEventListener('focus', handleFocus);

    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', handleFocus);
    };
  }, [checkStatus, user?.is_guest]);

  useEffect(() => {
    if (isOnline) {
      fetchInvitations();
    }
  }, [isOnline, fetchInvitations]);

  const handleAcceptInvitation = async (invId: string) => {
    setActionLoadingId(invId);
    try {
      await AcceptInvitation(invId);
      setInvitations((prev) => prev.filter((inv) => inv.id !== invId));
      if (onRefreshWorkspaces) {
        await onRefreshWorkspaces();
      }
    } catch (err) {
      console.error('Failed to accept invitation:', err);
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleRejectInvitation = async (invId: string) => {
    setActionLoadingId(invId);
    try {
      await RejectInvitation(invId);
      setInvitations((prev) => prev.filter((inv) => inv.id !== invId));
    } catch (err) {
      console.error('Failed to reject invitation:', err);
    } finally {
      setActionLoadingId(null);
    }
  };

  return (
    <header
      style={dragStyle}
      onDoubleClick={(e) => {
        if (e.target === e.currentTarget) {
          handleToggleMaximize();
        }
      }}
      className={`h-12 border-b border-outline-variant/60 flex items-center justify-between shrink-0 bg-surface-container-low z-[60] relative gap-3 select-none ${
        controlsOnLeft ? 'px-3 sm:px-4 md:px-5' : 'pl-3 sm:pl-4 md:pl-5 pr-0'
      }`}
    >
      {/* Left: (macOS/Linux Traffic Lights) + Brand / Logo */}
      <div
        className="flex-1 basis-0 flex items-center justify-start min-w-0 gap-3 h-full"
        onDoubleClick={(e) => {
          if (e.target === e.currentTarget) {
            handleToggleMaximize();
          }
        }}
      >
        {controlsOnLeft && (
          <TrafficLightControls
            isMaximised={isMaximised}
            onMinimize={handleMinimize}
            onToggleMaximize={handleToggleMaximize}
            onClose={handleCloseWindow}
          />
        )}
        <div data-testid="topbar-logo" style={noDragStyle} className="flex items-center gap-2.5 shrink-0 animate-fade-in">
          <div className="w-7 h-7 rounded-lg bg-surface-container-high flex items-center justify-center shrink-0 overflow-hidden border border-outline-variant shadow-2xs">
            <img src={logoImg} alt="Koda API Logo" className="w-5 h-5 object-contain" />
          </div>
          <span className="font-headline-sm font-semibold text-sm text-on-surface tracking-tight">
            Koda <span className="text-primary font-bold">API</span>
          </span>
        </div>
      </div>

      {/* Center: search icon + request tools (history, activity, import/export, cookies) */}
      <div className="flex items-center justify-center gap-1 min-w-0" style={noDragStyle}>
        {onOpenCommandPalette && (
          <button
            type="button"
            aria-label="Command Palette Search"
            title={`${t('topbar.searchPlaceholder', 'Search workspace, projects, teams...')} (${
              typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/.test(navigator.platform || '') ? '⌘+P' : 'Ctrl+P'
            })`}
            onClick={onOpenCommandPalette}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-[20px]">search</span>
          </button>
        )}
        <div id="topbar-request-tools" className="flex items-center gap-1" />
      </div>
      {/* Right Actions & Profile (+ Windows Window Controls) */}
      <div
        className="flex-1 basis-0 flex items-center justify-end gap-1.5 sm:gap-2.5 shrink-0 h-full"
        onDoubleClick={(e) => {
          if (e.target === e.currentTarget) {
            handleToggleMaximize();
          }
        }}
      >
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0" style={noDragStyle}>
        {/* Connection / Mode Status Flag (Guest Mode / Online / Offline) */}
        {user?.is_guest ? (
          <div
            data-testid="status-guest"
            className="flex items-center gap-1.5 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-500 font-label-xs text-[11px] font-semibold tracking-wide select-none shrink-0"
            title={t('auth.guestMode', 'Guest Mode')}
          >
            <span className="material-symbols-outlined text-[14px] shrink-0">offline_bolt</span>
            <span className="hidden md:inline">{t('auth.guestMode', 'Guest Mode')}</span>
          </div>
        ) : isOnline ? (
          <div
            data-testid="status-online"
            className="flex items-center gap-1.5 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 font-label-xs text-[11px] font-semibold tracking-wide select-none shrink-0"
            title="Connected to server"
          >
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0"></span>
            <span className="hidden md:inline">{t('topbar.online', 'Online')}</span>
          </div>
        ) : (
          <div
            data-testid="status-offline"
            className="flex items-center gap-1.5 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-full bg-error/10 border border-error/30 text-error font-label-xs text-[11px] font-semibold tracking-wide select-none animate-pulse shrink-0"
            title="Offline - Local changes will automatically sync when connected"
          >
            <span className="w-2 h-2 rounded-full bg-error shrink-0"></span>
            <span className="hidden md:inline">{t('topbar.offline', 'Offline')}</span>
          </div>
        )}

        {/* Project Chat Button */}
        {activeProjectId && !user?.is_guest && (
          <button
            data-testid="project-chat-btn"
            type="button"
            onClick={onOpenChat}
            className={`p-1.5 sm:p-2 rounded-lg transition-colors relative flex items-center justify-center cursor-pointer shrink-0 ${
              isChatOpen
                ? 'bg-primary/20 text-primary border border-primary/30'
                : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest'
            }`}
            title={isChatOpen ? 'Close Project Chat' : 'Open Project Chat'}
          >
            <span className="material-symbols-outlined text-[19px] sm:text-[20px]">forum</span>
          </button>
        )}

        {/* Notification Bell with Invitations Dropdown */}
        {!user?.is_guest && (
        <div ref={notificationsRef} className="relative shrink-0">
          <button
            data-testid="notification-bell"
            onClick={() => {
              setShowNotifications(!showNotifications);
              setShowUserDropdown(false);
              if (!showNotifications && isOnline) {
                fetchInvitations();
              }
            }}
            className={`p-1.5 sm:p-2 rounded-lg transition-colors relative flex items-center justify-center cursor-pointer ${
              showNotifications
                ? 'bg-surface-container-highest text-primary'
                : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest'
            }`}
            title="Notifications & Invitations"
          >
            <span className="material-symbols-outlined text-[19px] sm:text-[20px]">notifications</span>
            {isOnline && invitations.length > 0 && (
              <span
                data-testid="notification-badge"
                className="absolute -top-0.5 -right-0.5 px-1.5 py-0.5 bg-error text-on-error rounded-full text-[9px] font-bold leading-none min-w-[16px] text-center shadow-sm animate-pulse"
              >
                {invitations.length}
              </span>
            )}
          </button>

          {/* Notifications Dropdown */}
          {showNotifications && (
            <div
              data-testid="notification-dropdown"
              className="absolute right-0 top-full mt-2 w-80 sm:w-96 bg-surface-container-high border border-outline-variant rounded-2xl shadow-2xl z-50 p-4 animate-fade-in text-on-surface"
            >
              <div className="flex items-center justify-between pb-3 mb-3 border-b border-outline-variant/60">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-primary text-[20px]">mail</span>
                  <h4 className="font-label-xs font-bold text-on-surface uppercase tracking-wider text-xs">
                    Workspace Invitations
                  </h4>
                </div>
                {isOnline && (
                  <button
                    onClick={() => fetchInvitations()}
                    disabled={isLoadingInvs}
                    className="p-1 text-on-surface-variant hover:text-primary rounded transition-colors cursor-pointer"
                    title="Refresh invitations"
                  >
                    <span
                      className={`material-symbols-outlined text-[16px] ${
                        isLoadingInvs ? 'animate-spin' : ''
                      }`}
                    >
                      sync
                    </span>
                  </button>
                )}
              </div>

              {!isOnline ? (
                <div data-testid="notification-offline" className="py-6 text-center text-on-surface-variant">
                  <span className="material-symbols-outlined text-error text-[32px] mb-2">cloud_off</span>
                  <p className="font-label-xs font-semibold text-xs text-on-surface">You are currently offline</p>
                  <p className="text-[11px] text-on-surface-variant/80 mt-1">
                    Connect to the internet to view and accept pending workspace invitations.
                  </p>
                </div>
              ) : isLoadingInvs ? (
                <div className="py-8 flex flex-col items-center justify-center gap-2 text-on-surface-variant">
                  <span className="material-symbols-outlined animate-spin text-primary text-[24px]">
                    progress_activity
                  </span>
                  <span className="text-xs font-label-xs">Checking for invitations...</span>
                </div>
              ) : invitations.length === 0 ? (
                <div className="py-6 text-center text-on-surface-variant">
                  <span className="material-symbols-outlined text-primary/40 text-[32px] mb-2">drafts</span>
                  <p className="font-label-xs font-semibold text-xs text-on-surface">No Pending Invitations</p>
                  <p className="text-[11px] text-on-surface-variant/80 mt-1">
                    You're all caught up! When you're invited to a workspace, it will appear here.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                  {invitations.map((inv) => (
                    <div
                      key={inv.id}
                      data-testid={`invitation-item-${inv.id}`}
                      className="p-3 bg-surface-container rounded-xl border border-outline-variant hover:border-primary/40 transition-colors"
                    >
                      <div className="flex items-start justify-between gap-2 mb-1.5">
                        <div className="min-w-0">
                          <h5 className="font-label-xs font-bold text-on-surface text-xs truncate">
                            {inv.workspace_name || 'Unnamed Workspace'}
                          </h5>
                          <p className="text-[11px] text-on-surface-variant truncate">
                            {inv.inviter_name ? `Invited by ${inv.inviter_name}` : 'Workspace Invite'}
                          </p>
                        </div>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide bg-primary/10 text-primary border border-primary/20 shrink-0">
                          {inv.role || 'Member'}
                        </span>
                      </div>

                      <div className="flex items-center justify-end gap-2 mt-3 pt-2 border-t border-outline-variant/40">
                        <button
                          type="button"
                          disabled={actionLoadingId === inv.id}
                          onClick={() => handleRejectInvitation(inv.id)}
                          className="px-3 py-1 text-xs font-label-xs font-semibold text-on-surface-variant hover:text-error hover:bg-error/10 rounded-lg transition-colors cursor-pointer"
                        >
                          Decline
                        </button>
                        <button
                          type="button"
                          disabled={actionLoadingId === inv.id}
                          onClick={() => handleAcceptInvitation(inv.id)}
                          className="px-3 py-1 text-xs font-label-xs font-semibold bg-primary hover:bg-primary/90 text-on-primary rounded-lg transition-colors flex items-center gap-1 cursor-pointer shadow-sm"
                        >
                          {actionLoadingId === inv.id ? (
                            <>
                              <span className="material-symbols-outlined text-[14px] animate-spin">
                                progress_activity
                              </span>
                              <span>Joining...</span>
                            </>
                          ) : (
                            <>
                              <span className="material-symbols-outlined text-[14px]">check</span>
                              <span>Accept</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
        )}

        {/* Update Available pill (matches koda-db WorkbenchHeader & koda-term TopBar) */}
        {updateInfo?.has_update && !isUpdateModalOpen && (
          <button
            type="button"
            onClick={onOpenUpdate}
            className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-primary/15 hover:bg-primary/25 text-primary border border-primary/30 font-label-xs text-[11px] font-bold transition-colors cursor-pointer shrink-0"
            title={`Update ${updateInfo.latest_version || ''} available`}
          >
            <span className="material-symbols-outlined text-[13px]">download</span>
            <span>Update {updateInfo.latest_version || ''}</span>
          </button>
        )}

        {/* Upgrade to Pro / Renew CTA next to user name */}
        {isFreeUser && (
          <button
            type="button"
            onClick={onUpgradeToPro}
            className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-primary/15 hover:bg-primary/25 text-primary border border-primary/30 font-label-xs text-[11px] font-bold transition-colors cursor-pointer shrink-0"
            title={t('workspace.upgradePlan', 'Upgrade to Pro')}
          >
            <span className="material-symbols-outlined text-[13px]">workspace_premium</span>
            <span>{t('workspace.upgradePlan', 'Upgrade to Pro')}</span>
          </button>
        )}

        {isExpiringSoon && (
          <button
            type="button"
            onClick={onUpgradeToPro}
            className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/15 hover:bg-amber-500/25 text-amber-500 border border-amber-500/30 font-label-xs text-[11px] font-bold transition-colors cursor-pointer shrink-0"
            title={t('subscription.renewProNow', 'Renew Pro')}
          >
            <span className="material-symbols-outlined text-[13px]">schedule</span>
            <span>
              {daysRemaining === 1
                ? t('subscription.expiresInOneDay', '1 hari lagi habis · Renew')
                : t('subscription.expiresInDays', '{days} hari lagi habis · Renew').replace('{days}', String(daysRemaining))}
            </span>
          </button>
        )}

        {isExpiredUser && (
          <button
            type="button"
            onClick={onUpgradeToPro}
            className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-error/15 hover:bg-error/25 text-error border border-error/30 font-label-xs text-[11px] font-bold transition-colors cursor-pointer shrink-0"
            title={t('subscription.renewProNow', 'Renew Pro')}
          >
            <span className="material-symbols-outlined text-[13px]">warning</span>
            <span>{t('subscription.expiredRenew', 'Pro Expired · Renew')}</span>
          </button>
        )}

        {/* Profile Button */}
        <div ref={userDropdownRef} className="relative shrink-0">
          <button
            onClick={() => {
              setShowUserDropdown(!showUserDropdown);
              setShowNotifications(false);
            }}
            className="flex items-center gap-1.5 px-1.5 py-1 rounded-lg hover:bg-surface-container-highest transition-colors cursor-pointer shrink-0"
          >
            <span className="hidden sm:inline-block font-label-xs font-semibold text-xs text-on-surface truncate max-w-[100px]">
              {user?.name ? user.name.trim().split(' ')[0] : 'Developer'}
            </span>
            <div className="w-6 h-6 rounded-full bg-primary/10 flex items-center justify-center border border-primary/20 text-primary font-bold text-[11px] shrink-0">
              {user?.name ? user.name.charAt(0).toUpperCase() : 'U'}
            </div>
            <span className="material-symbols-outlined text-on-surface-variant text-[15px]">expand_more</span>
          </button>

          {/* Dropdown Menu */}
          {showUserDropdown && (
            <div className="absolute right-0 top-full mt-2 w-56 bg-surface-container-high border border-outline-variant rounded-xl shadow-2xl z-50 py-1.5 text-xs animate-fade-in">
              <div className="px-3.5 py-2 border-b border-outline-variant/60">
                <div className="flex items-center justify-between gap-1.5">
                  <p className="font-label-xs text-xs text-on-surface font-semibold truncate">
                    {user?.name || 'Developer'}
                  </p>
                  {(!user || user.is_guest) ? (
                    <span className="px-1.5 py-0.5 bg-amber-500/15 text-amber-500 text-[9px] font-bold rounded shrink-0">
                      OFFLINE
                    </span>
                  ) : isProActive ? (
                    <span className="px-1.5 py-0.5 bg-emerald-500/15 text-emerald-500 text-[9px] font-bold rounded shrink-0">
                      PRO
                    </span>
                  ) : (
                    <span className="px-1.5 py-0.5 bg-surface-container-highest text-on-surface-variant text-[9px] font-bold rounded shrink-0">
                      FREE
                    </span>
                  )}
                </div>
                <p className="font-code-md text-[11px] text-on-surface-variant truncate mt-0.5">
                  {user?.email || 'guest@local'}
                </p>
              </div>

              <button
                onClick={() => {
                  setShowUserDropdown(false);
                  if (onOpenSettings) {
                    onOpenSettings('appearance');
                  } else if (onOpenProfile) {
                    onOpenProfile();
                  }
                }}
                className="w-full flex items-center gap-3 px-4 py-2 text-label-xs text-on-surface hover:bg-surface-container-highest transition-colors text-left cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px] text-on-surface-variant">settings</span>
                <span>{t('nav.settings', 'Settings')}</span>
              </button>

              {onOpenTrash && (
                <button
                  data-testid="user-menu-trash-btn"
                  onClick={() => {
                    setShowUserDropdown(false);
                    onOpenTrash();
                  }}
                  className="w-full flex items-center gap-3 px-4 py-2 text-label-xs text-on-surface hover:bg-surface-container-highest transition-colors text-left cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px] text-on-surface-variant">delete_outline</span>
                  <span>{t('trash.menuItem', 'Trash')}</span>
                </button>
              )}

              {onOpenHelp && (
                <button
                  data-testid="user-menu-help-btn"
                  onClick={() => {
                    setShowUserDropdown(false);
                    onOpenHelp();
                  }}
                  className="w-full flex items-center gap-3 px-4 py-2 text-label-xs text-on-surface hover:bg-surface-container-highest transition-colors text-left cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px] text-on-surface-variant">help</span>
                  <span>{t('help.menuItem', 'Help')}</span>
                </button>
              )}

              {onOpenFeedback && !user?.is_guest && (
                <button
                  data-testid="user-menu-feedback-btn"
                  onClick={() => {
                    setShowUserDropdown(false);
                    onOpenFeedback();
                  }}
                  className="w-full flex items-center gap-3 px-4 py-2 text-label-xs text-on-surface hover:bg-surface-container-highest transition-colors text-left cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px] text-on-surface-variant">feedback</span>
                  <span>{t('feedback.menuItem', 'Feedback')}</span>
                </button>
              )}

              <div className="border-t border-outline-variant/60 my-1"></div>

              <button
                onClick={onLogout}
                className="w-full flex items-center gap-3 px-4 py-2 text-label-xs text-error hover:bg-error-container/20 transition-colors text-left cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]">logout</span>
                <span>{t('topbar.signOut', 'Sign Out')}</span>
              </button>
            </div>
          )}
        </div>
        </div>

        {/* Windows Window Controls (Minimize, Maximize/Restore, Close) */}
        {!controlsOnLeft && (
          <WindowsWindowControls
            isMaximised={isMaximised}
            onMinimize={handleMinimize}
            onToggleMaximize={handleToggleMaximize}
            onClose={handleCloseWindow}
          />
        )}
      </div>
    </header>
  );
};
