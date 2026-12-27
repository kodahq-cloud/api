import React, { useState } from 'react';
import { isNativeGoogleSignInAvailable, nativeGoogleOAuthLogin } from '../utils/nativeGoogleAuth';
import {
  Login as apiLogin,
  OAuthLogin as apiOAuthLogin,
} from '../../bindings/github.com/kodahq-cloud/api/app';
import { OTPModal } from '../components/OTPModal';
import { RecoveryCodeModal } from '../components/RecoveryCodeModal';
import { GoogleLogo, GitHubLogo } from '../components/icons/OAuthIcons';
import { getErrorMessage } from '../utils/error';
import logoImg from '../assets/images/logo.png';
import { useI18n } from '../utils/i18n';
import { toggleTheme } from '../utils/theme';

interface LoginProps {
  onSuccess: (user: any) => void;
  onNavigateRegister: () => void;
  onNavigateForgotPassword: () => void;
  initialError?: string | null;
}

export const Login: React.FC<LoginProps> = ({
  onSuccess,
  onNavigateRegister,
  onNavigateForgotPassword,
  initialError,
}) => {
  const { t } = useI18n();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState<'google' | 'github' | null>(null);
  const [error, setError] = useState<string | null>(initialError || null);
  const [showOTPModal, setShowOTPModal] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState('');
  const [pendingOAuthUser, setPendingOAuthUser] = useState<any | null>(null);
  const [isDark, setIsDark] = useState(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
  );

  React.useEffect(() => {
    const observer = new MutationObserver(() => {
      setIsDark(document.documentElement.classList.contains('dark'));
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  React.useEffect(() => {
    if (initialError) {
      setError(initialError);
    }
  }, [initialError]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) {
      setError('Please fill in all fields.');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const resp = await apiLogin(email, password);
      onSuccess(resp?.user);
    } catch (err: any) {
      const msg = getErrorMessage(err, 'Invalid email or password.');
      if (
        msg.toLowerCase().includes('belum diverifikasi') ||
        msg.toLowerCase().includes('unverified') ||
        msg.toLowerCase().includes('otp')
      ) {
        setShowOTPModal(true);
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleOAuthLogin = async (provider: 'google' | 'github') => {
    setOauthLoading(provider);
    setError(null);
    try {
      const resp =
        provider === 'google' && isNativeGoogleSignInAvailable()
          ? await nativeGoogleOAuthLogin<any>()
          : await apiOAuthLogin(provider);
      if (resp?.user) {
        if (resp.recovery_code) {
          setRecoveryCode(resp.recovery_code);
          setPendingOAuthUser(resp.user);
        } else {
          onSuccess(resp.user);
        }
      }
    } catch (err: any) {
      setError(getErrorMessage(err, `Failed to sign in with ${provider}.`));
    } finally {
      setOauthLoading(null);
    }
  };

  const handleOTPSuccess = async () => {
    setShowOTPModal(false);
    try {
      setLoading(true);
      const resp = await apiLogin(email, password);
      onSuccess(resp?.user);
    } catch (err: any) {
      setError(getErrorMessage(err, 'Login failed after verification.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen flex items-center justify-center p-4 bg-background text-on-background">
      {/* Ambient background glow matching Postman developer theme */}
      <div className="fixed inset-0 z-0 pointer-events-none opacity-30 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-primary/15 via-background to-background"></div>

      <main className="w-full max-w-[400px] px-container-padding z-10">
        {/* Logo / Brand Header */}
        <div className="flex flex-col items-center mb-8">
          <div className="w-20 h-20 mb-3 flex items-center justify-center">
            <img src={logoImg} alt="Koda API" className="w-20 h-20 rounded-2xl shadow-xl shadow-primary/20 object-contain" />
          </div>
          <h1 className="font-headline-sm text-headline-sm text-on-background font-semibold">
            Koda <span className="text-primary font-bold">API</span>
          </h1>
          <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">Unified API Development, Mocking &amp; Testing Suite</p>
        </div>

        {/* Login Card */}
        <div className="bg-surface-container-low border border-outline-variant rounded-xl p-6 shadow-2xl shadow-black/50">
          {error && (
            <div className="mb-4 p-3 bg-error-container/30 border border-error/30 rounded text-error text-body-sm flex items-center gap-2">
              <span className="material-symbols-outlined text-[18px]">error</span>
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Email Field */}
            <div className="space-y-1">
              <label className="block font-label-xs text-label-xs text-on-surface-variant" htmlFor="email">
                Email
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <span className="material-symbols-outlined text-on-surface-variant text-[16px]">mail</span>
                </div>
                <input
                  id="email"
                  name="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="developer@company.com"
                  className="block w-full pl-9 pr-3 py-2 bg-surface border border-outline-variant rounded text-on-surface font-code-md text-code-md placeholder:text-on-surface-variant/50 focus:ring-1 focus:ring-primary focus:border-primary focus:outline-none transition-colors"
                />
              </div>
            </div>

            {/* Password Field */}
            <div className="relative flex flex-col gap-1">
              <label className="block font-label-xs text-label-xs text-on-surface-variant" htmlFor="password">
                Password
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <span className="material-symbols-outlined text-on-surface-variant text-[16px]">lock</span>
                </div>
                <input
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="block w-full pl-9 pr-9 py-2 bg-surface border border-outline-variant rounded text-on-surface font-code-md text-code-md placeholder:text-on-surface-variant/50 focus:ring-1 focus:ring-primary focus:border-primary focus:outline-none transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute inset-y-0 right-0 pr-3 flex items-center text-on-surface-variant hover:text-primary transition-colors"
                >
                  <span className="material-symbols-outlined text-[16px]">
                    {showPassword ? 'visibility_off' : 'visibility'}
                  </span>
                </button>
              </div>
              <button
                type="button"
                onClick={onNavigateForgotPassword}
                className="absolute top-0 right-0 font-label-xs text-label-xs text-primary hover:text-primary-fixed transition-colors"
              >
                Forgot?
              </button>
            </div>

            {/* Submit Button */}
            <div className="mt-6 space-y-2">
              <button
                type="submit"
                disabled={loading || oauthLoading !== null}
                className="w-full bg-primary hover:bg-primary-fixed text-on-primary font-label-xs text-label-xs py-2.5 px-4 rounded flex items-center justify-center gap-2 transition-colors focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2 focus:ring-offset-surface-container-low shadow-sm disabled:opacity-50"
              >
                {loading ? (
                  <span className="material-symbols-outlined animate-spin text-[16px]">progress_activity</span>
                ) : (
                  <>
                    <span>Login</span>
                    <span className="material-symbols-outlined text-[16px]">login</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={onNavigateRegister}
                disabled={loading || oauthLoading !== null}
                className="w-full border border-primary/40 bg-primary/10 hover:bg-primary/20 text-primary font-label-xs text-label-xs py-2.5 px-4 rounded flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50"
              >
                Register
              </button>
            </div>
          </form>

          {/* Divider */}
          <div className="relative my-4 flex items-center justify-center">
            <div className="border-t border-outline-variant/60 w-full"></div>
            <span className="bg-surface-container-low px-2 text-[11px] text-on-surface-variant uppercase tracking-wider font-medium">
              {t('auth.or', 'or')}
            </span>
            <div className="border-t border-outline-variant/60 w-full"></div>
          </div>

          {/* OAuth Login Buttons */}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              disabled={loading || oauthLoading !== null}
              onClick={() => handleOAuthLogin('google')}
              className="w-full bg-surface hover:bg-surface-container-high border border-outline-variant hover:border-primary/50 text-on-surface text-sm font-semibold py-3 px-4 rounded-xl flex items-center justify-center gap-2.5 transition-colors cursor-pointer disabled:opacity-50"
            >
              {oauthLoading === 'google' ? (
                <span className="material-symbols-outlined animate-spin text-[18px]">progress_activity</span>
              ) : (
                <>
                  <GoogleLogo className="w-5 h-5 shrink-0" />
                  <span>Google</span>
                </>
              )}
            </button>
            <button
              type="button"
              disabled={loading || oauthLoading !== null}
              onClick={() => handleOAuthLogin('github')}
              className="w-full bg-surface hover:bg-surface-container-high border border-outline-variant hover:border-primary/50 text-on-surface text-sm font-semibold py-3 px-4 rounded-xl flex items-center justify-center gap-2.5 transition-colors cursor-pointer disabled:opacity-50"
            >
              {oauthLoading === 'github' ? (
                <span className="material-symbols-outlined animate-spin text-[18px]">progress_activity</span>
              ) : (
                <>
                  <GitHubLogo className="w-5 h-5 shrink-0" />
                  <span>GitHub</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Footer Links */}
        <div className="mt-6 text-center space-y-3">

          <div>
            <button
              type="button"
              data-testid="login-theme-toggle"
              onClick={() => {
                const next = toggleTheme();
                setIsDark(next === 'dark');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-surface-container hover:bg-surface-container-high border border-outline-variant text-xs font-medium text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[15px]">
                {isDark ? 'light_mode' : 'dark_mode'}
              </span>
              <span>
                {isDark ? t('nav.switchToLight', 'Light Mode') : t('nav.switchToDark', 'Dark Mode')}
              </span>
            </button>
          </div>
        </div>
      </main>

      {/* Recovery Code Backup Modal if OAuth created new E2EE keys */}
      <RecoveryCodeModal
        isOpen={!!pendingOAuthUser && !!recoveryCode}
        email={pendingOAuthUser?.email || email}
        recoveryCode={recoveryCode}
        continueLabel="Continue to Koda API"
        onContinue={() => {
          const u = pendingOAuthUser;
          setPendingOAuthUser(null);
          setRecoveryCode('');
          if (u) onSuccess(u);
        }}
      />

      {/* OTP Verification Modal if unverified email on login */}
      <OTPModal
        email={email}
        isOpen={showOTPModal}
        onSuccess={handleOTPSuccess}
        onClose={() => setShowOTPModal(false)}
      />
    </div>
  );
};

export default Login;
