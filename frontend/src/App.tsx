import React, { useState, useEffect } from 'react';
import { Login } from './pages/Login';
import { Register } from './pages/Register';
import { ForgotPassword } from './pages/ForgotPassword';
import { Workspace } from './pages/Workspace';
import { Logout, RefreshToken, CheckForUpdate } from '../bindings/github.com/kodahq-cloud/api/app';
import * as domain from '../bindings/github.com/kodahq-cloud/api/internal/domain/models';
import { UpdateModal } from './components/UpdateModal';
import { PlanSelectionModal } from './components/PlanSelectionModal';
import { isUserProActive } from './contexts/WorkspaceAccess';
import { useI18n, Language } from './utils/i18n';
import { applyTheme, ThemeMode } from './utils/theme';
import { useUserStore } from './stores/userStore';
import { FramelessTitleBar } from './components/WindowControls';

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

  useEffect(() => {
    const timer = setTimeout(async () => {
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
    }, 2000);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    // Check if there is an existing active session on startup
    const checkSession = async () => {
      try {
        const user = await useUserStore.getState().fetchCurrentUser();
        if (user && user.email) {
          if (user.language) {
            setLanguage(user.language as Language);
          }
          const storedTheme = localStorage.getItem('koda_api_theme');
          if (user.theme && (!storedTheme || (!user.is_guest && user.theme !== 'system'))) {
            applyTheme(user.theme as ThemeMode);
          }
          setShowPlanOnboarding(shouldPromptPlanSelection(user));
          setCurrentView('workspace');
        }
      } catch (e) {
        // No session active
      } finally {
        setCheckingSession(false);
      }
    };
    checkSession();
  }, [setLanguage]);

  // Listen for global auth expired/invalid token events
  useEffect(() => {
    let isRefreshing = false;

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
      useUserStore.getState().clearUser();
      setAuthExpiredNotice('Session has expired or is invalid. Please log in again.');
      setCurrentView('login');
      isRefreshing = false;
    };

    window.addEventListener('koda-api:auth-expired', handleAuthExpired);
    return () => window.removeEventListener('koda-api:auth-expired', handleAuthExpired);
  }, []);

  if (checkingSession) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <FramelessTitleBar />
        <span className="material-symbols-outlined animate-spin text-primary text-[32px]">
          progress_activity
        </span>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-on-background">
      {currentView !== 'workspace' && <FramelessTitleBar />}
      {currentView === 'login' && (
        <Login
          initialError={authExpiredNotice}
          onSuccess={(user) => {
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
          onNavigateLogin={() => setCurrentView('login')}
        />
      )}

      {currentView === 'forgot-password' && (
        <ForgotPassword
          onSuccess={() => setCurrentView('login')}
          onNavigateLogin={() => setCurrentView('login')}
        />
      )}

      {currentView === 'workspace' && (
        <Workspace
          user={currentUser}
          onUserUpdated={(updatedUser) => useUserStore.getState().setUser(updatedUser)}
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
        isOpen={showPlanOnboarding && currentView === 'workspace'}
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
    </div>
  );
};

export default App;
