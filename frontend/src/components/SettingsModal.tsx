import React, { useState, useEffect, useRef } from 'react';
import { ThemeMode, getStoredTheme, applyTheme } from '../utils/theme';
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
} from '../../bindings/github.com/kodahq-cloud/api/app';
import * as domain from '../../bindings/github.com/kodahq-cloud/api/internal/domain/models';
import { UpdateModal } from './UpdateModal';
import logoImg from '../assets/images/logo.png';
import { APP_VERSION } from '../constants/headers';
import { useUserStore } from '../stores/userStore';
import { CertificatesSettingsTab } from './CertificatesSettingsTab';
import { AccountSecurityPanel } from './AccountSecurityPanel';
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
  const isProActive = Boolean(user) && !user.is_guest && isUserProActive(user);
  const isProExpired = Boolean(user) && !user.is_guest && isUserExpired(user);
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
  const [activeTab, setActiveTab] = useState<SettingsTabType>(
    user?.is_guest && (initialTab === 'users' || initialTab === 'sessions')
      ? 'appearance'
      : initialTab
  );
  const [currentTheme, setCurrentTheme] = useState<ThemeMode>(getStoredTheme());
  const [isFullscreen, setIsFullscreen] = useState(true);
  const [showLangDropdown, setShowLangDropdown] = useState(false);
  const langDropdownRef = useRef<HTMLDivElement>(null);
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [updateCheckInfo, setUpdateCheckInfo] = useState<domain.UpdateInfo | null>(null);
  const [updateCheckError, setUpdateCheckError] = useState<string | null>(null);
  const [isUpdateModalOpen, setIsUpdateModalOpen] = useState(false);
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
      fetchSessions();
    }
  }, [isOpen, initialTab, user]);

  useEffect(() => {
    if (isOpen && activeTab === 'sessions') {
      fetchSessions();
    }
  }, [isOpen, activeTab]);

  // Handle ESC key to close
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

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

  const handleRevokeSession = async (sessionId: string) => {
    if (!window.confirm(t('settings.confirmSignOutSession', 'Are you sure you want to sign out this session?'))) {
      return;
    }
    setRevokingSessionId(sessionId);
    try {
      if (typeof RevokeSession === 'function') {
        await RevokeSession(sessionId);
        await fetchSessions();
      }
    } catch (err: any) {
      alert(err?.message || 'Failed to sign out session.');
    } finally {
      setRevokingSessionId(null);
    }
  };

  const handleRevokeAllOther = async () => {
    if (!window.confirm(t('settings.confirmSignOutAllOther', 'Are you sure you want to sign out all other devices?'))) {
      return;
    }
    setIsRevokingAll(true);
    try {
      if (typeof RevokeAllOtherSessions === 'function') {
        await RevokeAllOtherSessions();
        await fetchSessions();
      }
    } catch (err: any) {
      alert(err?.message || 'Failed to sign out all other devices.');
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
    <div
      className={`fixed inset-x-0 bottom-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs select-none animate-fade-in ${
        isFullscreen ? 'top-0 p-0' : 'top-0 p-4'
      }`}
      onClick={onClose}
    >
      <div
        className={`bg-background text-on-surface overflow-hidden flex flex-col ${
          isFullscreen
            ? 'w-full h-full rounded-none border-0'
            : 'w-[90vw] max-w-5xl h-[80vh] max-h-[80vh] rounded-2xl border border-outline-variant shadow-2xl animate-scale-up'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
      {/* Top Navigation Bar */}
      <header className="h-14 border-b border-outline-variant bg-surface-container-low px-6 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-surface-container border border-outline-variant flex items-center justify-center shadow-xs">
            <img src={logoImg} alt="Koda API" className="w-5 h-5 object-contain" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-headline-sm text-sm font-bold text-on-surface">{t('settings.title', 'Settings')}</h1>
              <span className="text-[11px] text-on-surface-variant font-mono">/</span>
              <span className="text-xs text-primary font-medium capitalize">{activeTab}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="hidden sm:inline-block text-[11px] text-on-surface-variant font-mono bg-surface-container px-2 py-0.5 rounded border border-outline-variant mr-1">
            {t('common.escToClose', 'ESC to close')}
          </span>
          <button
            type="button"
            onClick={() => setIsFullscreen((prev) => !prev)}
            className="w-8 h-8 rounded-lg border border-outline-variant hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface transition-colors flex items-center justify-center cursor-pointer"
            title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
            aria-label={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
          >
            <span className="material-symbols-outlined text-[18px]">
              {isFullscreen ? 'fullscreen_exit' : 'fullscreen'}
            </span>
          </button>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-lg border border-outline-variant hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface transition-colors flex items-center justify-center cursor-pointer"
            title="Close Settings (Esc)"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>
      </header>

      {/* Main Body: Fullscreen Split Layout */}
      <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
        {/* Sidebar Tabs */}
        <aside className="w-full md:w-64 border-b md:border-b-0 md:border-r border-outline-variant bg-surface-container-low p-2 md:p-4 flex flex-row md:flex-col justify-between overflow-x-auto md:overflow-y-auto shrink-0">
          <div className="flex flex-row md:flex-col gap-1.5 md:space-y-1.5">
            <div className="hidden md:block px-3 py-1 mb-2 text-[10px] font-mono uppercase tracking-wider text-on-surface-variant font-semibold">
              Preferences
            </div>

            <button
              onClick={() => setActiveTab('appearance')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl font-label-xs text-xs transition-all cursor-pointer text-left ${
                activeTab === 'appearance'
                  ? 'bg-primary/10 text-primary font-semibold border border-primary/20 shadow-xs'
                  : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
              }`}
            >
              <span className="material-symbols-outlined text-[19px]">palette</span>
              <div>
                <div className="font-medium leading-tight">{t('settings.appearance', 'Appearance')}</div>
                <div className="text-[10px] opacity-70">{t('settings.appearanceDesc', 'Theme, Display & Language')}</div>
              </div>
            </button>

            <button
              onClick={() => setActiveTab('certificates')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl font-label-xs text-xs transition-all cursor-pointer text-left ${
                activeTab === 'certificates'
                  ? 'bg-primary/10 text-primary font-semibold border border-primary/20 shadow-xs'
                  : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
              }`}
            >
              <span className="material-symbols-outlined text-[19px]">verified_user</span>
              <div>
                <div className="font-medium leading-tight">SSL & Certificates</div>
                <div className="text-[10px] opacity-70">mTLS, Custom CA & Verify</div>
              </div>
            </button>

            {!user?.is_guest && (
              <button
                onClick={() => setActiveTab('sessions')}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl font-label-xs text-xs transition-all cursor-pointer text-left ${
                  activeTab === 'sessions'
                    ? 'bg-primary/10 text-primary font-semibold border border-primary/20 shadow-xs'
                    : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
                }`}
              >
                <span className="material-symbols-outlined text-[19px]">devices</span>
                <div>
                  <div className="font-medium leading-tight flex items-center gap-2">
                    <span>{t('settings.sessions', 'Sessions')}</span>
                    {sessions.length > 0 && (
                      <span className="px-1.5 py-0.2 rounded-full text-[9px] font-mono bg-primary/20 text-primary font-bold">
                        {sessions.length}/3
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] opacity-70">{t('settings.sessionsDesc', 'Active Devices & Sessions')}</div>
                </div>
              </button>
            )}

            {!user?.is_guest && (
              <button
                onClick={() => setActiveTab('users')}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl font-label-xs text-xs transition-all cursor-pointer text-left ${
                  activeTab === 'users'
                    ? 'bg-primary/10 text-primary font-semibold border border-primary/20 shadow-xs'
                    : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
                }`}
              >
                <span className="material-symbols-outlined text-[19px]">person</span>
                <div>
                  <div className="font-medium leading-tight">{t('settings.users', 'Users')}</div>
                  <div className="text-[10px] opacity-70">{t('settings.usersDesc', 'Profile, Email & Password')}</div>
                </div>
              </button>
            )}

            <div className="px-3 py-1 pt-4 mb-2 text-[10px] font-mono uppercase tracking-wider text-on-surface-variant font-semibold">
              System
            </div>

            <button
              onClick={() => setActiveTab('about')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl font-label-xs text-xs transition-all cursor-pointer text-left ${
                activeTab === 'about'
                  ? 'bg-primary/10 text-primary font-semibold border border-primary/20 shadow-xs'
                  : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
              }`}
            >
              <span className="material-symbols-outlined text-[19px]">info</span>
              <div>
                <div className="font-medium leading-tight">{t('settings.about', 'About')}</div>
                <div className="text-[10px] opacity-70">{t('settings.aboutDesc', 'Koda API Info & Stack')}</div>
              </div>
            </button>
          </div>
        </aside>

        {/* Content View Area */}
        <main className="flex-1 overflow-y-auto p-8 bg-surface-container-lowest">
          <div className="max-w-3xl mx-auto space-y-8">
            {/* TAB: APPEARANCE */}
            {activeTab === 'appearance' && (
              <div className="space-y-8 animate-fade-in">
                {/* 1. Theme Selection */}
                <div className="space-y-4">
                  <div>
                    <h2 className="font-headline-sm text-lg font-bold text-on-surface">
                      {t('settings.themeTitle', 'Appearance & Theme')}
                    </h2>
                    <p className="text-xs text-on-surface-variant mt-1">
                      {t('settings.themeDesc', 'Customize the visual look and theme mode of Koda API.')}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    {/* Light Theme Card */}
                    <div
                      onClick={() => handleSelectTheme('light')}
                      className={`cursor-pointer rounded-xl border p-4 transition-all flex flex-col gap-3 ${
                        currentTheme === 'light'
                          ? 'border-primary bg-primary/5 ring-2 ring-primary/20 shadow-sm'
                          : 'border-outline-variant hover:border-outline bg-surface-container hover:bg-surface-container-high'
                      }`}
                    >
                      <div className="h-24 rounded-lg bg-[#eeeff2] border border-[#cdd2d9] p-2 flex flex-col justify-between overflow-hidden shadow-inner">
                        <div className="flex items-center justify-between border-b border-[#dadee3] pb-1">
                          <div className="w-12 h-2 rounded bg-[#d8dbe1]"></div>
                          <div className="w-3 h-3 rounded-full bg-primary"></div>
                        </div>
                        <div className="flex gap-1.5">
                          <div className="w-1/3 h-10 rounded bg-[#ebecf0]"></div>
                          <div className="w-2/3 h-10 rounded bg-[#f7f8fa] border border-[#dadee3]"></div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="material-symbols-outlined text-[18px] text-amber-500">light_mode</span>
                          <span className="font-label-xs text-xs font-semibold text-on-surface">{t('settings.light', 'Light')}</span>
                        </div>
                        {currentTheme === 'light' && (
                          <span className="material-symbols-outlined text-primary text-[18px]">check_circle</span>
                        )}
                      </div>
                    </div>

                    {/* Dark Theme Card */}
                    <div
                      onClick={() => handleSelectTheme('dark')}
                      className={`cursor-pointer rounded-xl border p-4 transition-all flex flex-col gap-3 ${
                        currentTheme === 'dark'
                          ? 'border-primary bg-primary/5 ring-2 ring-primary/20 shadow-sm'
                          : 'border-outline-variant hover:border-outline bg-surface-container hover:bg-surface-container-high'
                      }`}
                    >
                      <div className="h-24 rounded-lg bg-[#0A0F1D] border border-[#242E42] p-2 flex flex-col justify-between overflow-hidden shadow-inner">
                        <div className="flex items-center justify-between border-b border-[#242E42] pb-1">
                          <div className="w-12 h-2 rounded bg-[#242E42]"></div>
                          <div className="w-3 h-3 rounded-full bg-blue-500"></div>
                        </div>
                        <div className="flex gap-1.5">
                          <div className="w-1/3 h-10 rounded bg-[#111827]"></div>
                          <div className="w-2/3 h-10 rounded bg-[#1A2234] border border-[#242E42]"></div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="material-symbols-outlined text-[18px] text-primary">dark_mode</span>
                          <span className="font-label-xs text-xs font-semibold text-on-surface">{t('settings.dark', 'Dark')}</span>
                        </div>
                        {currentTheme === 'dark' && (
                          <span className="material-symbols-outlined text-primary text-[18px]">check_circle</span>
                        )}
                      </div>
                    </div>

                    {/* System Theme Card */}
                    <div
                      onClick={() => handleSelectTheme('system')}
                      className={`cursor-pointer rounded-xl border p-4 transition-all flex flex-col gap-3 ${
                        currentTheme === 'system'
                          ? 'border-primary bg-primary/5 ring-2 ring-primary/20 shadow-sm'
                          : 'border-outline-variant hover:border-outline bg-surface-container hover:bg-surface-container-high'
                      }`}
                    >
                      <div className="h-24 rounded-lg bg-gradient-to-r from-[#ffffff] to-[#0A0F1D] border border-outline-variant p-2 flex flex-col justify-between overflow-hidden shadow-inner">
                        <div className="flex items-center justify-between border-b border-gray-400/20 pb-1">
                          <div className="w-12 h-2 rounded bg-gray-400/40"></div>
                          <div className="w-3 h-3 rounded-full bg-blue-500"></div>
                        </div>
                        <div className="flex gap-1.5">
                          <div className="w-1/3 h-10 rounded bg-gray-400/20"></div>
                          <div className="w-2/3 h-10 rounded bg-gray-400/30"></div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="material-symbols-outlined text-[18px] text-on-surface-variant">devices</span>
                          <span className="font-label-xs text-xs font-semibold text-on-surface">{t('settings.system', 'System')}</span>
                        </div>
                        {currentTheme === 'system' && (
                          <span className="material-symbols-outlined text-primary text-[18px]">check_circle</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="p-4 rounded-xl bg-surface-container border border-outline-variant/60">
                    <div className="flex items-start gap-3">
                      <span className="material-symbols-outlined text-primary text-[20px] mt-0.5">info</span>
                      <div>
                        <h3 className="text-xs font-semibold text-on-surface">{t('settings.keyboardShortcut', 'Keyboard Shortcut')}</h3>
                        <p className="text-[11px] text-on-surface-variant mt-0.5">
                          {t('settings.shortcutDesc', 'You can toggle between Dark and Light mode anytime by pressing')}{' '}
                          <kbd className="px-1.5 py-0.5 text-[10px] font-mono bg-surface-container-highest rounded border border-outline-variant text-on-surface">
                            Ctrl+Shift+L
                          </kbd>
                          .
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 2. Language Selection Section */}
                <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant space-y-4">
                  <div>
                    <h3 className="text-xs font-bold text-on-surface uppercase tracking-wider">
                      {t('settings.languageTitle', 'Language & Region')}
                    </h3>
                    <p className="text-[11px] text-on-surface-variant mt-0.5">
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
                          className="w-full flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-surface-container-lowest hover:bg-surface-container-high border border-outline-variant focus:border-primary text-xs text-on-surface transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="material-symbols-outlined text-[16px] text-on-surface-variant shrink-0">
                              language
                            </span>
                            <span className="font-semibold truncate">{activeLang.nativeName}</span>
                            <span className="text-[11px] text-on-surface-variant font-mono shrink-0">
                              {activeLang.name} ({activeLang.code.toUpperCase()})
                            </span>
                          </div>
                          <span
                            className={`material-symbols-outlined text-[18px] text-on-surface-variant shrink-0 transition-transform ${
                              showLangDropdown ? 'rotate-180' : ''
                            }`}
                          >
                            expand_more
                          </span>
                        </button>
                      );
                    })()}

                    {showLangDropdown && (
                      <div
                        role="listbox"
                        className="absolute left-0 right-0 top-full mt-1.5 bg-surface-container-high border border-outline-variant rounded-xl shadow-2xl z-50 py-1 max-h-60 overflow-y-auto animate-fade-in"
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
                                  : 'text-on-surface hover:bg-surface-container-highest'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="truncate">{lang.nativeName}</span>
                                <span className="text-[10px] text-on-surface-variant font-mono shrink-0">
                                  {lang.name} ({lang.code.toUpperCase()})
                                </span>
                              </div>
                              {isSelected && (
                                <span className="material-symbols-outlined text-[15px] text-primary shrink-0">
                                  check
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {/* Timezone Section */}
                <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-xs font-bold text-on-surface uppercase tracking-wider">Timezone</h3>
                      <p className="text-[11px] text-on-surface-variant mt-0.5">
                        Your preferred timezone for displaying timestamps, activity logs, and workspace events.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleDetectTimezone}
                      className="px-2.5 py-1 text-[11px] font-mono bg-surface-container-high hover:bg-surface-container-highest text-primary border border-primary/20 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5"
                      title="Detect timezone from browser"
                    >
                      <span className="material-symbols-outlined text-[14px]">my_location</span>
                      Auto Detect
                    </button>
                  </div>

                  {timezoneMessage && (
                    <div
                      className={`p-3 rounded-lg text-xs flex items-center gap-2 ${
                        timezoneMessage.type === 'success'
                          ? 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20'
                          : 'bg-error/10 text-error border border-error/20'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[16px]">
                        {timezoneMessage.type === 'success' ? 'check_circle' : 'error'}
                      </span>
                      <span>{timezoneMessage.text}</span>
                    </div>
                  )}

                  <form onSubmit={handleSaveTimezone} className="flex gap-3">
                    <div className="relative flex-1">
                      <select
                        value={timezone}
                        onChange={(e) => setTimezone(e.target.value)}
                        className="w-full px-3.5 py-2 pr-9 rounded-xl bg-surface-container-lowest border border-outline-variant focus:border-primary focus:ring-1 focus:ring-primary text-xs text-on-surface outline-none cursor-pointer appearance-none"
                      >
                        {TIMEZONE_OPTIONS.map((tz) => (
                          <option key={tz.value} value={tz.value} className="bg-surface-container-lowest text-on-surface">
                            {tz.label}
                          </option>
                        ))}
                        {!TIMEZONE_OPTIONS.some((opt) => opt.value === timezone) && timezone && (
                          <option value={timezone} className="bg-surface-container-lowest text-on-surface">
                            {timezone} (Custom / System)
                          </option>
                        )}
                      </select>
                      <span className="material-symbols-outlined text-[18px] text-on-surface-variant pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2">
                        expand_more
                      </span>
                    </div>
                    <button
                      type="submit"
                      disabled={isSavingTimezone || !timezone.trim() || (Boolean(user?.timezone) && timezone.trim() === user.timezone)}
                      className="px-4 py-2 bg-primary hover:bg-primary-fixed text-on-primary rounded-xl font-label-xs text-xs font-semibold disabled:opacity-50 transition-colors cursor-pointer shrink-0"
                    >
                      {isSavingTimezone ? 'Saving...' : 'Save Timezone'}
                    </button>
                  </form>
                </div>
              </div>
            )}

            {/* TAB: SESSIONS */}
            {activeTab === 'sessions' && !user?.is_guest && (
              <div className="space-y-6 animate-fade-in">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="font-headline-sm text-lg font-bold text-on-surface">
                      {t('settings.sessionsTitle', 'Active Sessions')}
                    </h2>
                    <p className="text-xs text-on-surface-variant mt-1">
                      {t('settings.sessionsSubDesc', 'Manage logged in devices. Koda API enforces a maximum of 3 concurrent sessions per user.')}
                    </p>
                  </div>
                  <button
                    onClick={fetchSessions}
                    disabled={isLoadingSessions}
                    className="px-3 py-1.5 rounded-xl border border-outline-variant hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                    title="Refresh Sessions"
                  >
                    <span className={`material-symbols-outlined text-[16px] ${isLoadingSessions ? 'animate-spin' : ''}`}>
                      refresh
                    </span>
                    <span>Refresh</span>
                  </button>
                </div>

                {/* Session Slots & Overview Card */}
                <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-on-surface uppercase tracking-wider">
                          {t('settings.activeSessionsCount', 'Active Sessions')}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-xs font-mono font-bold bg-primary/10 text-primary border border-primary/20">
                          {sessions.length} / 3
                        </span>
                      </div>
                      <p className="text-[11px] text-on-surface-variant mt-1">
                        When you sign in on a 4th device, the oldest active session is automatically evicted.
                      </p>
                    </div>

                    {sessions.filter((s) => !s.is_current).length > 0 && (
                      <button
                        onClick={handleRevokeAllOther}
                        disabled={isRevokingAll}
                        className="px-3.5 py-2 rounded-xl bg-error/10 hover:bg-error/20 text-error border border-error/20 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                      >
                        <span className="material-symbols-outlined text-[16px]">logout</span>
                        <span>{isRevokingAll ? 'Signing out...' : t('settings.signOutAllOther', 'Sign Out All Other Devices')}</span>
                      </button>
                    )}
                  </div>

                  {/* 3 Session Slot Visual Indicator */}
                  <div className="grid grid-cols-3 gap-2 pt-2">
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
                                ? 'bg-primary/5 border-primary/40 ring-1 ring-primary/20'
                                : 'bg-surface-container-high border-outline-variant'
                              : 'bg-surface-container-lowest/50 border-dashed border-outline-variant/60 opacity-60'
                          }`}
                        >
                          <div
                            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                              isOccupied
                                ? isCurrent
                                  ? 'bg-primary shadow-xs'
                                  : 'bg-emerald-500'
                                : 'bg-outline-variant'
                            }`}
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-[11px] font-semibold text-on-surface truncate">
                              {isOccupied ? slotSession.device_name || `Session ${slotIdx + 1}` : `Slot ${slotIdx + 1} Available`}
                            </p>
                            <p className="text-[9px] font-mono text-on-surface-variant truncate">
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
                    <span className="material-symbols-outlined text-[18px]">error</span>
                    <span>{sessionsError}</span>
                  </div>
                )}

                {/* Sessions List */}
                <div className="space-y-3">
                  <h3 className="text-xs font-bold text-on-surface uppercase tracking-wider px-1">
                    Connected Devices ({sessions.length})
                  </h3>

                  {isLoadingSessions && sessions.length === 0 ? (
                    <div className="p-8 rounded-2xl bg-surface-container border border-outline-variant text-center space-y-2">
                      <div className="w-8 h-8 mx-auto border-2 border-primary border-t-transparent rounded-full animate-spin"></div>
                      <p className="text-xs text-on-surface-variant">Loading active sessions...</p>
                    </div>
                  ) : sessions.length === 0 ? (
                    <div className="p-8 rounded-2xl bg-surface-container border border-outline-variant text-center space-y-2">
                      <span className="material-symbols-outlined text-on-surface-variant text-[32px]">devices</span>
                      <p className="text-xs text-on-surface-variant">{t('settings.noSessions', 'No active sessions found')}</p>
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
                              ? 'bg-surface-container border-primary/30 ring-1 ring-primary/20 shadow-xs'
                              : 'bg-surface-container border-outline-variant hover:border-outline'
                          }`}
                        >
                          <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                            <div
                              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                                sess.is_current
                                  ? 'bg-primary/10 text-primary border border-primary/20'
                                  : 'bg-surface-container-high text-on-surface-variant border border-outline-variant'
                              }`}
                            >
                              <span className="material-symbols-outlined text-[22px]">{deviceIcon}</span>
                            </div>

                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-label-xs text-xs font-bold text-on-surface">
                                  {sess.device_name || 'Desktop Client'}
                                </span>
                                {sess.is_current && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
                                    <span className="material-symbols-outlined text-[12px]">check_circle</span>
                                    {t('settings.currentDevice', 'Current Device')}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-3 text-[11px] text-on-surface-variant font-mono flex-wrap">
                                {sess.ip_address && (
                                  <span className="flex items-center gap-1">
                                    <span className="material-symbols-outlined text-[13px]">location_on</span>
                                    {sess.ip_address}
                                  </span>
                                )}
                                {sess.last_active_at && (
                                  <span className="flex items-center gap-1">
                                    <span className="material-symbols-outlined text-[13px]">schedule</span>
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
                              <span className="material-symbols-outlined text-[15px]">logout</span>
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
            {activeTab === 'users' && !user?.is_guest && (
              <div className="space-y-8 animate-fade-in">
                <div>
                  <h2 className="font-headline-sm text-lg font-bold text-on-surface">User Profile & Account</h2>
                  <p className="text-xs text-on-surface-variant mt-1">
                    Manage your account profile name, email address, and security credentials.
                  </p>
                </div>

                {/* 0. Subscription & Plan Section */}
                <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <h3 className="text-xs font-bold text-on-surface uppercase tracking-wider">Subscription Plan</h3>
                      {isProActive ? (
                        <span className="px-2 py-0.5 bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 text-[10px] font-bold rounded">
                          PRO
                        </span>
                      ) : isProExpired ? (
                        <span className="px-2 py-0.5 bg-error/15 text-error border border-error/30 text-[10px] font-bold rounded">
                          PRO EXPIRED
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 bg-surface-container-highest text-on-surface-variant border border-outline-variant text-[10px] font-bold rounded">
                          FREE
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-on-surface-variant">
                      {isProActive ? (
                        formattedSubscriptionEnd ? (
                          <>
                            Valid until <span className="font-semibold text-on-surface">{formattedSubscriptionEnd}</span>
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
                          : 'bg-primary hover:bg-primary-fixed text-on-primary'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[15px]">workspace_premium</span>
                      <span>
                        {isProActive ? 'Extend Pro' : isProExpired ? 'Renew Pro' : 'Upgrade to Pro'}
                      </span>
                    </button>
                  )}
                </div>

                {/* 1. Name Profile Section */}
                <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-xs font-bold text-on-surface uppercase tracking-wider">Display Name</h3>
                      <p className="text-[11px] text-on-surface-variant mt-0.5">
                        Your public name visible to workspace team members.
                      </p>
                    </div>
                  </div>

                  {nameMessage && (
                    <div
                      className={`p-3 rounded-lg text-xs flex items-center gap-2 ${
                        nameMessage.type === 'success'
                          ? 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20'
                          : 'bg-error/10 text-error border border-error/20'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[16px]">
                        {nameMessage.type === 'success' ? 'check_circle' : 'error'}
                      </span>
                      <span>{nameMessage.text}</span>
                    </div>
                  )}

                  <form onSubmit={handleSaveName} className="flex gap-3">
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Enter your full name"
                      className="flex-1 px-3.5 py-2 rounded-xl bg-surface-container-lowest border border-outline-variant focus:border-primary focus:ring-1 focus:ring-primary text-xs text-on-surface outline-hidden"
                    />
                    <button
                      type="submit"
                      disabled={isSavingName || !name.trim() || name.trim() === user?.name}
                      className="px-4 py-2 bg-primary hover:bg-primary-fixed text-on-primary rounded-xl font-label-xs text-xs font-semibold disabled:opacity-50 transition-colors cursor-pointer shrink-0"
                    >
                      {isSavingName ? 'Saving...' : 'Save Name'}
                    </button>
                  </form>
                </div>

                {/* 2. Email Section with OTP Change Workflow */}
                <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-xs font-bold text-on-surface uppercase tracking-wider">Email Address</h3>
                      <p className="text-[11px] text-on-surface-variant mt-0.5">
                        The primary email address associated with your Koda API account.
                      </p>
                    </div>
                    {user?.email_verified ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-medium bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
                        <span className="material-symbols-outlined text-[12px]">verified</span>
                        Verified
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-medium bg-amber-500/10 text-amber-500 border border-amber-500/20">
                        <span className="material-symbols-outlined text-[12px]">warning</span>
                        Unverified
                      </span>
                    )}
                  </div>

                  {emailMessage && (
                    <div
                      className={`p-3 rounded-lg text-xs flex items-center gap-2 ${
                        emailMessage.type === 'success'
                          ? 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20'
                          : 'bg-error/10 text-error border border-error/20'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[16px]">
                        {emailMessage.type === 'success' ? 'check_circle' : 'error'}
                      </span>
                      <span>{emailMessage.text}</span>
                    </div>
                  )}

                  {/* Readonly current email + Edit button */}
                  <div className="flex gap-3">
                    <input
                      type="email"
                      disabled
                      value={user?.email || ''}
                      className="flex-1 px-3.5 py-2 rounded-xl bg-surface-container-highest/50 border border-outline-variant/60 text-xs text-on-surface-variant cursor-not-allowed opacity-75"
                    />
                    {!isEditingEmail && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsEditingEmail(true);
                          setEmailMessage(null);
                        }}
                        className="px-4 py-2 bg-surface-container-high hover:bg-surface-container-highest text-on-surface border border-outline-variant rounded-xl font-label-xs text-xs font-semibold transition-colors cursor-pointer shrink-0"
                      >
                        Change Email
                      </button>
                    )}
                  </div>

                  {/* Step 1: Input New Email & Request OTP */}
                  {isEditingEmail && !otpSent && (
                    <form onSubmit={handleRequestOtp} className="pt-2 border-t border-outline-variant/60 space-y-3">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-medium text-on-surface">Enter New Email Address</label>
                        <button
                          type="button"
                          onClick={() => {
                            setIsEditingEmail(false);
                            setNewEmail('');
                            setEmailMessage(null);
                          }}
                          className="text-[11px] text-on-surface-variant hover:text-on-surface cursor-pointer"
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
                          className="flex-1 px-3.5 py-2 rounded-xl bg-surface-container-lowest border border-outline-variant focus:border-primary focus:ring-1 focus:ring-primary text-xs text-on-surface outline-hidden"
                        />
                        <button
                          type="submit"
                          disabled={isSendingOtp || !newEmail.trim()}
                          className="px-4 py-2 bg-primary hover:bg-primary-fixed text-on-primary rounded-xl font-label-xs text-xs font-semibold disabled:opacity-50 transition-colors cursor-pointer shrink-0"
                        >
                          {isSendingOtp ? 'Sending Code...' : 'Send Verification OTP'}
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Step 2: OTP Verification */}
                  {isEditingEmail && otpSent && (
                    <form onSubmit={handleVerifyEmail} className="pt-2 border-t border-outline-variant/60 space-y-3">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-medium text-on-surface">
                          Enter 6-Digit OTP Code sent to <strong className="text-primary">{newEmail}</strong>
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setOtpSent(false);
                            setOtpCode('');
                            setEmailMessage(null);
                          }}
                          className="text-[11px] text-on-surface-variant hover:text-on-surface cursor-pointer"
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
                          className="w-36 text-center font-mono tracking-widest text-sm px-3.5 py-2 rounded-xl bg-surface-container-lowest border border-outline-variant focus:border-primary focus:ring-1 focus:ring-primary text-on-surface outline-hidden"
                        />
                        <button
                          type="submit"
                          disabled={isVerifyingEmail || otpCode.length !== 6}
                          className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-label-xs text-xs font-semibold disabled:opacity-50 transition-colors cursor-pointer shrink-0"
                        >
                          {isVerifyingEmail ? 'Verifying...' : 'Verify & Update Email'}
                        </button>
                      </div>
                    </form>
                  )}
                </div>

                {/* 3. Password Update Section */}
                <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant space-y-4">
                  <div>
                    <h3 className="text-xs font-bold text-on-surface uppercase tracking-wider">Change Password</h3>
                    <p className="text-[11px] text-on-surface-variant mt-0.5">
                      Ensure your account uses a strong password of at least 8 characters.
                    </p>
                  </div>

                  {passwordMessage && (
                    <div
                      className={`p-3 rounded-lg text-xs flex items-center gap-2 ${
                        passwordMessage.type === 'success'
                          ? 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20'
                          : 'bg-error/10 text-error border border-error/20'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[16px]">
                        {passwordMessage.type === 'success' ? 'check_circle' : 'error'}
                      </span>
                      <span>{passwordMessage.text}</span>
                    </div>
                  )}

                  <form onSubmit={handleUpdatePassword} className="space-y-3">
                    {/* Old Password */}
                    <div>
                      <label className="text-[11px] font-medium text-on-surface-variant block mb-1">
                        Current Password
                      </label>
                      <div className="relative">
                        <input
                          type={showOldPass ? 'text' : 'password'}
                          required
                          value={oldPassword}
                          onChange={(e) => setOldPassword(e.target.value)}
                          placeholder="••••••••"
                          className="w-full px-3.5 py-2 pr-10 rounded-xl bg-surface-container-lowest border border-outline-variant focus:border-primary focus:ring-1 focus:ring-primary text-xs text-on-surface outline-hidden"
                        />
                        <button
                          type="button"
                          onClick={() => setShowOldPass(!showOldPass)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-on-surface-variant hover:text-on-surface cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-[16px]">
                            {showOldPass ? 'visibility_off' : 'visibility'}
                          </span>
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {/* New Password */}
                      <div>
                        <label className="text-[11px] font-medium text-on-surface-variant block mb-1">
                          New Password
                        </label>
                        <div className="relative">
                          <input
                            type={showNewPass ? 'text' : 'password'}
                            required
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder="••••••••"
                            className="w-full px-3.5 py-2 pr-10 rounded-xl bg-surface-container-lowest border border-outline-variant focus:border-primary focus:ring-1 focus:ring-primary text-xs text-on-surface outline-hidden"
                          />
                          <button
                            type="button"
                            onClick={() => setShowNewPass(!showNewPass)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-on-surface-variant hover:text-on-surface cursor-pointer"
                          >
                            <span className="material-symbols-outlined text-[16px]">
                              {showNewPass ? 'visibility_off' : 'visibility'}
                            </span>
                          </button>
                        </div>
                      </div>

                      {/* Confirm New Password */}
                      <div>
                        <label className="text-[11px] font-medium text-on-surface-variant block mb-1">
                          Confirm New Password
                        </label>
                        <div className="relative">
                          <input
                            type={showConfirmPass ? 'text' : 'password'}
                            required
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            placeholder="••••••••"
                            className="w-full px-3.5 py-2 pr-10 rounded-xl bg-surface-container-lowest border border-outline-variant focus:border-primary focus:ring-1 focus:ring-primary text-xs text-on-surface outline-hidden"
                          />
                          <button
                            type="button"
                            onClick={() => setShowConfirmPass(!showConfirmPass)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-on-surface-variant hover:text-on-surface cursor-pointer"
                          >
                            <span className="material-symbols-outlined text-[16px]">
                              {showConfirmPass ? 'visibility_off' : 'visibility'}
                            </span>
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="pt-2 flex justify-end">
                      <button
                        type="submit"
                        disabled={isUpdatingPassword || !oldPassword || !newPassword || !confirmPassword}
                        className="px-4 py-2 bg-primary hover:bg-primary-fixed text-on-primary rounded-xl font-label-xs text-xs font-semibold disabled:opacity-50 transition-colors cursor-pointer"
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
                  <h2 className="font-headline-sm text-lg font-bold text-on-surface">About Koda API</h2>
                  <p className="text-xs text-on-surface-variant mt-1">
                    Application information, version details, and release notes.
                  </p>
                </div>

                {/* Main Software Card */}
                <div className="p-6 rounded-2xl bg-surface-container border border-outline-variant flex flex-col sm:flex-row items-start sm:items-center gap-5">
                  <div className="w-16 h-16 rounded-2xl bg-surface-container-high border border-outline-variant flex items-center justify-center p-2 shrink-0 shadow-sm">
                    <img src={logoImg} alt="Koda API Logo" className="w-12 h-12 object-contain" />
                  </div>

                  <div className="space-y-1.5 flex-1">
                    <div className="flex items-center gap-2.5">
                      <h3 className="font-headline-sm text-base font-bold text-on-surface">Koda API Desktop</h3>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-primary/10 text-primary border border-primary/20">
                        v{APP_VERSION}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
                        Stable Release
                      </span>
                    </div>
                    <p className="text-xs text-on-surface-variant leading-relaxed">
                      Next-generation local-first API client, secure collaborative workspaces, and zero-trust microservice orchestration tool.
                    </p>
                  </div>
                </div>

                {/* App Information Card */}
                <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant space-y-3">
                  <h3 className="text-xs font-bold text-on-surface uppercase tracking-wider">
                    Application Details
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="p-3 rounded-xl bg-surface-container-lowest border border-outline-variant/60">
                      <span className="text-on-surface-variant text-[11px] block">Client Version</span>
                      <span className="font-mono text-on-surface font-semibold">{APP_VERSION}</span>
                    </div>
                    <div className="p-3 rounded-xl bg-surface-container-lowest border border-outline-variant/60">
                      <span className="text-on-surface-variant text-[11px] block">Update Channel</span>
                      <span className="text-on-surface font-semibold">Stable</span>
                    </div>
                  </div>
                </div>

                {/* Software Update Card */}
                <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-xs font-bold text-on-surface uppercase tracking-wider">
                        Software Update
                      </h3>
                      <p className="text-xs text-on-surface-variant mt-0.5">
                        {updateCheckError ? (
                          <span className="text-error">{updateCheckError}</span>
                        ) : updateCheckInfo ? (
                          updateCheckInfo.update_available ? (
                            <span className="text-primary font-medium">
                              New version v{updateCheckInfo.latest_version} is available!
                            </span>
                          ) : (
                            <span className="text-emerald-500 font-medium">
                              You are on the latest version (v{APP_VERSION}).
                            </span>
                          )
                        ) : (
                          'Check for the latest Koda API Desktop release.'
                        )}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {updateCheckInfo?.update_available && (
                        <button
                          type="button"
                          onClick={() => setIsUpdateModalOpen(true)}
                          className="px-3.5 py-2 rounded-xl bg-primary hover:bg-primary-fixed text-on-primary text-xs font-semibold transition-colors cursor-pointer"
                        >
                          Update Now
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isCheckingUpdate}
                        onClick={async () => {
                          setIsCheckingUpdate(true);
                          setUpdateCheckError(null);
                          try {
                            const info = await CheckForUpdate();
                            setUpdateCheckInfo(info);
                            if (info?.update_available) {
                              setIsUpdateModalOpen(true);
                            }
                          } catch (err: any) {
                            setUpdateCheckError(err?.message || 'Failed to check for updates');
                          } finally {
                            setIsCheckingUpdate(false);
                          }
                        }}
                        className="px-3.5 py-2 rounded-xl bg-surface-container-high hover:bg-surface-container-highest border border-outline-variant text-on-surface text-xs font-semibold disabled:opacity-50 transition-colors cursor-pointer flex items-center gap-1.5"
                      >
                        <span className={`material-symbols-outlined text-[16px] ${isCheckingUpdate ? 'animate-spin' : ''}`}>
                          {isCheckingUpdate ? 'progress_activity' : 'refresh'}
                        </span>
                        {isCheckingUpdate ? 'Checking...' : 'Check for Updates'}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Startup Update Check Preference */}
                <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-surface-container border border-outline-variant">
                  <div>
                    <h4 className="text-xs font-semibold text-on-surface">
                      Check for updates automatically on startup
                    </h4>
                    <p className="text-[11px] text-on-surface-variant mt-0.5 leading-relaxed">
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
                        ? 'bg-emerald-600/20 border-emerald-500 text-emerald-300'
                        : 'bg-surface-container-high border-outline-variant text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    {checkUpdatesOnStartup ? 'Enabled' : 'Disabled'}
                  </button>
                </div>

                {/* Periodic Update Check Preference */}
                <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-surface-container border border-outline-variant">
                  <div>
                    <h4 className="text-xs font-semibold text-on-surface">
                      Check for updates periodically (every 10 minutes)
                    </h4>
                    <p className="text-[11px] text-on-surface-variant mt-0.5 leading-relaxed">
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
                        ? 'bg-emerald-600/20 border-emerald-500 text-emerald-300'
                        : 'bg-surface-container-high border-outline-variant text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    {checkUpdatesPeriodically ? 'Enabled' : 'Disabled'}
                  </button>
                </div>

                {/* Cryptography & Security Card */}
                <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-primary text-[18px]">enhanced_encryption</span>
                    <h3 className="text-xs font-bold text-on-surface uppercase tracking-wider">
                      Security & Privacy
                    </h3>
                  </div>
                  <p className="text-xs text-on-surface-variant leading-relaxed">
                    Koda API utilizes zero-knowledge end-to-end data encryption. Your workspace keys and requests are encrypted on your local machine and never transmitted in plaintext.
                  </p>
                </div>

                {/* Footer Copyright */}
                <div className="pt-4 text-center text-[11px] font-mono text-on-surface-variant/70">
                  © 2026 Koda (kodahq.cloud). All rights reserved.
                </div>
              </div>
            )}
          </div>
        </main>
      </div>
      </div>
      <UpdateModal
        isOpen={isUpdateModalOpen}
        updateInfo={updateCheckInfo}
        onClose={() => setIsUpdateModalOpen(false)}
      />
    </div>
  );
};
