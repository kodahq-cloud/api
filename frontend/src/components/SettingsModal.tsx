import React, { useState, useEffect, useRef } from 'react';
import { ThemeMode, getStoredTheme, applyTheme } from '../utils/theme';
import { applyKodaTheme, getStoredKodaTheme, type KodaThemeId } from '../../../../core/ui/theme';
import { ThemePicker } from '../../../../core/ui/ThemePicker';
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
  const [kodaThemeId, setKodaThemeId] = useState<KodaThemeId>(getStoredKodaTheme());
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs select-none p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-[90vw] h-[90vh] max-w-[90vw] max-h-[90vh] rounded-xl bg-[var(--koda-surface)] text-[var(--koda-text)] border border-[var(--koda-border)] shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
      {/* Top Navigation Bar */}
      <header
        className="flex min-h-13 items-center justify-between border-b border-[var(--koda-border)] px-5 bg-[var(--koda-bg)] shrink-0"
      >
        <div className="flex items-center gap-2.5">
          <div className="p-1.5 rounded-lg bg-[var(--koda-accent)]/15 border border-[var(--koda-accent)]/30 text-[var(--koda-accent)] flex items-center justify-center">
            <img src={logoImg} alt="Koda API" className="w-4 h-4 object-contain" />
          </div>
          <div>
            <h1 className="text-sm font-semibold text-[var(--koda-text)] flex items-center gap-2">
              {t('settings.title', 'Settings & Preferences')}
            </h1>
            <p className="text-[11px] text-[var(--koda-text-muted)] hidden sm:block">
              Configure theme appearance, certificates, sessions, account, and updates
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <kbd className="hidden sm:inline-block rounded bg-[var(--koda-elevated)] px-1.5 py-0.5 text-[10px] text-[var(--koda-text-muted)] font-mono border border-[var(--koda-border-strong)]">
            ESC
          </kbd>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--koda-text-muted)] hover:text-white hover:bg-[var(--koda-hover)] transition-colors flex items-center justify-center cursor-pointer"
            title="Close Settings (Esc)"
          >
            <span className="material-symbols-outlined text-[16px]">close</span>
          </button>
        </div>
      </header>

      {/* Main Body: Tabs Sidebar + Content */}
      <div className="flex flex-col md:flex-row flex-1 min-h-0">
        {/* Sidebar Tabs */}
        <aside className="w-full md:w-48 border-b md:border-b-0 md:border-r border-[var(--koda-border)] bg-[var(--koda-bg)] p-2 md:p-2.5 flex flex-row md:flex-col gap-1 overflow-x-auto md:overflow-y-auto shrink-0">
            <button
              onClick={() => setActiveTab('appearance')}
              className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors text-left cursor-pointer shrink-0 ${
                activeTab === 'appearance'
                  ? 'bg-[var(--koda-accent)] text-white shadow-xs'
                  : 'text-[var(--koda-text-muted)] hover:text-[var(--koda-text)] hover:bg-[var(--koda-elevated)]'
              }`}
            >
              <span className="material-symbols-outlined text-[16px]">palette</span>
              <span>{t('settings.appearance', 'Appearance')}</span>
            </button>

            <button
              onClick={() => setActiveTab('certificates')}
              className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors text-left cursor-pointer shrink-0 ${
                activeTab === 'certificates'
                  ? 'bg-[var(--koda-accent)] text-white shadow-xs'
                  : 'text-[var(--koda-text-muted)] hover:text-[var(--koda-text)] hover:bg-[var(--koda-elevated)]'
              }`}
            >
              <span className="material-symbols-outlined text-[16px]">verified_user</span>
              <span>SSL & Certificates</span>
            </button>

            {!user?.is_guest && (
              <button
                onClick={() => setActiveTab('sessions')}
                className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors text-left cursor-pointer shrink-0 ${
                  activeTab === 'sessions'
                    ? 'bg-[var(--koda-accent)] text-white shadow-xs'
                    : 'text-[var(--koda-text-muted)] hover:text-[var(--koda-text)] hover:bg-[var(--koda-elevated)]'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <span className="material-symbols-outlined text-[16px]">devices</span>
                  <span>{t('settings.sessions', 'Sessions')}</span>
                </span>
                {sessions.length > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[9px] font-mono font-bold ${
                      activeTab === 'sessions'
                        ? 'bg-white/20 text-white'
                        : 'bg-[var(--koda-accent-hover)]/15 text-[var(--koda-accent)]'
                    }`}
                  >
                    {sessions.length}/3
                  </span>
                )}
              </button>
            )}

            {!user?.is_guest && (
              <button
                onClick={() => setActiveTab('users')}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors text-left cursor-pointer shrink-0 ${
                  activeTab === 'users'
                    ? 'bg-[var(--koda-accent)] text-white shadow-xs'
                    : 'text-[var(--koda-text-muted)] hover:text-[var(--koda-text)] hover:bg-[var(--koda-elevated)]'
                }`}
              >
                <span className="material-symbols-outlined text-[16px]">person</span>
                <span>{t('settings.users', 'Users')}</span>
              </button>
            )}

            <button
              onClick={() => setActiveTab('about')}
              className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors text-left cursor-pointer shrink-0 ${
                activeTab === 'about'
                  ? 'bg-[var(--koda-accent)] text-white shadow-xs'
                  : 'text-[var(--koda-text-muted)] hover:text-[var(--koda-text)] hover:bg-[var(--koda-elevated)]'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <span className="material-symbols-outlined text-[16px]">info</span>
                <span>{t('settings.version', 'Version')}</span>
              </span>
              {updateCheckInfo?.update_available && (
                <span
                  className={`w-2 h-2 rounded-full ${
                    activeTab === 'about' ? 'bg-emerald-300' : 'bg-emerald-400'
                  }`}
                />
              )}
            </button>
        </aside>

        {/* Content View Area */}
        <main className="flex-1 overflow-y-auto p-6 md:p-8 bg-[var(--koda-surface)]">
          <div className="max-w-3xl mx-auto space-y-8">
            {/* TAB: APPEARANCE */}
            {activeTab === 'appearance' && (
              <div className="space-y-8 animate-fade-in">
                {/* 0. Shared Koda Color Themes (3 Dark + 3 Light) */}
                <div className="space-y-3 rounded-xl border border-[var(--koda-border)] bg-[var(--koda-bg)] p-4">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--koda-text)]">
                      Koda Color Themes
                    </h3>
                    <p className="text-[11px] text-[var(--koda-text-muted)] mt-0.5">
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
                <div className="p-5 rounded-2xl bg-[var(--koda-bg)] border border-[var(--koda-border)] space-y-4">
                  <div>
                    <h3 className="text-xs font-bold text-[var(--koda-text)] uppercase tracking-wider">
                      {t('settings.languageTitle', 'Language & Region')}
                    </h3>
                    <p className="text-[11px] text-[var(--koda-text-muted)] mt-0.5">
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
                          className="w-full flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-[var(--koda-surface-alt)] hover:bg-[var(--koda-elevated)] border border-[var(--koda-border)] focus:border-[var(--koda-accent)] text-xs text-[var(--koda-text)] transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="material-symbols-outlined text-[16px] text-[var(--koda-text-muted)] shrink-0">
                              language
                            </span>
                            <span className="font-semibold truncate">{activeLang.nativeName}</span>
                            <span className="text-[11px] text-[var(--koda-text-muted)] font-mono shrink-0">
                              {activeLang.name} ({activeLang.code.toUpperCase()})
                            </span>
                          </div>
                          <span
                            className={`material-symbols-outlined text-[18px] text-[var(--koda-text-muted)] shrink-0 transition-transform ${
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
                        className="absolute left-0 right-0 top-full mt-1.5 bg-[var(--koda-elevated)] border border-[var(--koda-border)] rounded-xl shadow-2xl z-50 py-1 max-h-60 overflow-y-auto animate-fade-in"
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
                                  ? 'bg-[var(--koda-accent)]/15 text-[var(--koda-accent)] font-semibold'
                                  : 'text-[var(--koda-text)] hover:bg-[var(--koda-hover)]'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="truncate">{lang.nativeName}</span>
                                <span className="text-[10px] text-[var(--koda-text-muted)] font-mono shrink-0">
                                  {lang.name} ({lang.code.toUpperCase()})
                                </span>
                              </div>
                              {isSelected && (
                                <span className="material-symbols-outlined text-[15px] text-[var(--koda-accent)] shrink-0">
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
                <div className="p-5 rounded-2xl bg-[var(--koda-bg)] border border-[var(--koda-border)] space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-xs font-bold text-[var(--koda-text)] uppercase tracking-wider">Timezone</h3>
                      <p className="text-[11px] text-[var(--koda-text-muted)] mt-0.5">
                        Your preferred timezone for displaying timestamps, activity logs, and workspace events.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleDetectTimezone}
                      className="px-2.5 py-1 text-[11px] font-mono bg-[var(--koda-elevated)] hover:bg-[var(--koda-hover)] text-[var(--koda-accent)] border border-[var(--koda-accent)]/20 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5"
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
                        className="w-full px-3.5 py-2 pr-9 rounded-xl bg-[var(--koda-surface-alt)] border border-[var(--koda-border)] focus:border-[var(--koda-accent)] focus:ring-1 focus:ring-primary text-xs text-[var(--koda-text)] outline-none cursor-pointer appearance-none"
                      >
                        {TIMEZONE_OPTIONS.map((tz) => (
                          <option key={tz.value} value={tz.value} className="bg-[var(--koda-surface-alt)] text-[var(--koda-text)]">
                            {tz.label}
                          </option>
                        ))}
                        {!TIMEZONE_OPTIONS.some((opt) => opt.value === timezone) && timezone && (
                          <option value={timezone} className="bg-[var(--koda-surface-alt)] text-[var(--koda-text)]">
                            {timezone} (Custom / System)
                          </option>
                        )}
                      </select>
                      <span className="material-symbols-outlined text-[18px] text-[var(--koda-text-muted)] pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2">
                        expand_more
                      </span>
                    </div>
                    <button
                      type="submit"
                      disabled={isSavingTimezone || !timezone.trim() || (Boolean(user?.timezone) && timezone.trim() === user.timezone)}
                      className="px-4 py-2 bg-[var(--koda-accent)] hover:bg-[var(--koda-accent-hover)] text-white rounded-xl font-label-xs text-xs font-semibold disabled:opacity-50 transition-colors cursor-pointer shrink-0"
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
                    <h2 className="font-headline-sm text-lg font-bold text-[var(--koda-text)]">
                      {t('settings.sessionsTitle', 'Active Sessions')}
                    </h2>
                    <p className="text-xs text-[var(--koda-text-muted)] mt-1">
                      {t('settings.sessionsSubDesc', 'Manage logged in devices. Koda API enforces a maximum of 3 concurrent sessions per user.')}
                    </p>
                  </div>
                  <button
                    onClick={fetchSessions}
                    disabled={isLoadingSessions}
                    className="px-3 py-1.5 rounded-xl border border-[var(--koda-border)] hover:bg-[var(--koda-elevated)] text-[var(--koda-text-muted)] hover:text-[var(--koda-text)] text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                    title="Refresh Sessions"
                  >
                    <span className={`material-symbols-outlined text-[16px] ${isLoadingSessions ? 'animate-spin' : ''}`}>
                      refresh
                    </span>
                    <span>Refresh</span>
                  </button>
                </div>

                {/* Session Slots & Overview Card */}
                <div className="p-5 rounded-2xl bg-[var(--koda-bg)] border border-[var(--koda-border)] space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-[var(--koda-text)] uppercase tracking-wider">
                          {t('settings.activeSessionsCount', 'Active Sessions')}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-xs font-mono font-bold bg-[var(--koda-accent)]/10 text-[var(--koda-accent)] border border-[var(--koda-accent)]/20">
                          {sessions.length} / 3
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--koda-text-muted)] mt-1">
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
                                ? 'bg-[var(--koda-accent)]/10 border-[var(--koda-accent)]/40 ring-1 ring-primary/20'
                                : 'bg-[var(--koda-elevated)] border-[var(--koda-border)]'
                              : 'bg-[var(--koda-surface-alt)]/50 border-dashed border-[var(--koda-border)]/60 opacity-60'
                          }`}
                        >
                          <div
                            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                              isOccupied
                                ? isCurrent
                                  ? 'bg-[var(--koda-accent)] shadow-xs'
                                  : 'bg-emerald-500'
                                : 'bg-outline-variant'
                            }`}
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-[11px] font-semibold text-[var(--koda-text)] truncate">
                              {isOccupied ? slotSession.device_name || `Session ${slotIdx + 1}` : `Slot ${slotIdx + 1} Available`}
                            </p>
                            <p className="text-[9px] font-mono text-[var(--koda-text-muted)] truncate">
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
                  <h3 className="text-xs font-bold text-[var(--koda-text)] uppercase tracking-wider px-1">
                    Connected Devices ({sessions.length})
                  </h3>

                  {isLoadingSessions && sessions.length === 0 ? (
                    <div className="p-8 rounded-2xl bg-[var(--koda-bg)] border border-[var(--koda-border)] text-center space-y-2">
                      <div className="w-8 h-8 mx-auto border-2 border-[var(--koda-accent)] border-t-transparent rounded-full animate-spin"></div>
                      <p className="text-xs text-[var(--koda-text-muted)]">Loading active sessions...</p>
                    </div>
                  ) : sessions.length === 0 ? (
                    <div className="p-8 rounded-2xl bg-[var(--koda-bg)] border border-[var(--koda-border)] text-center space-y-2">
                      <span className="material-symbols-outlined text-[var(--koda-text-muted)] text-[32px]">devices</span>
                      <p className="text-xs text-[var(--koda-text-muted)]">{t('settings.noSessions', 'No active sessions found')}</p>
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
                              ? 'bg-[var(--koda-bg)] border-[var(--koda-accent)]/30 ring-1 ring-primary/20 shadow-xs'
                              : 'bg-[var(--koda-bg)] border-[var(--koda-border)] hover:border-[var(--koda-border-strong)]'
                          }`}
                        >
                          <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                            <div
                              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                                sess.is_current
                                  ? 'bg-[var(--koda-accent)]/10 text-[var(--koda-accent)] border border-[var(--koda-accent)]/20'
                                  : 'bg-[var(--koda-elevated)] text-[var(--koda-text-muted)] border border-[var(--koda-border)]'
                              }`}
                            >
                              <span className="material-symbols-outlined text-[22px]">{deviceIcon}</span>
                            </div>

                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-label-xs text-xs font-bold text-[var(--koda-text)]">
                                  {sess.device_name || 'Desktop Client'}
                                </span>
                                {sess.is_current && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
                                    <span className="material-symbols-outlined text-[12px]">check_circle</span>
                                    {t('settings.currentDevice', 'Current Device')}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-3 text-[11px] text-[var(--koda-text-muted)] font-mono flex-wrap">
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
                  <h2 className="font-headline-sm text-lg font-bold text-[var(--koda-text)]">User Profile & Account</h2>
                  <p className="text-xs text-[var(--koda-text-muted)] mt-1">
                    Manage your account profile name, email address, and security credentials.
                  </p>
                </div>

                {/* 0. Subscription & Plan Section */}
                <div className="p-5 rounded-2xl bg-[var(--koda-bg)] border border-[var(--koda-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <h3 className="text-xs font-bold text-[var(--koda-text)] uppercase tracking-wider">Subscription Plan</h3>
                      {isProActive ? (
                        <span className="px-2 py-0.5 bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 text-[10px] font-bold rounded">
                          PRO
                        </span>
                      ) : isProExpired ? (
                        <span className="px-2 py-0.5 bg-error/15 text-error border border-error/30 text-[10px] font-bold rounded">
                          PRO EXPIRED
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 bg-[var(--koda-hover)] text-[var(--koda-text-muted)] border border-[var(--koda-border)] text-[10px] font-bold rounded">
                          FREE
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[var(--koda-text-muted)]">
                      {isProActive ? (
                        formattedSubscriptionEnd ? (
                          <>
                            Valid until <span className="font-semibold text-[var(--koda-text)]">{formattedSubscriptionEnd}</span>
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
                          : 'bg-[var(--koda-accent)] hover:bg-[var(--koda-accent-hover)] text-white'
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
                <div className="p-5 rounded-2xl bg-[var(--koda-bg)] border border-[var(--koda-border)] space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-xs font-bold text-[var(--koda-text)] uppercase tracking-wider">Display Name</h3>
                      <p className="text-[11px] text-[var(--koda-text-muted)] mt-0.5">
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
                      className="flex-1 px-3.5 py-2 rounded-xl bg-[var(--koda-surface-alt)] border border-[var(--koda-border)] focus:border-[var(--koda-accent)] focus:ring-1 focus:ring-primary text-xs text-[var(--koda-text)] outline-hidden"
                    />
                    <button
                      type="submit"
                      disabled={isSavingName || !name.trim() || name.trim() === user?.name}
                      className="px-4 py-2 bg-[var(--koda-accent)] hover:bg-[var(--koda-accent-hover)] text-white rounded-xl font-label-xs text-xs font-semibold disabled:opacity-50 transition-colors cursor-pointer shrink-0"
                    >
                      {isSavingName ? 'Saving...' : 'Save Name'}
                    </button>
                  </form>
                </div>

                {/* 2. Email Section with OTP Change Workflow */}
                <div className="p-5 rounded-2xl bg-[var(--koda-bg)] border border-[var(--koda-border)] space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-xs font-bold text-[var(--koda-text)] uppercase tracking-wider">Email Address</h3>
                      <p className="text-[11px] text-[var(--koda-text-muted)] mt-0.5">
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
                      className="flex-1 px-3.5 py-2 rounded-xl bg-[var(--koda-hover)]/50 border border-[var(--koda-border)]/60 text-xs text-[var(--koda-text-muted)] cursor-not-allowed opacity-75"
                    />
                    {!isEditingEmail && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsEditingEmail(true);
                          setEmailMessage(null);
                        }}
                        className="px-4 py-2 bg-[var(--koda-elevated)] hover:bg-[var(--koda-hover)] text-[var(--koda-text)] border border-[var(--koda-border)] rounded-xl font-label-xs text-xs font-semibold transition-colors cursor-pointer shrink-0"
                      >
                        Change Email
                      </button>
                    )}
                  </div>

                  {/* Step 1: Input New Email & Request OTP */}
                  {isEditingEmail && !otpSent && (
                    <form onSubmit={handleRequestOtp} className="pt-2 border-t border-[var(--koda-border)]/60 space-y-3">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-medium text-[var(--koda-text)]">Enter New Email Address</label>
                        <button
                          type="button"
                          onClick={() => {
                            setIsEditingEmail(false);
                            setNewEmail('');
                            setEmailMessage(null);
                          }}
                          className="text-[11px] text-[var(--koda-text-muted)] hover:text-[var(--koda-text)] cursor-pointer"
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
                          className="flex-1 px-3.5 py-2 rounded-xl bg-[var(--koda-surface-alt)] border border-[var(--koda-border)] focus:border-[var(--koda-accent)] focus:ring-1 focus:ring-primary text-xs text-[var(--koda-text)] outline-hidden"
                        />
                        <button
                          type="submit"
                          disabled={isSendingOtp || !newEmail.trim()}
                          className="px-4 py-2 bg-[var(--koda-accent)] hover:bg-[var(--koda-accent-hover)] text-white rounded-xl font-label-xs text-xs font-semibold disabled:opacity-50 transition-colors cursor-pointer shrink-0"
                        >
                          {isSendingOtp ? 'Sending Code...' : 'Send Verification OTP'}
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Step 2: OTP Verification */}
                  {isEditingEmail && otpSent && (
                    <form onSubmit={handleVerifyEmail} className="pt-2 border-t border-[var(--koda-border)]/60 space-y-3">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-medium text-[var(--koda-text)]">
                          Enter 6-Digit OTP Code sent to <strong className="text-[var(--koda-accent)]">{newEmail}</strong>
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setOtpSent(false);
                            setOtpCode('');
                            setEmailMessage(null);
                          }}
                          className="text-[11px] text-[var(--koda-text-muted)] hover:text-[var(--koda-text)] cursor-pointer"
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
                          className="w-36 text-center font-mono tracking-widest text-sm px-3.5 py-2 rounded-xl bg-[var(--koda-surface-alt)] border border-[var(--koda-border)] focus:border-[var(--koda-accent)] focus:ring-1 focus:ring-primary text-[var(--koda-text)] outline-hidden"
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
                <div className="p-5 rounded-2xl bg-[var(--koda-bg)] border border-[var(--koda-border)] space-y-4">
                  <div>
                    <h3 className="text-xs font-bold text-[var(--koda-text)] uppercase tracking-wider">Change Password</h3>
                    <p className="text-[11px] text-[var(--koda-text-muted)] mt-0.5">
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
                      <label className="text-[11px] font-medium text-[var(--koda-text-muted)] block mb-1">
                        Current Password
                      </label>
                      <div className="relative">
                        <input
                          type={showOldPass ? 'text' : 'password'}
                          required
                          value={oldPassword}
                          onChange={(e) => setOldPassword(e.target.value)}
                          placeholder="••••••••"
                          className="w-full px-3.5 py-2 pr-10 rounded-xl bg-[var(--koda-surface-alt)] border border-[var(--koda-border)] focus:border-[var(--koda-accent)] focus:ring-1 focus:ring-primary text-xs text-[var(--koda-text)] outline-hidden"
                        />
                        <button
                          type="button"
                          onClick={() => setShowOldPass(!showOldPass)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--koda-text-muted)] hover:text-[var(--koda-text)] cursor-pointer"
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
                        <label className="text-[11px] font-medium text-[var(--koda-text-muted)] block mb-1">
                          New Password
                        </label>
                        <div className="relative">
                          <input
                            type={showNewPass ? 'text' : 'password'}
                            required
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder="••••••••"
                            className="w-full px-3.5 py-2 pr-10 rounded-xl bg-[var(--koda-surface-alt)] border border-[var(--koda-border)] focus:border-[var(--koda-accent)] focus:ring-1 focus:ring-primary text-xs text-[var(--koda-text)] outline-hidden"
                          />
                          <button
                            type="button"
                            onClick={() => setShowNewPass(!showNewPass)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--koda-text-muted)] hover:text-[var(--koda-text)] cursor-pointer"
                          >
                            <span className="material-symbols-outlined text-[16px]">
                              {showNewPass ? 'visibility_off' : 'visibility'}
                            </span>
                          </button>
                        </div>
                      </div>

                      {/* Confirm New Password */}
                      <div>
                        <label className="text-[11px] font-medium text-[var(--koda-text-muted)] block mb-1">
                          Confirm New Password
                        </label>
                        <div className="relative">
                          <input
                            type={showConfirmPass ? 'text' : 'password'}
                            required
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            placeholder="••••••••"
                            className="w-full px-3.5 py-2 pr-10 rounded-xl bg-[var(--koda-surface-alt)] border border-[var(--koda-border)] focus:border-[var(--koda-accent)] focus:ring-1 focus:ring-primary text-xs text-[var(--koda-text)] outline-hidden"
                          />
                          <button
                            type="button"
                            onClick={() => setShowConfirmPass(!showConfirmPass)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--koda-text-muted)] hover:text-[var(--koda-text)] cursor-pointer"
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
                        className="px-4 py-2 bg-[var(--koda-accent)] hover:bg-[var(--koda-accent-hover)] text-white rounded-xl font-label-xs text-xs font-semibold disabled:opacity-50 transition-colors cursor-pointer"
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
                  <h2 className="font-headline-sm text-lg font-bold text-[var(--koda-text)]">About Koda API</h2>
                  <p className="text-xs text-[var(--koda-text-muted)] mt-1">
                    Application information, version details, and release notes.
                  </p>
                </div>

                {/* Main Software Card */}
                <div className="p-6 rounded-2xl bg-[var(--koda-bg)] border border-[var(--koda-border)] flex flex-col sm:flex-row items-start sm:items-center gap-5">
                  <div className="w-16 h-16 rounded-2xl bg-[var(--koda-elevated)] border border-[var(--koda-border)] flex items-center justify-center p-2 shrink-0 shadow-sm">
                    <img src={logoImg} alt="Koda API Logo" className="w-12 h-12 object-contain" />
                  </div>

                  <div className="space-y-1.5 flex-1">
                    <div className="flex items-center gap-2.5">
                      <h3 className="font-headline-sm text-base font-bold text-[var(--koda-text)]">Koda API Desktop</h3>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-[var(--koda-accent)]/10 text-[var(--koda-accent)] border border-[var(--koda-accent)]/20">
                        v{APP_VERSION}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
                        Stable Release
                      </span>
                    </div>
                    <p className="text-xs text-[var(--koda-text-muted)] leading-relaxed">
                      Next-generation local-first API client, secure collaborative workspaces, and zero-trust microservice orchestration tool.
                    </p>
                  </div>
                </div>

                {/* App Information Card */}
                <div className="p-5 rounded-2xl bg-[var(--koda-bg)] border border-[var(--koda-border)] space-y-3">
                  <h3 className="text-xs font-bold text-[var(--koda-text)] uppercase tracking-wider">
                    Application Details
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="p-3 rounded-xl bg-[var(--koda-surface-alt)] border border-[var(--koda-border)]/60">
                      <span className="text-[var(--koda-text-muted)] text-[11px] block">Client Version</span>
                      <span className="font-mono text-[var(--koda-text)] font-semibold">{APP_VERSION}</span>
                    </div>
                    <div className="p-3 rounded-xl bg-[var(--koda-surface-alt)] border border-[var(--koda-border)]/60">
                      <span className="text-[var(--koda-text-muted)] text-[11px] block">Update Channel</span>
                      <span className="text-[var(--koda-text)] font-semibold">Stable</span>
                    </div>
                  </div>
                </div>

                {/* Software Update Card */}
                <div className="p-5 rounded-2xl bg-[var(--koda-bg)] border border-[var(--koda-border)] space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-xs font-bold text-[var(--koda-text)] uppercase tracking-wider">
                        Software Update
                      </h3>
                      <p className="text-xs text-[var(--koda-text-muted)] mt-0.5">
                        {updateCheckError ? (
                          <span className="text-error">{updateCheckError}</span>
                        ) : updateCheckInfo ? (
                          updateCheckInfo.update_available ? (
                            <span className="text-[var(--koda-accent)] font-medium">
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
                          className="px-3.5 py-2 rounded-xl bg-[var(--koda-accent)] hover:bg-[var(--koda-accent-hover)] text-white text-xs font-semibold transition-colors cursor-pointer"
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
                        className="px-3.5 py-2 rounded-xl bg-[var(--koda-elevated)] hover:bg-[var(--koda-hover)] border border-[var(--koda-border)] text-[var(--koda-text)] text-xs font-semibold disabled:opacity-50 transition-colors cursor-pointer flex items-center gap-1.5"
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
                <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-[var(--koda-bg)] border border-[var(--koda-border)]">
                  <div>
                    <h4 className="text-xs font-semibold text-[var(--koda-text)]">
                      Check for updates automatically on startup
                    </h4>
                    <p className="text-[11px] text-[var(--koda-text-muted)] mt-0.5 leading-relaxed">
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
                        : 'bg-[var(--koda-elevated)] border-[var(--koda-border)] text-[var(--koda-text-muted)] hover:text-[var(--koda-text)]'
                    }`}
                  >
                    {checkUpdatesOnStartup ? 'Enabled' : 'Disabled'}
                  </button>
                </div>

                {/* Periodic Update Check Preference */}
                <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-[var(--koda-bg)] border border-[var(--koda-border)]">
                  <div>
                    <h4 className="text-xs font-semibold text-[var(--koda-text)]">
                      Check for updates periodically (every 10 minutes)
                    </h4>
                    <p className="text-[11px] text-[var(--koda-text-muted)] mt-0.5 leading-relaxed">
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
                        : 'bg-[var(--koda-elevated)] border-[var(--koda-border)] text-[var(--koda-text-muted)] hover:text-[var(--koda-text)]'
                    }`}
                  >
                    {checkUpdatesPeriodically ? 'Enabled' : 'Disabled'}
                  </button>
                </div>

                {/* Cryptography & Security Card */}
                <div className="p-5 rounded-2xl bg-[var(--koda-bg)] border border-[var(--koda-border)] space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-[var(--koda-accent)] text-[18px]">enhanced_encryption</span>
                    <h3 className="text-xs font-bold text-[var(--koda-text)] uppercase tracking-wider">
                      Security & Privacy
                    </h3>
                  </div>
                  <p className="text-xs text-[var(--koda-text-muted)] leading-relaxed">
                    Koda API utilizes zero-knowledge end-to-end data encryption. Your workspace keys and requests are encrypted on your local machine and never transmitted in plaintext.
                  </p>
                </div>

                {/* Footer Copyright */}
                <div className="pt-4 text-center text-[11px] font-mono text-[var(--koda-text-muted)]/70">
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
