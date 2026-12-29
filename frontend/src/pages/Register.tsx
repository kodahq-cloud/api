import React, { useState } from 'react';
import { isNativeGoogleSignInAvailable, nativeGoogleOAuthLogin } from '../utils/nativeGoogleAuth';
import {
  Register as apiRegister,
  Login as apiLogin,
  OAuthLogin as apiOAuthLogin,
} from '../../bindings/github.com/kodahq-cloud/api/app';
import { OTPModal } from '../components/OTPModal';
import { RecoveryCodeModal } from '../components/RecoveryCodeModal';
import { GoogleLogo, GitHubLogo } from '../components/icons/OAuthIcons';
import { getErrorMessage } from '../utils/error';
import logoImg from '../assets/images/logo.png';

interface RegisterProps {
  onSuccess?: () => void;
  onOAuthSuccess?: (user: any) => void;
  onNavigateLogin: () => void;
}

export const Register: React.FC<RegisterProps> = ({ onSuccess, onOAuthSuccess, onNavigateLogin }) => {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState<'google' | 'github' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recoveryCode, setRecoveryCode] = useState('');
  const [showRecoveryModal, setShowRecoveryModal] = useState(false);
  const [pendingOAuthUser, setPendingOAuthUser] = useState<any | null>(null);
  const [showOTPModal, setShowOTPModal] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name || !email || !password) {
      setError('Please fill in all required fields.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const resp = await apiRegister(name, email, password);

      if (resp?.recovery_code) {
        setRecoveryCode(resp.recovery_code);
        setShowRecoveryModal(true);
        return;
      }

      // Fallback if recovery code was not returned: show OTP modal directly
      setShowOTPModal(true);
    } catch (err: any) {
      setError(getErrorMessage(err, 'Registration failed. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  const handleOAuthRegister = async (provider: 'google' | 'github') => {
    setOauthLoading(provider);
    setError(null);
    try {
      const resp =
        provider === 'google' && isNativeGoogleSignInAvailable()
          ? await nativeGoogleOAuthLogin<any>()
          : await apiOAuthLogin(provider);
      if (resp?.user && onOAuthSuccess) {
        if (resp.recovery_code) {
          setRecoveryCode(resp.recovery_code);
          setPendingOAuthUser(resp.user);
          setShowRecoveryModal(true);
        } else {
          onOAuthSuccess(resp.user);
        }
      }
    } catch (err: any) {
      setError(getErrorMessage(err, `Failed to continue with ${provider}.`));
    } finally {
      setOauthLoading(null);
    }
  };

  const handleOTPSuccess = async () => {
    setShowOTPModal(false);
    if (email && password && onOAuthSuccess) {
      try {
        setLoading(true);
        const resp = await apiLogin(email, password);
        if (resp?.user) {
          onOAuthSuccess(resp.user);
          return;
        }
      } catch (err: any) {
        setError(getErrorMessage(err, 'Account verified, but auto-login failed. Please sign in.'));
      } finally {
        setLoading(false);
      }
    }
    if (onSuccess) {
      onSuccess();
    } else {
      onNavigateLogin();
    }
  };

  return (
    <div className="relative min-h-screen flex items-center justify-center p-4 bg-surface-alt text-on-background">
      {/* Ambient background glow matching Postman developer theme */}
      <div className="fixed inset-0 z-0 pointer-events-none opacity-30 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-primary/15 via-background to-background"></div>

      <div className="w-full max-w-md bg-surface border border-outline-variant rounded-xl p-8 shadow-2xl shadow-black/50 flex flex-col gap-element-gap z-10">
        {/* Header */}
        <div className="flex flex-col items-center mb-6">
          <div className="size-16 mb-2 flex items-center justify-center">
            <img src={logoImg} alt="Koda API" className="size-16 rounded-2xl shadow-lg shadow-primary/20 object-contain" />
          </div>
          <div className="font-headline-sm text-headline-sm text-on-background mb-unit font-semibold">
            Koda <span className="text-primary font-bold">API</span>
          </div>
          <p className="font-body-sm text-body-sm text-on-surface-variant">Create your developer account</p>
        </div>

        {error && (
          <div className="p-3 bg-error-container/30 border border-error/30 rounded text-error text-body-sm flex items-center gap-2">
            <span className="material-symbols-outlined text-lg">error</span>
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-[16px]">
          {/* Full Name */}
          <div className="flex flex-col gap-unit">
            <label className="font-label-xs text-label-xs text-on-surface" htmlFor="name">
              Full Name
            </label>
            <input
              id="name"
              name="name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="John Doe"
              className="bg-surface border border-outline-variant rounded px-[12px] py-[8px] font-body-md text-on-surface focus:outline-hidden focus:border-primary transition-colors placeholder:text-on-surface-variant/50"
            />
          </div>

          {/* Email Address */}
          <div className="flex flex-col gap-unit">
            <label className="font-label-xs text-label-xs text-on-surface" htmlFor="email">
              Email Address
            </label>
            <input
              id="email"
              name="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="developer@example.com"
              className="bg-surface border border-outline-variant rounded px-[12px] py-[8px] font-body-md text-on-surface focus:outline-hidden focus:border-primary transition-colors placeholder:text-on-surface-variant/50"
            />
          </div>

          {/* Password */}
          <div className="flex flex-col gap-unit">
            <label className="font-label-xs text-label-xs text-on-surface" htmlFor="password">
              Password
            </label>
            <div className="relative w-full">
              <input
                id="password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="bg-surface border border-outline-variant rounded px-[12px] py-[8px] w-full pr-[40px] font-body-md text-on-surface focus:outline-hidden focus:border-primary transition-colors placeholder:text-on-surface-variant/50"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-[8px] top-1/2 -translate-y-1/2 text-on-surface-variant hover:text-primary transition-colors focus:outline-hidden flex items-center justify-center p-unit"
              >
                <span className="material-symbols-outlined text-xl">
                  {showPassword ? 'visibility_off' : 'visibility'}
                </span>
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-primary text-on-primary font-headline-sm text-body-md py-[10px] rounded hover:bg-primary-fixed transition-colors mt-element-gap flex items-center justify-center gap-2 shadow-sm font-semibold"
          >
            {loading ? (
              <span className="material-symbols-outlined animate-spin text-lg">progress_activity</span>
            ) : (
              <span>Register</span>
            )}
          </button>
        </form>

        <div className="relative my-3 flex items-center justify-center">
          <div className="border-t border-outline-variant/60 w-full"></div>
          <span className="bg-surface px-2 text-label text-on-surface-variant uppercase tracking-wider font-medium">
            or
          </span>
          <div className="border-t border-outline-variant/60 w-full"></div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={loading || oauthLoading !== null}
            onClick={() => handleOAuthRegister('google')}
            className="w-full bg-surface hover:bg-surface-container-high border border-outline-variant hover:border-primary/50 text-on-surface font-label-xs text-xs py-2 px-3 rounded flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
          >
            {oauthLoading === 'google' ? (
              <span className="material-symbols-outlined animate-spin text-base">progress_activity</span>
            ) : (
              <>
                <GoogleLogo className="size-4" />
                <span className="font-semibold">Google</span>
              </>
            )}
          </button>
          <button
            type="button"
            disabled={loading || oauthLoading !== null}
            onClick={() => handleOAuthRegister('github')}
            className="w-full bg-surface hover:bg-surface-container-high border border-outline-variant hover:border-primary/50 text-on-surface font-label-xs text-xs py-2 px-3 rounded flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
          >
            {oauthLoading === 'github' ? (
              <span className="material-symbols-outlined animate-spin text-base">progress_activity</span>
            ) : (
              <>
                <GitHubLogo className="size-4" />
                <span className="font-semibold">GitHub</span>
              </>
            )}
          </button>
        </div>

        <div className="mt-[24px] text-center font-body-sm text-body-sm">
          <span className="text-on-surface-variant">Already have an account?</span>
          <button
            onClick={onNavigateLogin}
            className="text-primary hover:underline ml-1 font-medium"
          >
            Login
          </button>
        </div>
      </div>

      {/* Recovery Code Backup Modal */}
      <RecoveryCodeModal
        isOpen={showRecoveryModal}
        email={pendingOAuthUser?.email || email}
        recoveryCode={recoveryCode}
        continueLabel={pendingOAuthUser ? 'Continue to Koda API' : 'Continue to Email Verification'}
        onContinue={() => {
          setShowRecoveryModal(false);
          if (pendingOAuthUser && onOAuthSuccess) {
            const u = pendingOAuthUser;
            setPendingOAuthUser(null);
            onOAuthSuccess(u);
          } else {
            setShowOTPModal(true);
          }
        }}
      />

      {/* OTP Verification Modal */}
      <OTPModal
        isOpen={showOTPModal}
        email={email}
        onSuccess={handleOTPSuccess}
        onClose={() => {
          setShowOTPModal(false);
          onNavigateLogin();
        }}
      />
    </div>
  );
};

export default Register;
