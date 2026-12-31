import React, { useState, useEffect, useRef } from 'react';
import { MaterialIcon } from './icons/MaterialIcon';
import { ThemeMode, getStoredTheme, applyTheme } from '../utils/theme';
import { applyKodaTheme, getStoredKodaTheme, type KodaThemeId } from '../../../../core/ui/theme';
import { ThemePicker } from '../../../../core/ui/ThemePicker';
import { Button, Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitle } from '../../../../core/ui';
import { useI18n, SUPPORTED_LANGUAGES, Language } from '../utils/i18n';
import {
  UpdateProfile,
  RequestChangeEmail,
  VerifyChangeEmail,
  ChangePassword,
  ListSessions,
  RevokeSession,
  RevokeAllOtherSessions,
  CheckForUpdate,
  DownloadAndStage,
  ApplyUpdate,
} from '../../bindings/github.com/kodahq-cloud/api/app';
import * as domain from '../../bindings/github.com/kodahq-cloud/api/internal/domain/models';
import { EventsOn } from '../lib/wails';
import { UpdateModal, formatBytes } from './UpdateModal';
import logoImg from '../assets/images/logo.png';
import { APP_VERSION } from '../constants/headers';
import { useUserStore } from '../stores/userStore';
import { CertificatesSettingsTab } from './CertificatesSettingsTab';
import { AccountSecurityPanel } from './AccountSecurityPanel';
import { useToast } from './Toast';
import {
  isUserProActive,
  isUserExpired,
  getSubscriptionDaysRemaining,
  parseSubscriptionEnd,
} from '../contexts/WorkspaceAccess';

export type SettingsTabType = 'appearance' | 'certificates' | 'sessions' | 'users' | 'about';

export const TIMEZONE_OPTIONS = [
  { value: 'UTC', label: 'UTC (Coordinated Universal Time)' },
  { value: 'Asia/Jakarta', label: 'Asia/Jakarta (WIB, UTC+7)' },
  { value: 'Asia/Makassar', label: 'Asia/Makassar (WITA, UTC+8)' },
  { value: 'Asia/Jayapura', label: 'Asia/Jayapura (WIT, UTC+9)' },
  { value: 'Asia/Singapore', label: 'Asia/Singapore (SGT, UTC+8)' },
  { value: 'Asia/Bangkok', label: 'Asia/Bangkok (ICT, UTC+7)' },
  { value: 'Asia/Tokyo', label: 'Asia/Tokyo (JST, UTC+9)' },
  { value: 'Asia/Seoul', label: 'Asia/Seoul (KST, UTC+9)' },
  { value: 'Asia/Hong_Kong', label: 'Asia/Hong Kong (HKT, UTC+8)' },
  { value: 'Asia/Kolkata', label: 'Asia/Kolkata (IST, UTC+5:30)' },
  { value: 'Asia/Dubai', label: 'Asia/Dubai (GST, UTC+4)' },
  { value: 'Europe/London', label: 'Europe/London (GMT/BST, UTC+0/+1)' },
  { value: 'Europe/Paris', label: 'Europe/Paris (CET/CEST, UTC+1/+2)' },
  { value: 'Europe/Berlin', label: 'Europe/Berlin (CET/CEST, UTC+1/+2)' },
  { value: 'America/New_York', label: 'America/New York (EST/EDT, UTC-5/-4)' },
  { value: 'America/Chicago', label: 'America/Chicago (CST/CDT, UTC-6/-5)' },
  { value: 'America/Denver', label: 'America/Denver (MST/MDT, UTC-7/-6)' },
  { value: 'America/Los_Angeles', label: 'America/Los Angeles (PST/PDT, UTC-8/-7)' },
  { value: 'Australia/Sydney', label: 'Australia/Sydney (AEST/AEDT, UTC+10/+11)' },
  { value: 'Pacific/Auckland', label: 'Pacific/Auckland (NZST/NZDT, UTC+12/+13)' },
];

export function detectDeviceTimezone(): string {
  try {
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (detected) return detected;
  } catch {
    // ignore
  }
  return 'UTC';
}

interface SettingsModalProps {
  isOpen: boolean;
  user: any;
  initialTab?: SettingsTabType;
  onClose: () => void;
  onUserUpdated?: (updatedUser: any) => void;
  onUpgradeToPro?: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  user: propUser,
  initialTab = 'appearance',
  onClose,
  onUserUpdated,
  onUpgradeToPro,
}) => {
  const storeUser = useUserStore((state) => state.user);
  const user = propUser || storeUser;
  const isProActive = Boolean(user) && isUserProActive(user);
  const isProExpired = Boolean(user) && isUserExpired(user);
  const daysRemaining = getSubscriptionDaysRemaining(user);
  const subscriptionEndMs = parseSubscriptionEnd(user?.subscription_end_at);
  const formattedSubscriptionEnd = subscriptionEndMs !== null
    ? new Date(subscriptionEndMs).toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    : null;
  const { language, setLanguage, t } = useI18n();
  const toast = useToast();
  const [activeTab, setActiveTab] = useState<SettingsTabType>(initialTab);
  const [currentTheme, setCurrentTheme] = useState<ThemeMode>(getStoredTheme());
  const [kodaThemeId, setKodaThemeId] = useState<KodaThemeId>(getStoredKodaTheme());
  const [showLangDropdown, setShowLangDropdown] = useState(false);
  const langDropdownRef = useRef<HTMLDivElement>(null);
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [updateCheckInfo, setUpdateCheckInfo] = useState<domain.UpdateInfo | null>(null);
  const [updateCheckError, setUpdateCheckError] = useState<string | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);
  const [isUpdateModalOpen, setIsUpdateModalOpen] = useState(false);
  const [isDownloadingUpdate, setIsDownloadingUpdate] = useState(false);
  const [isReadyToInstall, setIsReadyToInstall] = useState(false);
  const [isInstallingUpdate, setIsInstallingUpdate] = useState(false);
  const [stagedUpdatePath, setStagedUpdatePath] = useState<string | null>(null);
  const [updateProgress, setUpdateProgress] = useState<{
    status: string;
    downloaded: number;
    total: number;
    percent: number;
    error?: string;
  }>({ status: 'idle', downloaded: 0, total: 0, percent: 0 });
  const hasAutoCheckedOpenRef = useRef(false);
  const [checkUpdatesOnStartup, setCheckUpdatesOnStartup] = useState<boolean>(() => {
    try {
      return localStorage.getItem('koda_api_check_updates_startup') !== 'false';
    } catch {
      return true;
    }
  });
  const [checkUpdatesPeriodically, setCheckUpdatesPeriodically] = useState<boolean>(() => {
    try {
      return localStorage.getItem('koda_api_check_updates_periodic') !== 'false';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    if (!showLangDropdown) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (langDropdownRef.current && !langDropdownRef.current.contains(e.target as Node)) {
        setShowLangDropdown(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowLangDropdown(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showLangDropdown]);

  // Profile state
  const [name, setName] = useState(user?.name || '');
  const [isSavingName, setIsSavingName] = useState(false);
  const [nameMessage, setNameMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Timezone state
  const [timezone, setTimezone] = useState(user?.timezone || detectDeviceTimezone());
  const [isSavingTimezone, setIsSavingTimezone] = useState(false);
  const [timezoneMessage, setTimezoneMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Email state
  const [isEditingEmail, setIsEditingEmail] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [isVerifyingEmail, setIsVerifyingEmail] = useState(false);
  const [emailMessage, setEmailMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Password state
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showOldPass, setShowOldPass] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);
  const [showConfirmPass, setShowConfirmPass] = useState(false);
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Sessions state
  const [sessions, setSessions] = useState<any[]>([]);
  const [isLoadingSessions, setIsLoadingSessions] = useState(false);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [revokingSessionId, setRevokingSessionId] = useState<string | null>(null);
  const [isRevokingAll, setIsRevokingAll] = useState(false);
  const [pendingSessionConfirm, setPendingSessionConfirm] = useState<{
    type: 'single' | 'all';
    sessionId?: string;
  } | null>(null);

  const fetchSessions = async () => {
    setIsLoadingSessions(true);
    setSessionsError(null);
    try {
      if (typeof ListSessions === 'function') {
        const list = await ListSessions();
        setSessions(list || []);
      }
    } catch (err: any) {
      setSessionsError(err?.message || 'Failed to load active sessions.');
    } finally {
      setIsLoadingSessions(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setCurrentTheme(getStoredTheme());
      setName(user?.name || '');
      setTimezone(user?.timezone || 'UTC');
      setTimezoneMessage(null);
      setIsEditingEmail(false);
      setNewEmail('');
      setOtpCode('');
      setOtpSent(false);
      setNameMessage(null);
      setEmailMessage(null);
      setPasswordMessage(null);
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
    }
  }, [isOpen, initialTab, user]);

  useEffect(() => {
    if (isOpen && sessions.length === 0 && !isLoadingSessions) {
      fetchSessions();
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && activeTab === 'sessions') {
      fetchSessions();
    }
  }, [isOpen, activeTab]);

  // Auto-check update once when Settings opens (matches koda-db)
  useEffect(() => {
    if (!isOpen) {
      hasAutoCheckedOpenRef.current = false;
      return;
    }
    if (!hasAutoCheckedOpenRef.current && !updateCheckInfo && !isCheckingUpdate) {
      hasAutoCheckedOpenRef.current = true;
      setIsCheckingUpdate(true);
      CheckForUpdate()
        .then((info) => {
          setUpdateCheckInfo(info);
          setLastCheckedAt(new Date().toLocaleTimeString());
        })
        .catch(() => {
          // silent auto-check
        })
        .finally(() => {
          setIsCheckingUpdate(false);
        });
    }
  }, [isOpen, updateCheckInfo, isCheckingUpdate]);

  useEffect(() => {
    if (!isOpen) return;
    const unsub = EventsOn('update:progress', (data: any) => {
      if (!data) return;
      setUpdateProgress(data);
      if (data.status === 'completed') {
        setIsDownloadingUpdate(false);
        setIsReadyToInstall(true);
      } else if (data.status === 'error') {
        setIsDownloadingUpdate(false);
        setIsInstallingUpdate(false);
        setIsReadyToInstall(false);
        setUpdateCheckError(data.error || 'Failed to download update');
      }
    });
    return () => {
      if (typeof unsub === 'function') unsub();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSelectTheme = async (theme: ThemeMode) => {
    setCurrentTheme(theme);
    applyTheme(theme);
    try {
      if (user?.id) {
        const updated = await useUserStore.getState().saveProfile(
          name.trim() || user?.name || '',
          timezone || user?.timezone || 'UTC',
          language || user?.language || 'en',
          theme
        );
        onUserUpdated?.(updated);
      }
    } catch {
      // ignore silently if offline, local theme is already applied
    }
  };

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setIsSavingName(true);
    setNameMessage(null);

    try {
      const updated = await useUserStore.getState().saveProfile(
        name.trim(),
        timezone || user?.timezone || 'UTC',
        language || user?.language || 'en',
        currentTheme
      );
      onUserUpdated?.(updated);
      setNameMessage({ type: 'success', text: 'Display name updated successfully.' });
    } catch (err: any) {
      setNameMessage({ type: 'error', text: err?.message || 'Failed to update display name.' });
    } finally {
      setIsSavingName(false);
    }
  };

  const handleSaveTimezone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!timezone.trim()) return;
    setIsSavingTimezone(true);
    setTimezoneMessage(null);

    try {
      const updated = await useUserStore.getState().saveProfile(
        name.trim() || user?.name || '',
        timezone.trim(),
        language || user?.language || 'en',
        currentTheme
      );
      onUserUpdated?.(updated);
      setTimezoneMessage({ type: 'success', text: 'Timezone preference updated successfully.' });
    } catch (err: any) {
      setTimezoneMessage({ type: 'error', text: err?.message || 'Failed to update timezone preference.' });
    } finally {
      setIsSavingTimezone(false);
    }
  };

  const handleSelectLanguage = async (selectedLang: Language) => {
    setLanguage(selectedLang);
    try {
      if (user?.id) {
        const updated = await useUserStore.getState().saveProfile(
          name.trim() || user?.name || '',
          timezone || user?.timezone || 'UTC',
          selectedLang,
          currentTheme
        );
        onUserUpdated?.(updated);
      }
    } catch {
      // ignore silently if offline, local setting is already applied
    }
  };

  const handleRevokeSession = (sessionId: string) => {
    setPendingSessionConfirm({ type: 'single', sessionId });
  };

  const handleRevokeAllOther = () => {
    setPendingSessionConfirm({ type: 'all' });
  };

  const handleConfirmSessionSignOut = async () => {
    const action = pendingSessionConfirm;
    if (!action) return;

    if (action.type === 'single' && action.sessionId) {
      setRevokingSessionId(action.sessionId);
      try {
        if (typeof RevokeSession === 'function') {
          await RevokeSession(action.sessionId);
          await fetchSessions();
          toast.success('Session signed out.');
        }
        setPendingSessionConfirm(null);
      } catch (err: any) {
        toast.error(err?.message || 'Failed to sign out session.');
      } finally {
        setRevokingSessionId(null);
      }
      return;
    }

    setIsRevokingAll(true);
    try {
      if (typeof RevokeAllOtherSessions === 'function') {
        await RevokeAllOtherSessions();
        await fetchSessions();
        toast.success('Signed out all other devices.');
      }
      setPendingSessionConfirm(null);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to sign out all other devices.');
    } finally {
      setIsRevokingAll(false);
    }
  };

  const handleDetectTimezone = () => {
    setTimezone(detectDeviceTimezone());
  };

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEmail.trim()) return;
    setIsSendingOtp(true);
    setEmailMessage(null);

    try {
      if (typeof RequestChangeEmail === 'function') {
        await RequestChangeEmail(newEmail.trim());
      }
      setOtpSent(true);
      setEmailMessage({
        type: 'success',
        text: `Verification code sent to ${newEmail.trim()}. Please enter the 6-digit OTP below.`,
      });
    } catch (err: any) {
      setEmailMessage({ type: 'error', text: err?.message || 'Failed to request email change.' });
    } finally {
      setIsSendingOtp(false);
    }
  };

  const handleVerifyEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEmail.trim() || !otpCode.trim()) return;
    setIsVerifyingEmail(true);
    setEmailMessage(null);

    try {
      if (typeof VerifyChangeEmail === 'function') {
        const updated = await VerifyChangeEmail(newEmail.trim(), otpCode.trim());
        if (onUserUpdated && updated) {
          onUserUpdated(updated);
        }
      }
      setEmailMessage({
        type: 'success',
        text: 'Email address updated successfully! Verification status has been reset.',
      });
      setIsEditingEmail(false);
      setOtpSent(false);
      setNewEmail('');
      setOtpCode('');
    } catch (err: any) {
      setEmailMessage({ type: 'error', text: err?.message || 'Invalid or expired OTP code.' });
    } finally {
      setIsVerifyingEmail(false);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!oldPassword || !newPassword || !confirmPassword) {
      setPasswordMessage({ type: 'error', text: 'All password fields are required.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordMessage({ type: 'error', text: 'New password and confirmation do not match.' });
      return;
    }
    if (newPassword.length < 6) {
      setPasswordMessage({ type: 'error', text: 'New password must be at least 6 characters long.' });
      return;
    }

    setIsUpdatingPassword(true);
    setPasswordMessage(null);

    try {
      if (typeof ChangePassword === 'function') {
        await ChangePassword(oldPassword, newPassword);
      }
      setPasswordMessage({ type: 'success', text: 'Password changed successfully.' });
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      setPasswordMessage({ type: 'error', text: err?.message || 'Failed to update password.' });
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  return (
    <>
      <Dialog
        open={isOpen}
        onClose={onClose}
        overlayClassName="z-50 bg-black/70 backdrop-blur-xs select-none animate-fade-in"
        className="w-[90vw] h-[90vh] max-w-[90vw] max-h-[90vh] rounded-xl bg-surface text-foreground border-border shadow-2xl"
      >
        {/* Top Navigation Bar */}
        <DialogHeader className="min-h-13 border-border px-5 bg-background">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-lg bg-primary/15 border border-primary/30 text-primary flex items-center justify-center">
              <img src={logoImg} alt="Koda API" className="size-4 object-contain" />
            </div>
            <div>
              <DialogTitle className="text-sm font-semibold text-foreground flex items-center gap-2">
                {t('settings.title', 'Settings & Preferences')}
              </DialogTitle>
              <p className="text-label text-muted-foreground hidden sm:block">
                Configure theme appearance, certificates, sessions, account, and updates
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <kbd className="hidden sm:inline-block rounded bg-elevated px-1.5 py-0.5 text-2xs text-muted-foreground font-mono border border-border-strong">
              ESC
            </kbd>
            <Button
              variant="ghost"
              size="icon"
              onClick={onClose}
              className="size-7 text-muted-foreground hover:text-white hover:bg-hover"
              title="Close Settings (Esc)"
            >
              <MaterialIcon name="close" className="text-base" />
            </Button>
          </div>
        </DialogHeader>

      {/* Main Body: Tabs Sidebar + Content */}
      <div className="flex flex-col md:flex-row flex-1 min-h-0">
        {/* Sidebar Tabs */}
        <aside className="w-full md:w-48 border-b md:border-b-0 md:border-r border-border bg-background p-2 md:p-2.5 flex flex-row md:flex-col gap-1 overflow-x-auto md:overflow-y-auto shrink-0">
            <button
              onClick={() => setActiveTab('appearance')}
              className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors text-left cursor-pointer shrink-0 ${
                activeTab === 'appearance'
                  ? 'bg-primary text-white shadow-xs'
                  : 'text-muted-foreground hover:text-foreground hover:bg-elevated'
              }`}
            >
              <MaterialIcon name="palette" className="text-base" />
              <span>{t('settings.appearance', 'Appearance')}</span>
            </button>

            <button
              onClick={() => setActiveTab('certificates')}
              className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors text-left cursor-pointer shrink-0 ${
                activeTab === 'certificates'
                  ? 'bg-primary text-white shadow-xs'
                  : 'text-muted-foreground hover:text-foreground hover:bg-elevated'
              }`}
            >
              <MaterialIcon name="verified_user" className="text-base" />
              <span>SSL & Certificates</span>
            </button>

            <button
              onClick={() => setActiveTab('sessions')}
              className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors text-left cursor-pointer shrink-0 ${
                activeTab === 'sessions'
                  ? 'bg-primary text-white shadow-xs'
                  : 'text-muted-foreground hover:text-foreground hover:bg-elevated'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <MaterialIcon name="devices" className="text-base" />
                <span>{t('settings.sessions', 'Sessions')}</span>
              </span>
              {sessions.length > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-2xs font-mono font-semibold border ${
                    activeTab === 'sessions'
                      ? 'bg-white/20 border-white/30 text-white'
                      : 'bg-primary-hover/15 border-primary/30 text-primary-hover'
                  }`}
                >
                  {sessions.length}/3
                </span>
              )}
            </button>

            <button
              onClick={() => setActiveTab('users')}
              className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors text-left cursor-pointer shrink-0 ${
                activeTab === 'users'
                  ? 'bg-primary text-white shadow-xs'
                  : 'text-muted-foreground hover:text-foreground hover:bg-elevated'
              }`}
            >
              <MaterialIcon name="person" className="text-base" />
              <span>{t('settings.users', 'Users')}</span>
            </button>

            <button
              onClick={() => setActiveTab('about')}
              className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors text-left cursor-pointer shrink-0 ${
                activeTab === 'about'
                  ? 'bg-primary text-white shadow-xs'
                  : 'text-muted-foreground hover:text-foreground hover:bg-elevated'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <MaterialIcon name="info" className="text-base" />
                <span>{t('settings.version', 'Version')}</span>
              </span>
              {updateCheckInfo?.update_available && (
                <span
                  className={`flex items-center gap-1 rounded-full px-1.5 py-0.5 text-2xs font-semibold border ${
                    activeTab === 'about'
                      ? 'bg-white/20 border-white/35 text-white'
                      : 'bg-success/15 border-success/40 text-success'
                  }`}
                >
                  <span
                    className={`size-1.5 rounded-full animate-pulse ${
                      activeTab === 'about' ? 'bg-white' : 'bg-success'
                    }`}
                  />
                  <span>New</span>
                </span>
              )}
            </button>
        </aside>

        {/* Content View Area */}
        <main className="flex-1 overflow-y-auto p-6 md:p-8 bg-surface">
          <div className="max-w-3xl mx-auto space-y-8">
            {activeTab !== 'about' && updateCheckInfo?.update_available && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-success/10 border border-success/30 px-3.5 py-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <MaterialIcon name="auto_awesome" className="text-base text-success shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-success truncate">
                      Update Available: v{updateCheckInfo.latest_version.replace(/^v/i, '')}
                    </p>
                    <p className="text-2xs text-muted-foreground truncate">
                      Current version v{APP_VERSION.replace(/^v/i, '')} • New release is ready to download and install
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setActiveTab('about')}
                    className="px-2.5 py-1 rounded-md border border-success/30 bg-surface hover:bg-hover text-success text-label font-medium cursor-pointer"
                  >
                    View Details
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsUpdateModalOpen(true)}
                    className="px-2.5 py-1 rounded-md bg-success hover:bg-success/90 text-white text-label font-semibold cursor-pointer"
                  >
                    Update Now
                  </button>
                </div>
              </div>
            )}
            {/* TAB: APPEARANCE */}
            {activeTab === 'appearance' && (
              <div className="space-y-8 animate-fade-in">
                {/* 0. Shared Koda Color Themes (3 Dark + 3 Light) */}
                <div className="space-y-3 rounded-xl border border-border bg-background p-4">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground">
                      Koda Color Themes
                    </h3>
                    <p className="text-label text-muted-foreground mt-0.5">
                      Shared across Koda API, Koda DB, and Koda Term (6 dark, 4 light).
                    </p>
                  </div>
                  <ThemePicker
                    value={kodaThemeId}
                    onChange={(id) => {
                      setKodaThemeId(id);
                      const applied = applyKodaTheme(id);
                      handleSelectTheme(applied.mode);
                    }}
                  />
                </div>

                {/* 2. Language Selection Section */}
                <div className="p-5 rounded-2xl bg-background border border-border space-y-4">
                  <div>
                    <h3 className="text-xs font-bold text-foreground uppercase tracking-wider">
                      {t('settings.languageTitle', 'Language & Region')}
                    </h3>
                    <p className="text-label text-muted-foreground mt-0.5">
                      {t('settings.languageDesc', 'Select your preferred display language for Koda API application interface.')}
                    </p>
                  </div>

                  <div ref={langDropdownRef} className="relative max-w-md">
                    {(() => {
                      const activeLang =
                        SUPPORTED_LANGUAGES.find((l) => l.code === language) || SUPPORTED_LANGUAGES[0];
                      return (
                        <button
                          type="button"
                          data-testid="language-dropdown-btn"
                          aria-haspopup="listbox"
                          aria-expanded={showLangDropdown}
                          onClick={() => setShowLangDropdown((prev) => !prev)}
                          className="w-full flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-surface-alt hover:bg-elevated border border-border focus:border-primary text-xs text-foreground transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <MaterialIcon name="language" className="text-base text-muted-foreground shrink-0" />
                            <span className="font-semibold truncate">{activeLang.nativeName}</span>
                            <span className="text-label text-muted-foreground font-mono shrink-0">
                              {activeLang.name} ({activeLang.code.toUpperCase()})
                            </span>
                          </div>
                          <MaterialIcon name="expand_more" className={`text-lg text-muted-foreground shrink-0 transition-transform ${ showLangDropdown ? 'rotate-180' : '' }`} />
                        </button>
                      );
                    })()}

                    {showLangDropdown && (
                      <div
                        role="listbox"
                        className="absolute left-0 right-0 top-full mt-1.5 bg-elevated border border-border rounded-xl shadow-2xl z-50 py-1 max-h-60 overflow-y-auto animate-fade-in"
                      >
                        {SUPPORTED_LANGUAGES.map((lang) => {
                          const isSelected = language === lang.code;
                          return (
                            <button
                              key={lang.code}
                              type="button"
                              role="option"
                              aria-selected={isSelected}
                              onClick={() => {
                                handleSelectLanguage(lang.code);
                                setShowLangDropdown(false);
                              }}
                              className={`w-full flex items-center justify-between gap-2 px-3.5 py-2 text-xs text-left transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-primary/15 text-primary font-semibold'
                                  : 'text-foreground hover:bg-hover'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="truncate">{lang.nativeName}</span>
                                <span className="text-2xs text-muted-foreground font-mono shrink-0">
                                  {lang.name} ({lang.code.toUpperCase()})
                                </span>
                              </div>
                              {isSelected && (
                                <MaterialIcon name="check" className="text-icon-sm text-primary shrink-0" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {/* Timezone Section */}
                <div className="p-5 rounded-2xl bg-background border border-border space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-xs font-bold text-foreground uppercase tracking-wider">Timezone</h3>
                      <p className="text-label text-muted-foreground mt-0.5">
                        Your preferred timezone for displaying timestamps, activity logs, and workspace events.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleDetectTimezone}
                      className="px-2.5 py-1 text-label font-mono bg-elevated hover:bg-hover text-primary border border-primary/20 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5"
                      title="Detect timezone from browser"
                    >
                      <MaterialIcon name="my_location" className="text-sm" />
                      Auto Detect
                    </button>
                  </div>

                  {timezoneMessage && (
                    <div
                      className={`p-3 rounded-lg text-xs flex items-center gap-2 ${
                        timezoneMessage.type === 'success'
                          ? 'bg-success/10 text-success border border-success/20'
                          : 'bg-error/10 text-error border border-error/20'
                      }`}
                    >
                      <MaterialIcon name={timezoneMessage.type === 'success' ? 'check_circle' : 'error'} className="text-base" />
                      <span>{timezoneMessage.text}</span>
                    </div>
                  )}

                  <form onSubmit={handleSaveTimezone} className="flex gap-3">
                    <div className="relative flex-1">
                      <select
                        value={timezone}
                        onChange={(e) => setTimezone(e.target.value)}
                        className="w-full px-3.5 py-2 pr-9 rounded-xl bg-surface-alt border border-border focus:border-primary focus:ring-1 focus:ring-primary text-xs text-foreground outline-hidden cursor-pointer appearance-none"
                      >
                        {TIMEZONE_OPTIONS.map((tz) => (
                          <option key={tz.value} value={tz.value} className="bg-surface-alt text-foreground">
                            {tz.label}
                          </option>
                        ))}
                        {!TIMEZONE_OPTIONS.some((opt) => opt.value === timezone) && timezone && (
                          <option value={timezone} className="bg-surface-alt text-foreground">
                            {timezone} (Custom / System)
                          </option>
                        )}
                      </select>
                      <MaterialIcon name="expand_more" className="text-lg text-muted-foreground pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                    </div>
                    <button
                      type="submit"
                      disabled={isSavingTimezone || !timezone.trim() || (Boolean(user?.timezone) && timezone.trim() === user.timezone)}
                      className="px-4 py-2 bg-primary hover:bg-primary-hover text-white rounded-xl font-label-xs text-xs font-semibold disabled:opacity-50 transition-colors cursor-pointer shrink-0"
                    >
                      {isSavingTimezone ? 'Saving...' : 'Save Timezone'}
                    </button>
                  </form>
                </div>
              </div>
            )}

            {/* TAB: SESSIONS */}
            {activeTab === 'sessions' && (
              <div className="space-y-6 animate-fade-in">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-headline-sm text-lg font-bold text-foreground">
                      {t('settings.sessionsTitle', 'Active Sessions')}
                    </h2>
                    <p className="text-xs text-muted-foreground mt-1">
                      {t('settings.sessionsSubDesc', 'Manage logged in devices. Koda API enforces a maximum of 3 concurrent sessions per user.')}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={fetchSessions}
                      disabled={isLoadingSessions}
                      className="px-3 py-1.5 rounded-xl border border-border hover:bg-elevated text-muted-foreground hover:text-foreground text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                      title="Refresh Sessions"
                    >
                      <MaterialIcon name="refresh" className={`text-base ${isLoadingSessions ? 'animate-spin' : ''}`} />
                      <span>Refresh</span>
                    </button>

                    {sessions.filter((s) => !s.is_current).length > 0 && (
                      <button
                        onClick={handleRevokeAllOther}
                        disabled={isRevokingAll}
                        className="px-3.5 py-1.5 rounded-xl bg-error/10 hover:bg-error/20 text-error border border-error/20 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                      >
                        <MaterialIcon name="logout" className="text-base" />
                        <span>{isRevokingAll ? 'Signing out...' : t('settings.signOutAllOther', 'Sign Out All Other Devices')}</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Session Slots & Overview Card */}
                <div className="p-5 rounded-2xl bg-background border border-border space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-foreground uppercase tracking-wider">
                          {t('settings.activeSessionsCount', 'Active Sessions')}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-xs font-mono font-bold bg-primary/10 text-primary border border-primary/20">
                          {Math.min(sessions.length, 3)} / 3
                        </span>
                      </div>
                      <p className="text-label text-muted-foreground mt-1">
                        When you sign in on a 4th device, the oldest active session is automatically evicted.
                      </p>
                    </div>
                  </div>

                  {/* 3 Session Slot Visual Indicator */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2">
                    {[0, 1, 2].map((slotIdx) => {
                      const slotSession = sessions[slotIdx];
                      const isOccupied = !!slotSession;
                      const isCurrent = slotSession?.is_current;
                      return (
                        <div
                          key={slotIdx}
                          className={`p-2.5 rounded-xl border flex items-center gap-2 transition-all ${
                            isOccupied
                              ? isCurrent
                                ? 'bg-primary/10 border-primary/40 ring-1 ring-primary/20'
                                : 'bg-elevated border-border'
                              : 'bg-surface-alt/50 border-dashed border-border/60 opacity-60'
                          }`}
                        >
                          <div
                            className={`size-2.5 rounded-full shrink-0 ${
                              isOccupied
                                ? isCurrent
                                  ? 'bg-primary shadow-xs'
                                  : 'bg-success'
                                : 'bg-outline-variant'
                            }`}
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-label font-semibold text-foreground truncate">
                              {isOccupied ? slotSession.device_name || `Session ${slotIdx + 1}` : `Slot ${slotIdx + 1} Available`}
                            </p>
                            <p className="text-3xs font-mono text-muted-foreground truncate">
                              {isOccupied ? (isCurrent ? 'Current Session' : 'Active Session') : 'Unused'}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {sessionsError && (
                  <div className="p-3.5 rounded-xl text-xs bg-error/10 text-error border border-error/20 flex items-center gap-2">
                    <MaterialIcon name="error" className="text-lg" />
                    <span>{sessionsError}</span>
                  </div>
                )}

                {/* Sessions List */}
                <div className="space-y-3">
                  <h3 className="text-xs font-bold text-foreground uppercase tracking-wider px-1">
                    Connected Devices ({sessions.length})
                  </h3>

                  {isLoadingSessions && sessions.length === 0 ? (
                    <div className="p-8 rounded-2xl bg-background border border-border text-center space-y-2">
                      <div className="size-8 mx-auto border-2 border-primary border-t-transparent rounded-full animate-spin"></div>
                      <p className="text-xs text-muted-foreground">Loading active sessions...</p>
                    </div>
                  ) : sessions.length === 0 ? (
                    <div className="p-8 rounded-2xl bg-background border border-border text-center space-y-2">
                      <MaterialIcon name="devices" className="text-muted-foreground text-icon-2xl" />
                      <p className="text-xs text-muted-foreground">{t('settings.noSessions', 'No active sessions found')}</p>
                    </div>
                  ) : (
                    sessions.map((sess) => {
                      const isRevoking = revokingSessionId === sess.id;
                      const deviceLower = (sess.device_name || '').toLowerCase();
                      let deviceIcon = 'computer';
                      if (deviceLower.includes('mac') || deviceLower.includes('darwin') || deviceLower.includes('laptop')) {
                        deviceIcon = 'laptop_mac';
                      } else if (deviceLower.includes('windows')) {
                        deviceIcon = 'desktop_windows';
                      } else if (deviceLower.includes('linux')) {
                        deviceIcon = 'terminal';
                      } else if (deviceLower.includes('phone') || deviceLower.includes('android') || deviceLower.includes('ios') || deviceLower.includes('iphone')) {
                        deviceIcon = 'smartphone';
                      }

                      return (
                        <div
                          key={sess.id}
                          className={`p-4 rounded-2xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                            sess.is_current
                              ? 'bg-background border-primary/30 ring-1 ring-primary/20 shadow-xs'
                              : 'bg-background border-border hover:border-border-strong'
                          }`}
                        >
                          <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                            <div
                              className={`size-10 rounded-xl flex items-center justify-center shrink-0 ${
                                sess.is_current
                                  ? 'bg-primary/10 text-primary border border-primary/20'
                                  : 'bg-elevated text-muted-foreground border border-border'
                              }`}
                            >
                              <MaterialIcon name={deviceIcon} className="text-icon-lg" />
                            </div>

                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-label-xs text-xs font-bold text-foreground">
                                  {sess.device_name || 'Desktop Client'}
                                </span>
                                {sess.is_current && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-2xs font-bold bg-success/10 text-success border border-success/20">
                                    <MaterialIcon name="check_circle" className="text-xs" />
                                    {t('settings.currentDevice', 'Current Device')}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-3 text-label text-muted-foreground font-mono flex-wrap">
                                <span className="flex items-center gap-1">
                                  <MaterialIcon name="location_on" className="text-ui" />
                                  IP: {sess.ip_address || '-'}
                                </span>
                                {sess.last_active_at && (
                                  <span className="flex items-center gap-1">
                                    <MaterialIcon name="schedule" className="text-ui" />
                                    {t('settings.lastActive', 'Last Active')}:{' '}
                                    {new Date(sess.last_active_at).toLocaleString()}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          {!sess.is_current && (
                            <button
                              onClick={() => handleRevokeSession(sess.id)}
                              disabled={isRevoking}
                              className="px-3.5 py-1.5 rounded-xl border border-error/30 bg-error/5 hover:bg-error/15 text-error text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer self-end sm:self-center shrink-0 disabled:opacity-50"
                            >
                              <MaterialIcon name="logout" className="text-icon-sm" />
                              <span>{isRevoking ? 'Signing out...' : t('settings.signOutSession', 'Sign Out')}</span>
                            </button>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* TAB: USERS */}
            {activeTab === 'users' && (
              <div className="space-y-8 animate-fade-in">
                <div>
                  <h2 className="font-headline-sm text-lg font-bold text-foreground">User Profile & Account</h2>
                  <p className="text-xs text-muted-foreground mt-1">
                    Manage your account profile name, email address, and security credentials.
                  </p>
                </div>

                {/* 0. Subscription & Plan Section */}
                <div className="p-5 rounded-2xl bg-background border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <h3 className="text-xs font-bold text-foreground uppercase tracking-wider">Subscription Plan</h3>
                      {isProActive ? (
                        <span className="px-2 py-0.5 bg-success/15 text-success border border-success/30 text-2xs font-bold rounded">
                          PRO
                        </span>
                      ) : isProExpired ? (
                        <span className="px-2 py-0.5 bg-error/15 text-error border border-error/30 text-2xs font-bold rounded">
                          PRO EXPIRED
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 bg-hover text-muted-foreground border border-border text-2xs font-bold rounded">
                          FREE
                        </span>
                      )}
                    </div>
                    <p className="text-label text-muted-foreground">
                      {isProActive ? (
                        formattedSubscriptionEnd ? (
                          <>
                            Valid until <span className="font-semibold text-foreground">{formattedSubscriptionEnd}</span>
                            {daysRemaining !== null && (
                              <span> ({daysRemaining === 1 ? '1 day left' : `${daysRemaining} days left`})</span>
                            )}
                          </>
                        ) : (
                          'Your Pro subscription is currently active.'
                        )
                      ) : isProExpired ? (
                        formattedSubscriptionEnd ? (
                          <>
                            Expired on <span className="font-semibold text-error">{formattedSubscriptionEnd}</span>. Renew to restore Pro access.
                          </>
                        ) : (
                          'Your Pro subscription has expired. Renew to restore Pro access.'
                        )
                      ) : (
                        'You are on the Free plan. Upgrade to unlock Pro features.'
                      )}
                    </p>
                  </div>

                  {onUpgradeToPro && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onUpgradeToPro();
                      }}
                      className={`px-4 py-2 rounded-xl font-label-xs text-xs font-semibold transition-colors cursor-pointer shrink-0 flex items-center gap-1.5 ${
                        isProExpired
                          ? 'bg-error hover:bg-error/90 text-white'
                          : 'bg-primary hover:bg-primary-hover text-white'
                      }`}
                    >
                      <MaterialIcon name="workspace_premium" className="text-icon-sm" />
                      <span>
                        {isProActive ? 'Extend Pro' : isProExpired ? 'Renew Pro' : 'Upgrade to Pro'}
                      </span>
                    </button>
                  )}
                </div>

                {/* 1. Name Profile Section */}
                <div className="p-5 rounded-2xl bg-background border border-border space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-xs font-bold text-foreground uppercase tracking-wider">Display Name</h3>
                      <p className="text-label text-muted-foreground mt-0.5">
                        Your public name visible to workspace team members.
                      </p>
                    </div>
                  </div>

                  {nameMessage && (
                    <div
                      className={`p-3 rounded-lg text-xs flex items-center gap-2 ${
                        nameMessage.type === 'success'
                          ? 'bg-success/10 text-success border border-success/20'
                          : 'bg-error/10 text-error border border-error/20'
                      }`}
                    >
                      <MaterialIcon name={nameMessage.type === 'success' ? 'check_circle' : 'error'} className="text-base" />
                      <span>{nameMessage.text}</span>
                    </div>
                  )}

                  <form onSubmit={handleSaveName} className="flex gap-3">
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Enter your full name"
                      className="flex-1 px-3.5 py-2 rounded-xl bg-surface-alt border border-border focus:border-primary focus:ring-1 focus:ring-primary text-xs text-foreground outline-hidden"
                    />
                    <button
                      type="submit"
                      disabled={isSavingName || !name.trim() || name.trim() === user?.name}
                      className="px-4 py-2 bg-primary hover:bg-primary-hover text-white rounded-xl font-label-xs text-xs font-semibold disabled:opacity-50 transition-colors cursor-pointer shrink-0"
                    >
                      {isSavingName ? 'Saving...' : 'Save Name'}
                    </button>
                  </form>
                </div>

                {/* 2. Email Section with OTP Change Workflow */}
                <div className="p-5 rounded-2xl bg-background border border-border space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-xs font-bold text-foreground uppercase tracking-wider">Email Address</h3>
                      <p className="text-label text-muted-foreground mt-0.5">
                        The primary email address associated with your Koda API account.
                      </p>
                    </div>
                    {user?.email_verified ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-2xs font-medium bg-success/10 text-success border border-success/20">
                        <MaterialIcon name="verified" className="text-xs" />
                        Verified
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-2xs font-medium bg-warning/10 text-warning border border-warning/20">
                        <MaterialIcon name="warning" className="text-xs" />
                        Unverified
                      </span>
                    )}
                  </div>

                  {emailMessage && (
                    <div
                      className={`p-3 rounded-lg text-xs flex items-center gap-2 ${
                        emailMessage.type === 'success'
                          ? 'bg-success/10 text-success border border-success/20'
                          : 'bg-error/10 text-error border border-error/20'
                      }`}
                    >
                      <MaterialIcon name={emailMessage.type === 'success' ? 'check_circle' : 'error'} className="text-base" />
                      <span>{emailMessage.text}</span>
                    </div>
                  )}

                  {/* Readonly current email + Edit button */}
                  <div className="flex gap-3">
                    <input
                      type="email"
                      disabled
                      value={user?.email || ''}
                      className="flex-1 px-3.5 py-2 rounded-xl bg-hover/50 border border-border/60 text-xs text-muted-foreground cursor-not-allowed opacity-75"
                    />
                    {!isEditingEmail && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsEditingEmail(true);
                          setEmailMessage(null);
                        }}
                        className="px-4 py-2 bg-elevated hover:bg-hover text-foreground border border-border rounded-xl font-label-xs text-xs font-semibold transition-colors cursor-pointer shrink-0"
                      >
                        Change Email
                      </button>
                    )}
                  </div>

                  {/* Step 1: Input New Email & Request OTP */}
                  {isEditingEmail && !otpSent && (
                    <form onSubmit={handleRequestOtp} className="pt-2 border-t border-border/60 space-y-3">
                      <div className="flex items-center justify-between">
                        <label className="text-label font-medium text-foreground">Enter New Email Address</label>
                        <button
                          type="button"
                          onClick={() => {
                            setIsEditingEmail(false);
                            setNewEmail('');
                            setEmailMessage(null);
                          }}
                          className="text-label text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                      <div className="flex gap-3">
                        <input
                          type="email"
                          required
                          value={newEmail}
                          onChange={(e) => setNewEmail(e.target.value)}
                          placeholder="new.email@example.com"
                          className="flex-1 px-3.5 py-2 rounded-xl bg-surface-alt border border-border focus:border-primary focus:ring-1 focus:ring-primary text-xs text-foreground outline-hidden"
                        />
                        <button
                          type="submit"
                          disabled={isSendingOtp || !newEmail.trim()}
                          className="px-4 py-2 bg-primary hover:bg-primary-hover text-white rounded-xl font-label-xs text-xs font-semibold disabled:opacity-50 transition-colors cursor-pointer shrink-0"
                        >
                          {isSendingOtp ? 'Sending Code...' : 'Send Verification OTP'}
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Step 2: OTP Verification */}
                  {isEditingEmail && otpSent && (
                    <form onSubmit={handleVerifyEmail} className="pt-2 border-t border-border/60 space-y-3">
                      <div className="flex items-center justify-between">
                        <label className="text-label font-medium text-foreground">
                          Enter 6-Digit OTP Code sent to <strong className="text-primary">{newEmail}</strong>
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setOtpSent(false);
                            setOtpCode('');
                            setEmailMessage(null);
                          }}
                          className="text-label text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          Change Email Address
                        </button>
                      </div>
                      <div className="flex gap-3">
                        <input
                          type="text"
                          required
                          maxLength={6}
                          value={otpCode}
                          onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                          placeholder="123456"
                          className="w-36 text-center font-mono tracking-widest text-sm px-3.5 py-2 rounded-xl bg-surface-alt border border-border focus:border-primary focus:ring-1 focus:ring-primary text-foreground outline-hidden"
                        />
                        <button
                          type="submit"
                          disabled={isVerifyingEmail || otpCode.length !== 6}
                          className="px-4 py-2 bg-success hover:bg-success text-white rounded-xl font-label-xs text-xs font-semibold disabled:opacity-50 transition-colors cursor-pointer shrink-0"
                        >
                          {isVerifyingEmail ? 'Verifying...' : 'Verify & Update Email'}
                        </button>
                      </div>
                    </form>
                  )}
                </div>

                {/* 3. Password Update Section */}
                <div className="p-5 rounded-2xl bg-background border border-border space-y-4">
                  <div>
                    <h3 className="text-xs font-bold text-foreground uppercase tracking-wider">Change Password</h3>
                    <p className="text-label text-muted-foreground mt-0.5">
                      Ensure your account uses a strong password of at least 6 characters.
                    </p>
                  </div>

                  {passwordMessage && (
                    <div
                      className={`p-3 rounded-lg text-xs flex items-center gap-2 ${
                        passwordMessage.type === 'success'
                          ? 'bg-success/10 text-success border border-success/20'
                          : 'bg-error/10 text-error border border-error/20'
                      }`}
                    >
                      <MaterialIcon name={passwordMessage.type === 'success' ? 'check_circle' : 'error'} className="text-base" />
                      <span>{passwordMessage.text}</span>
                    </div>
                  )}

                  <form onSubmit={handleUpdatePassword} className="space-y-3">
                    {/* Old Password */}
                    <div>
                      <label className="text-label font-medium text-muted-foreground block mb-1">
                        Current Password
                      </label>
                      <div className="relative">
                        <input
                          type={showOldPass ? 'text' : 'password'}
                          required
                          value={oldPassword}
                          onChange={(e) => setOldPassword(e.target.value)}
                          placeholder="••••••••"
                          className="w-full px-3.5 py-2 pr-10 rounded-xl bg-surface-alt border border-border focus:border-primary focus:ring-1 focus:ring-primary text-xs text-foreground outline-hidden"
                        />
                        <button
                          type="button"
                          onClick={() => setShowOldPass(!showOldPass)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          <MaterialIcon name={showOldPass ? 'visibility_off' : 'visibility'} className="text-base" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {/* New Password */}
                      <div>
                        <label className="text-label font-medium text-muted-foreground block mb-1">
                          New Password
                        </label>
                        <div className="relative">
                          <input
                            type={showNewPass ? 'text' : 'password'}
                            required
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder="••••••••"
                            className="w-full px-3.5 py-2 pr-10 rounded-xl bg-surface-alt border border-border focus:border-primary focus:ring-1 focus:ring-primary text-xs text-foreground outline-hidden"
                          />
                          <button
                            type="button"
                            onClick={() => setShowNewPass(!showNewPass)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                          >
                            <MaterialIcon name={showNewPass ? 'visibility_off' : 'visibility'} className="text-base" />
                          </button>
                        </div>
                      </div>

                      {/* Confirm New Password */}
                      <div>
                        <label className="text-label font-medium text-muted-foreground block mb-1">
                          Confirm New Password
                        </label>
                        <div className="relative">
                          <input
                            type={showConfirmPass ? 'text' : 'password'}
                            required
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            placeholder="••••••••"
                            className="w-full px-3.5 py-2 pr-10 rounded-xl bg-surface-alt border border-border focus:border-primary focus:ring-1 focus:ring-primary text-xs text-foreground outline-hidden"
                          />
                          <button
                            type="button"
                            onClick={() => setShowConfirmPass(!showConfirmPass)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                          >
                            <MaterialIcon name={showConfirmPass ? 'visibility_off' : 'visibility'} className="text-base" />
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="pt-2 flex justify-end">
                      <button
                        type="submit"
                        disabled={isUpdatingPassword || !oldPassword || !newPassword || !confirmPassword}
                        className="px-4 py-2 bg-primary hover:bg-primary-hover text-white rounded-xl font-label-xs text-xs font-semibold disabled:opacity-50 transition-colors cursor-pointer"
                      >
                        {isUpdatingPassword ? 'Updating Password...' : 'Update Password'}
                      </button>
                    </div>
                  </form>
                </div>

                <AccountSecurityPanel user={propUser} onUserUpdated={onUserUpdated} />
              </div>
            )}

            {/* TAB: CERTIFICATES */}
            {activeTab === 'certificates' && <CertificatesSettingsTab />}

            {/* TAB: ABOUT */}
            {activeTab === 'about' && (
              <div className="space-y-6 animate-fade-in">
                <div>
                  <h2 className="font-headline-sm text-lg font-bold text-foreground">About Koda API</h2>
                  <p className="text-xs text-muted-foreground mt-1">
                    Application information, version details, and release notes.
                  </p>
                </div>

                {/* Main Software Card */}
                <div className="p-6 rounded-2xl bg-background border border-border flex flex-col sm:flex-row items-start sm:items-center gap-5">
                  <div className="size-16 rounded-2xl bg-elevated border border-border flex items-center justify-center p-2 shrink-0 shadow-sm">
                    <img src={logoImg} alt="Koda API Logo" className="size-12 object-contain" />
                  </div>

                  <div className="space-y-1.5 flex-1">
                    <div className="flex items-center gap-2.5">
                      <h3 className="font-headline-sm text-base font-bold text-foreground">Koda API Desktop</h3>
                      <span className="px-2 py-0.5 rounded-full text-2xs font-mono font-semibold bg-primary/10 text-primary border border-primary/20">
                        v{APP_VERSION}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-2xs font-mono bg-success/10 text-success border border-success/20">
                        Stable Release
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Next-generation local-first API client, secure collaborative workspaces, and zero-trust microservice orchestration tool.
                    </p>
                  </div>
                </div>

                {/* App Information Card */}
                <div className="p-5 rounded-2xl bg-background border border-border space-y-3">
                  <h3 className="text-xs font-bold text-foreground uppercase tracking-wider">
                    Application Details
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="p-3 rounded-xl bg-surface-alt border border-border/60">
                      <span className="text-muted-foreground text-label block">Client Version</span>
                      <span className="font-mono text-foreground font-semibold">{APP_VERSION}</span>
                    </div>
                    <div className="p-3 rounded-xl bg-surface-alt border border-border/60">
                      <span className="text-muted-foreground text-label block">Update Channel</span>
                      <span className="text-foreground font-semibold">Stable</span>
                    </div>
                  </div>
                </div>

                {/* Software Update Card (matches koda-db Version panel) */}
                <div className="p-5 rounded-2xl bg-background border border-border space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`p-2 rounded-xl border ${
                          updateCheckInfo?.update_available
                            ? 'bg-success/15 border-success/30 text-success'
                            : 'bg-primary/15 border-primary/30 text-primary'
                        }`}
                      >
                        <MaterialIcon name="auto_awesome" className="text-base" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-xs font-bold text-foreground uppercase tracking-wider">
                            Update Status
                          </h3>
                          {isCheckingUpdate ? (
                            <span className="px-2 py-0.5 rounded-full text-2xs font-semibold bg-primary/15 text-primary border border-primary/30">
                              Checking...
                            </span>
                          ) : updateCheckInfo?.update_available ? (
                            <span className="px-2 py-0.5 rounded-full text-2xs font-semibold bg-success/15 text-success border border-success/30">
                              New Update Available
                            </span>
                          ) : updateCheckInfo ? (
                            <span className="px-2 py-0.5 rounded-full text-2xs font-semibold bg-success/10 text-success border border-success/25">
                              Up to Date
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-2xs font-semibold bg-elevated text-muted-foreground border border-border">
                              Not Checked
                            </span>
                          )}
                        </div>
                        {lastCheckedAt && (
                          <p className="text-2xs text-muted-foreground font-mono mt-0.5">
                            Last checked: {lastCheckedAt}
                          </p>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isCheckingUpdate || isDownloadingUpdate || isInstallingUpdate}
                      onClick={async () => {
                        setIsCheckingUpdate(true);
                        setUpdateCheckError(null);
                        try {
                          const info = await CheckForUpdate();
                          setUpdateCheckInfo(info);
                          setLastCheckedAt(new Date().toLocaleTimeString());
                        } catch (err: any) {
                          setUpdateCheckError(err?.message || 'Failed to check for updates');
                        } finally {
                          setIsCheckingUpdate(false);
                        }
                      }}
                      className="px-3.5 py-2 rounded-xl bg-elevated hover:bg-hover border border-border text-foreground text-xs font-semibold disabled:opacity-50 transition-colors cursor-pointer flex items-center gap-1.5 shrink-0"
                    >
                      <MaterialIcon name={isCheckingUpdate ? 'progress_activity' : 'refresh'} className={`text-base ${isCheckingUpdate ? 'animate-spin' : ''}`} />
                      <span>{isCheckingUpdate ? 'Checking...' : 'Check for Updates'}</span>
                    </button>
                  </div>

                  {/* Current vs Latest Version */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="p-3 rounded-xl bg-surface-alt border border-border/60">
                      <span className="text-2xs text-muted-foreground uppercase tracking-wider block">
                        Current Version
                      </span>
                      <span className="text-sm font-mono font-semibold text-foreground mt-0.5 block">
                        v{APP_VERSION.replace(/^v/i, '')}
                      </span>
                    </div>
                    <div className="p-3 rounded-xl bg-surface-alt border border-border/60">
                      <span
                        className={`text-2xs uppercase tracking-wider block ${
                          updateCheckInfo?.update_available ? 'text-success' : 'text-muted-foreground'
                        }`}
                      >
                        Latest Version
                      </span>
                      <span
                        className={`text-sm font-mono font-bold mt-0.5 block ${
                          updateCheckInfo?.update_available ? 'text-success' : 'text-foreground'
                        }`}
                      >
                        {updateCheckInfo?.latest_version
                          ? `v${updateCheckInfo.latest_version.replace(/^v/i, '')}`
                          : `v${APP_VERSION.replace(/^v/i, '')}`}
                      </span>
                    </div>
                  </div>
                </div>

                {/* New Version Details & In-App Updater */}
                {updateCheckInfo?.update_available && (
                  <div className="p-5 rounded-2xl bg-success/10 border border-success/30 space-y-3.5">
                    <div>
                      <h4 className="text-xs font-bold text-success">
                        {updateCheckInfo.title || `Koda API v${updateCheckInfo.latest_version.replace(/^v/i, '')}`}
                      </h4>
                      <div className="flex flex-wrap items-center gap-2 text-2xs text-muted-foreground font-mono mt-1">
                        {updateCheckInfo.released_at && (
                          <span>Published {new Date(updateCheckInfo.released_at).toLocaleDateString()}</span>
                        )}
                        {updateCheckInfo.file_name && (
                          <>
                            <span>•</span>
                            <span>{updateCheckInfo.file_name}</span>
                          </>
                        )}
                        {updateCheckInfo.file_size_bytes > 0 && (
                          <>
                            <span>•</span>
                            <span>{formatBytes(updateCheckInfo.file_size_bytes)}</span>
                          </>
                        )}
                      </div>
                    </div>

                    {(isDownloadingUpdate || isReadyToInstall || isInstallingUpdate) && (
                      <div className="p-3 rounded-lg bg-surface-alt border border-border space-y-2">
                        <div className="flex items-center justify-between text-label">
                          <span className="font-semibold text-foreground">
                            {isInstallingUpdate
                              ? 'Launching installer & restarting...'
                              : isReadyToInstall
                                ? 'Download complete! Ready to install.'
                                : 'Downloading update in app...'}
                          </span>
                          <span className="font-mono font-semibold text-foreground">
                            {Math.round(updateProgress.percent || 0)}%
                          </span>
                        </div>
                        <div className="h-2 w-full bg-background rounded-full overflow-hidden border border-border">
                          <div
                            className="h-full bg-primary rounded-full transition-all duration-200"
                            style={{ width: `${Math.max(5, Math.min(100, updateProgress.percent || 0))}%` }}
                          />
                        </div>
                        {updateProgress.downloaded > 0 && (
                          <div className="text-2xs text-muted-foreground font-mono">
                            {formatBytes(updateProgress.downloaded)} of{' '}
                            {formatBytes(updateProgress.total || updateCheckInfo.file_size_bytes)}
                          </div>
                        )}
                      </div>
                    )}

                    {updateCheckInfo.changelog && (
                      <div className="max-h-40 overflow-y-auto rounded-lg bg-surface-alt border border-border p-3 text-label text-foreground whitespace-pre-wrap leading-relaxed select-text">
                        {updateCheckInfo.changelog}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-end gap-2">
                      {isReadyToInstall ? (
                        <button
                          type="button"
                          disabled={isInstallingUpdate}
                          onClick={async () => {
                            setIsInstallingUpdate(true);
                            try {
                              await ApplyUpdate(stagedUpdatePath || '');
                            } catch (err: any) {
                              setIsInstallingUpdate(false);
                              setUpdateCheckError(err?.message || 'Failed to execute update installer');
                            }
                          }}
                          className="px-3.5 py-1.5 rounded-lg bg-success hover:bg-success/90 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                        >
                          {isInstallingUpdate ? 'Applying...' : 'Install & Restart'}
                        </button>
                      ) : isDownloadingUpdate ? (
                        <button
                          type="button"
                          disabled
                          className="px-3.5 py-1.5 rounded-lg bg-primary/60 text-white/80 text-xs font-semibold cursor-not-allowed"
                        >
                          Downloading... ({Math.round(updateProgress.percent || 0)}%)
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={async () => {
                            setIsDownloadingUpdate(true);
                            setIsReadyToInstall(false);
                            setUpdateCheckError(null);
                            try {
                              const destPath = await DownloadAndStage(updateCheckInfo);
                              setStagedUpdatePath(destPath);
                              setIsDownloadingUpdate(false);
                              setIsReadyToInstall(true);
                            } catch (err: any) {
                              setIsDownloadingUpdate(false);
                              setUpdateCheckError(err?.message || 'Failed to download update');
                            }
                          }}
                          className="px-3.5 py-1.5 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-semibold cursor-pointer"
                        >
                          {t('settings.about.downloadUpdate', 'Download Update')}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {updateCheckError && (
                  <div className="p-3 rounded-xl bg-error/10 border border-error/25 text-error text-xs">
                    {updateCheckError}
                  </div>
                )}

                {/* Startup Update Check Preference */}
                <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-background border border-border">
                  <div>
                    <h4 className="text-xs font-semibold text-foreground">
                      Check for updates automatically on startup
                    </h4>
                    <p className="text-label text-muted-foreground mt-0.5 leading-relaxed">
                      When enabled, Koda API automatically checks for a newer version when opened and displays an update prompt modal if one is found.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !checkUpdatesOnStartup;
                      setCheckUpdatesOnStartup(next);
                      try {
                        localStorage.setItem('koda_api_check_updates_startup', next ? 'true' : 'false');
                        window.dispatchEvent(new Event('koda-api:update-prefs-changed'));
                      } catch {
                        // ignore storage errors
                      }
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer shrink-0 ${
                      checkUpdatesOnStartup
                        ? 'bg-success/20 border-success text-success'
                        : 'bg-elevated border-border text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {checkUpdatesOnStartup ? 'Enabled' : 'Disabled'}
                  </button>
                </div>

                {/* Periodic Update Check Preference */}
                <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-background border border-border">
                  <div>
                    <h4 className="text-xs font-semibold text-foreground">
                      Check for updates periodically (every 10 minutes)
                    </h4>
                    <p className="text-label text-muted-foreground mt-0.5 leading-relaxed">
                      When enabled, Koda API checks for a newer version every 10 minutes while the app is open.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !checkUpdatesPeriodically;
                      setCheckUpdatesPeriodically(next);
                      try {
                        localStorage.setItem('koda_api_check_updates_periodic', next ? 'true' : 'false');
                        window.dispatchEvent(new Event('koda-api:update-prefs-changed'));
                      } catch {
                        // ignore storage errors
                      }
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer shrink-0 ${
                      checkUpdatesPeriodically
                        ? 'bg-success/20 border-success text-success'
                        : 'bg-elevated border-border text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {checkUpdatesPeriodically ? 'Enabled' : 'Disabled'}
                  </button>
                </div>

                {/* Cryptography & Security Card */}
                <div className="p-5 rounded-2xl bg-background border border-border space-y-2">
                  <div className="flex items-center gap-2">
                    <MaterialIcon name="enhanced_encryption" className="text-primary text-lg" />
                    <h3 className="text-xs font-bold text-foreground uppercase tracking-wider">
                      Security & Privacy
                    </h3>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Koda API utilizes zero-knowledge end-to-end data encryption. Your workspace keys and requests are encrypted on your local machine and never transmitted in plaintext.
                  </p>
                </div>

                {/* Footer Copyright */}
                <div className="pt-4 text-center text-label font-mono text-muted-foreground/70">
                  © 2026 Koda (kodahq.cloud). All rights reserved.
                </div>
              </div>
            )}
          </div>
        </main>
      </div>
      </Dialog>
      <UpdateModal
        isOpen={isUpdateModalOpen}
        updateInfo={updateCheckInfo}
        onClose={() => setIsUpdateModalOpen(false)}
      />
      <Dialog
        open={Boolean(pendingSessionConfirm)}
        onClose={() => {
          if (!revokingSessionId && !isRevokingAll) setPendingSessionConfirm(null);
        }}
        closeOnBackdrop={!revokingSessionId && !isRevokingAll}
        closeOnEscape={!revokingSessionId && !isRevokingAll}
        overlayClassName="z-[120] bg-black/70 backdrop-blur-xs"
        className="w-full max-w-sm bg-surface border-border-strong rounded-xl shadow-2xl"
      >
        <DialogHeader className="px-5 py-3.5 bg-background border-border">
          <div className="flex items-center gap-2.5">
            <div className="size-8 rounded-lg bg-destructive/15 border border-destructive/30 text-destructive flex items-center justify-center shrink-0">
              <MaterialIcon name="logout" className="text-lg" />
            </div>
            <DialogTitle className="text-sm font-semibold text-foreground">
              {pendingSessionConfirm?.type === 'all'
                ? t('settings.signOutAllOther', 'Sign Out All Other Devices')
                : t('settings.signOutSession', 'Sign Out Session')}
            </DialogTitle>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setPendingSessionConfirm(null)}
            disabled={Boolean(revokingSessionId) || isRevokingAll}
            className="size-7 text-muted-foreground hover:text-foreground"
            aria-label="Close"
          >
            <MaterialIcon name="close" className="text-lg" />
          </Button>
        </DialogHeader>
        <DialogBody className="p-5">
          <p className="text-xs text-muted-foreground leading-relaxed m-0">
            {pendingSessionConfirm?.type === 'all'
              ? t('settings.confirmSignOutAllOther', 'Are you sure you want to sign out all other devices?')
              : t('settings.confirmSignOutSession', 'Are you sure you want to sign out this session?')}
          </p>
        </DialogBody>
        <DialogFooter className="px-5 py-3 bg-background border-border gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPendingSessionConfirm(null)}
            disabled={Boolean(revokingSessionId) || isRevokingAll}
          >
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button
            variant="destructive"
            size="sm"
            onClick={() => void handleConfirmSessionSignOut()}
            disabled={Boolean(revokingSessionId) || isRevokingAll}
          >
            {revokingSessionId || isRevokingAll
              ? t('common.loading', 'Signing out...')
              : t('settings.signOut', 'Sign Out')}
          </Button>
        </DialogFooter>
      </Dialog>
    </>
  );
};
