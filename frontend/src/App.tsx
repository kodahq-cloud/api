import React, { useState, useEffect } from 'react';
import { MaterialIcon } from './components/icons/MaterialIcon';
import { Login } from './pages/Login';
import { Register } from './pages/Register';
import { ForgotPassword } from './pages/ForgotPassword';
import { Workspace } from './pages/Workspace';
import {
  Logout,
  RefreshToken,
  RefreshCurrentUser,
  CheckForUpdate,
  GetKeyStatus,
  SetupEncryptionKeys,
  ListPendingDeviceApprovals,
  ApproveDeviceRequest,
  RejectDeviceApproval,
} from '../bindings/github.com/kodahq-cloud/api/app';
import * as domain from '../bindings/github.com/kodahq-cloud/api/internal/domain/models';
import { UpdateModal } from './components/UpdateModal';
import { PlanSelectionModal } from './components/PlanSelectionModal';
import { UnlockDeviceModal } from './components/UnlockDeviceModal';
import { RecoveryCodeModal } from './components/RecoveryCodeModal';
import { isUserProActive } from './contexts/WorkspaceAccess';
import { useI18n, Language } from './utils/i18n';
import { applyTheme, ThemeMode } from './utils/theme';
import { useUserStore } from './stores/userStore';
import { FramelessTitleBar } from './components/WindowControls';
import { EventsOn } from './lib/wails';

type ViewMode = 'login' | 'register' | 'forgot-password' | 'workspace';

function getPlanOnboardingKey(user?: domain.User | null): string | null {
  const id = user?.id || user?.email;
  return id ? `koda_api_plan_selected_${id}` : null;
}

function shouldPromptPlanSelection(user?: domain.User | null): boolean {
  if (!user || user.is_guest) return false;
  const key = getPlanOnboardingKey(user);
  if (!key) return false;
  if (isUserProActive(user)) {
    localStorage.setItem(key, 'done');
    return false;
  }
  return !localStorage.getItem(key);
}

export const App: React.FC = () => {
  const { setLanguage } = useI18n();
  const [currentView, setCurrentView] = useState<ViewMode>('login');
  const currentUser = useUserStore((state) => state.user);
  const [checkingSession, setCheckingSession] = useState(true);
  const [authExpiredNotice, setAuthExpiredNotice] = useState<string | null>(null);
  const [availableUpdate, setAvailableUpdate] = useState<domain.UpdateInfo | null>(null);
  const [isUpdateModalOpen, setIsUpdateModalOpen] = useState(false);
  const [showPlanOnboarding, setShowPlanOnboarding] = useState(false);
  const [keyStatus, setKeyStatus] = useState<'unlocked' | 'needs_unlock' | 'needs_setup'>('unlocked');
  const [setupRecoveryCode, setSetupRecoveryCode] = useState<string | null>(null);
  const [pendingApproval, setPendingApproval] = useState<domain.DeviceApprovalInfo | null>(null);
  const [approvalBusy, setApprovalBusy] = useState(false);

  const syncKeyStatus = async (user?: domain.User | null) => {
    if (!user || user.is_guest) {
      setKeyStatus('unlocked');
      return;
    }
    try {
      if (typeof GetKeyStatus === 'function') {
        const status = await GetKeyStatus();
        if (status === 'needs_setup') {
          setKeyStatus('needs_setup');
          if (typeof SetupEncryptionKeys === 'function') {
            const code = await SetupEncryptionKeys();
            setSetupRecoveryCode(code);
          }
          return;
        }
        if (status === 'needs_unlock') {
          setKeyStatus('needs_unlock');
          return;
        }
      }
    } catch (e) {
      console.warn('Failed to check key status:', e);
    }
    setKeyStatus('unlocked');
  };

  const [checkUpdatesPeriodically, setCheckUpdatesPeriodically] = useState<boolean>(() => {
    try {
      return localStorage.getItem('koda_api_check_updates_periodic') !== 'false';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    const onPrefsChanged = () => {
      try {
        setCheckUpdatesPeriodically(localStorage.getItem('koda_api_check_updates_periodic') !== 'false');
      } catch {
        setCheckUpdatesPeriodically(true);
      }
    };
    window.addEventListener('koda-api:update-prefs-changed', onPrefsChanged);
    return () => window.removeEventListener('koda-api:update-prefs-changed', onPrefsChanged);
  }, []);

  useEffect(() => {
    const timer = setTimeout(async () => {
      try {
        if (localStorage.getItem('koda_api_check_updates_startup') === 'false') return;
        if (typeof CheckForUpdate === 'function') {
          const info = await CheckForUpdate();
          if (info && info.update_available) {
            setAvailableUpdate(info);
            setIsUpdateModalOpen(true);
          }
        }
      } catch {
        // Ignore background update check errors (e.g. offline mode)
      }
    }, 2000);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!checkUpdatesPeriodically) return;
    const interval = setInterval(async () => {
      try {
        if (typeof CheckForUpdate === 'function') {
          const info = await CheckForUpdate();
          if (info && info.update_available) {
            setAvailableUpdate(info);
            setIsUpdateModalOpen(true);
          }
        }
      } catch {
        // Ignore background update check errors (e.g. offline mode)
      }
    }, 10 * 60 * 1000);
    return () => clearInterval(interval);
  }, [checkUpdatesPeriodically]);

  useEffect(() => {
    // Check if there is an existing active session on startup
    const checkSession = async () => {
      try {
        const user = await useUserStore.getState().fetchCurrentUser();
        if (user && user.is_guest) {
          useUserStore.getState().clearUser();
        } else if (user && user.email) {
          if (user.language) {
            setLanguage(user.language as Language);
          }
          const storedTheme = localStorage.getItem('koda_api_theme');
          if (user.theme && (!storedTheme || (!user.is_guest && user.theme !== 'system'))) {
            applyTheme(user.theme as ThemeMode);
          }
          setShowPlanOnboarding(shouldPromptPlanSelection(user));
          await syncKeyStatus(user);
          setCurrentView('workspace');

          // Sync latest plan/subscription status from server in the background on startup
          if (typeof RefreshCurrentUser === 'function') {
            RefreshCurrentUser()
              .then((refreshed) => {
                if (refreshed && refreshed.email) {
                  useUserStore.getState().setUser(refreshed);
                  setShowPlanOnboarding(shouldPromptPlanSelection(refreshed));
                }
              })
              .catch(() => {
                // Keep cached session user when offline or server is unreachable
              });
          }
        }
      } catch (e) {
        // No session active
      } finally {
        setCheckingSession(false);
      }
    };
    checkSession();
  }, [setLanguage]);

  // Poll for incoming device approval requests when this device is unlocked
  useEffect(() => {
    if (
      currentView !== 'workspace' ||
      keyStatus !== 'unlocked' ||
      !currentUser ||
      currentUser.is_guest ||
      typeof ListPendingDeviceApprovals !== 'function'
    ) {
      return;
    }
    const checkApprovals = async () => {
      try {
        const list = await ListPendingDeviceApprovals();
        if (list && list.length > 0) {
          setPendingApproval(list[0]);
        } else {
          setPendingApproval(null);
        }
      } catch {
        // ignore polling errors
      }
    };
    checkApprovals();
    const timer = setInterval(checkApprovals, 8000);
    return () => clearInterval(timer);
  }, [currentView, keyStatus, currentUser]);

  // Listen for global auth expired/invalid token events
  useEffect(() => {
    let isRefreshing = false;

    const redirectToLogin = () => {
      useUserStore.getState().clearUser();
      setAuthExpiredNotice('Session has expired or is invalid. Please log in again.');
      setCurrentView('login');
    };

    const handleAuthExpired = async () => {
      if (isRefreshing) return;
      isRefreshing = true;

      // 1. Try requesting a new access token using the stored refresh token
      try {
        if (typeof RefreshToken === 'function') {
          await RefreshToken();
          // Token refresh succeeded, keep user logged in
          isRefreshing = false;
          return;
        }
      } catch (refreshErr) {
        console.warn('Token refresh failed:', refreshErr);
      }

      // 2. If token refresh failed, proceed to logout
      try {
        await Logout();
      } catch {
        // ignore
      }
      redirectToLogin();
      isRefreshing = false;
    };

    // Backend emits auth:expired after refresh token has already failed and session is cleared
    const unsubBackendExpired = EventsOn('auth:expired', redirectToLogin);
    window.addEventListener('koda-api:auth-expired', handleAuthExpired);
    return () => {
      unsubBackendExpired();
      window.removeEventListener('koda-api:auth-expired', handleAuthExpired);
    };
  }, []);

  if (checkingSession) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <FramelessTitleBar />
        <MaterialIcon name="progress_activity" className="animate-spin text-primary text-icon-2xl" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-on-background">
      {currentView !== 'workspace' && <FramelessTitleBar />}
      {currentView === 'login' && (
        <Login
          initialError={authExpiredNotice}
          onSuccess={async (user) => {
            setAuthExpiredNotice(null);
            useUserStore.getState().setUser(user);
            if (user?.language) {
              setLanguage(user.language as Language);
            }
            const storedTheme = localStorage.getItem('koda_api_theme');
            if (user?.theme && (!storedTheme || (!user?.is_guest && user.theme !== 'system'))) {
              applyTheme(user.theme as ThemeMode);
            }
            setShowPlanOnboarding(shouldPromptPlanSelection(user));
            await syncKeyStatus(user);
            setCurrentView('workspace');
          }}
          onNavigateRegister={() => {
            setAuthExpiredNotice(null);
            setCurrentView('register');
          }}
          onNavigateForgotPassword={() => {
            setAuthExpiredNotice(null);
            setCurrentView('forgot-password');
          }}
        />
      )}

      {currentView === 'register' && (
        <Register
          onSuccess={() => setCurrentView('login')}
          onOAuthSuccess={async (user) => {
            setAuthExpiredNotice(null);
            useUserStore.getState().setUser(user);
            if (user?.language) {
              setLanguage(user.language as Language);
            }
            setShowPlanOnboarding(shouldPromptPlanSelection(user));
            await syncKeyStatus(user);
            setCurrentView('workspace');
          }}
          onNavigateLogin={() => setCurrentView('login')}
        />
      )}

      {currentView === 'forgot-password' && (
        <ForgotPassword
          onSuccess={() => setCurrentView('login')}
          onNavigateLogin={() => setCurrentView('login')}
        />
      )}

      {currentView === 'workspace' && keyStatus === 'unlocked' && (
        <Workspace
          user={currentUser}
          onUserUpdated={(updatedUser) => useUserStore.getState().setUser(updatedUser)}
          updateInfo={availableUpdate}
          isUpdateModalOpen={isUpdateModalOpen}
          onOpenUpdate={() => setIsUpdateModalOpen(true)}
          onLogout={async () => {
            await useUserStore.getState().logout();
            setAuthExpiredNotice(null);
            setCurrentView('login');
          }}
        />
      )}

      <UpdateModal
        isOpen={isUpdateModalOpen}
        updateInfo={availableUpdate}
        onClose={() => setIsUpdateModalOpen(false)}
      />

      <PlanSelectionModal
        isOpen={showPlanOnboarding && currentView === 'workspace' && keyStatus === 'unlocked'}
        includeFree={true}
        isOnboarding={true}
        onSelectFree={() => {
          const key = getPlanOnboardingKey(currentUser);
          if (key) localStorage.setItem(key, 'done');
          setShowPlanOnboarding(false);
        }}
        onPaymentCompleted={(updatedUser) => {
          const key = getPlanOnboardingKey(updatedUser || currentUser);
          if (key) localStorage.setItem(key, 'done');
          if (updatedUser) {
            useUserStore.getState().setUser(updatedUser);
          }
          setShowPlanOnboarding(false);
        }}
      />

      {setupRecoveryCode && currentUser && (
        <RecoveryCodeModal
          isOpen={true}
          email={currentUser.email}
          recoveryCode={setupRecoveryCode}
          continueLabel="Enter Workspace"
          onContinue={() => {
            setSetupRecoveryCode(null);
            setKeyStatus('unlocked');
          }}
        />
      )}

      {currentView === 'workspace' && keyStatus === 'needs_unlock' && currentUser && (
        <UnlockDeviceModal
          isOpen={true}
          email={currentUser.email}
          onUnlocked={() => setKeyStatus('unlocked')}
          onLogout={async () => {
            await useUserStore.getState().logout();
            setKeyStatus('unlocked');
            setCurrentView('login');
          }}
        />
      )}

      {pendingApproval && currentView === 'workspace' && keyStatus === 'unlocked' && (
        <div className="fixed bottom-4 right-4 z-50 max-w-sm w-full bg-surface-container-low border border-primary/40 rounded-xl p-4 shadow-2xl flex flex-col gap-3">
          <div className="flex items-start gap-2.5">
            <MaterialIcon name="devices" className="text-primary text-icon-lg" />
            <div className="flex-1 min-w-0">
              <h4 className="text-sm font-semibold text-on-surface">New Device Login Request</h4>
              <p className="text-xs text-on-surface-variant mt-0.5">
                <span className="font-medium text-on-surface">{pendingApproval.device_name}</span> wants to unlock your encryption key.
              </p>
              <div className="mt-2 inline-block px-2.5 py-1 bg-surface border border-outline-variant rounded font-mono text-sm font-bold text-primary tracking-widest">
                {pendingApproval.verification_code}
              </div>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={approvalBusy}
              onClick={async () => {
                setApprovalBusy(true);
                try {
                  await RejectDeviceApproval(pendingApproval.id);
                  setPendingApproval(null);
                } finally {
                  setApprovalBusy(false);
                }
              }}
              className="px-3 py-1.5 rounded bg-surface border border-outline-variant text-xs text-on-surface hover:bg-surface-container-high cursor-pointer"
            >
              Reject
            </button>
            <button
              type="button"
              disabled={approvalBusy}
              onClick={async () => {
                setApprovalBusy(true);
                try {
                  await ApproveDeviceRequest(pendingApproval.id, pendingApproval.temp_public_key);
                  setPendingApproval(null);
                } finally {
                  setApprovalBusy(false);
                }
              }}
              className="px-3 py-1.5 rounded bg-primary text-on-primary text-xs font-semibold hover:bg-primary-fixed cursor-pointer"
            >
              {approvalBusy ? 'Approving...' : 'Approve'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
