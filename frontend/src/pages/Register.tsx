import React, { useState } from 'react';
import {
  Register as apiRegister,
  GetLocalKeyPair as apiGetLocalKeyPair,
} from '../../bindings/github.com/kodahq-cloud/api/app';
import { OTPModal } from '../components/OTPModal';
import { PrivateKeyModal } from '../components/PrivateKeyModal';
import { getErrorMessage } from '../utils/error';
import logoImg from '../assets/images/logo.png';

interface RegisterProps {
  onSuccess?: () => void;
  onNavigateLogin: () => void;
}

export const Register: React.FC<RegisterProps> = ({ onSuccess, onNavigateLogin }) => {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [privateKeyText, setPrivateKeyText] = useState('');
  const [showKeyModal, setShowKeyModal] = useState(false);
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
      await apiRegister(name, email, password);

      // Retrieve generated private key from OS Keychain to show to user
      try {
        const keyMap = await apiGetLocalKeyPair(email);
        if (keyMap?.private_key) {
          setPrivateKeyText(keyMap.private_key);
          setShowKeyModal(true);
          return;
        }
      } catch (keyErr) {
        console.warn('Could not fetch local private key for modal display', keyErr);
      }

      // Fallback if key not found: show OTP modal directly
      setShowOTPModal(true);
    } catch (err: any) {
      setError(getErrorMessage(err, 'Registration failed. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  const handleOTPSuccess = () => {
    setShowOTPModal(false);
    if (onSuccess) {
      onSuccess();
    } else {
      onNavigateLogin();
    }
  };

  return (
    <div className="relative min-h-screen flex items-center justify-center p-4 bg-background text-on-background">
      {/* Ambient background glow matching Postman developer theme */}
      <div className="fixed inset-0 z-0 pointer-events-none opacity-30 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-primary/15 via-background to-background"></div>

      <div className="w-full max-w-md bg-surface-container-low border border-outline-variant rounded-xl p-8 shadow-2xl shadow-black/50 flex flex-col gap-element-gap z-10">
        {/* Header */}
        <div className="flex flex-col items-center mb-6">
          <div className="w-16 h-16 mb-2 flex items-center justify-center">
            <img src={logoImg} alt="Koda API" className="w-16 h-16 rounded-2xl shadow-lg shadow-primary/20 object-contain" />
          </div>
          <div className="font-headline-sm text-headline-sm text-on-background mb-unit font-semibold">
            Koda <span className="text-primary font-bold">API</span>
          </div>
          <p className="font-body-sm text-body-sm text-on-surface-variant">Create your developer account</p>
        </div>

        {error && (
          <div className="p-3 bg-error-container/30 border border-error/30 rounded text-error text-body-sm flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px]">error</span>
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
              className="bg-surface border border-outline-variant rounded px-[12px] py-[8px] font-body-md text-on-surface focus:outline-none focus:border-primary transition-colors placeholder:text-on-surface-variant/50"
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
              className="bg-surface border border-outline-variant rounded px-[12px] py-[8px] font-body-md text-on-surface focus:outline-none focus:border-primary transition-colors placeholder:text-on-surface-variant/50"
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
                className="bg-surface border border-outline-variant rounded px-[12px] py-[8px] w-full pr-[40px] font-body-md text-on-surface focus:outline-none focus:border-primary transition-colors placeholder:text-on-surface-variant/50"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-[8px] top-1/2 -translate-y-1/2 text-on-surface-variant hover:text-primary transition-colors focus:outline-none flex items-center justify-center p-unit"
              >
                <span className="material-symbols-outlined text-[20px]">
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
              <span className="material-symbols-outlined animate-spin text-[18px]">progress_activity</span>
            ) : (
              <span>Register</span>
            )}
          </button>
        </form>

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

      {/* Private Key Backup Modal */}
      <PrivateKeyModal
        isOpen={showKeyModal}
        email={email}
        privateKey={privateKeyText}
        onContinue={() => {
          setShowKeyModal(false);
          setShowOTPModal(true);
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
