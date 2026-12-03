import React, { useState, useRef, useEffect } from 'react';
import { VerifyOTP, ResendOTP } from '../../bindings/github.com/kodahq-cloud/api/app';
import logoImg from '../assets/images/logo.png';
import { getErrorMessage } from '../utils/error';

interface OTPModalProps {
  email: string;
  isOpen: boolean;
  onSuccess: () => void;
  onClose: () => void;
}

export const OTPModal: React.FC<OTPModalProps> = ({ email, isOpen, onSuccess, onClose }) => {
  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(180);
  const inputsRef = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    if (isOpen) {
      setDigits(['', '', '', '', '', '']);
      setError(null);
      setSuccessMsg(null);
      setCooldown(180);
      setTimeout(() => inputsRef.current[0]?.focus(), 100);
    }
  }, [isOpen]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    if (cooldown > 0) {
      timer = setTimeout(() => setCooldown(cooldown - 1), 1000);
    }
    return () => clearTimeout(timer);
  }, [cooldown]);

  if (!isOpen) return null;

  const handleChange = (index: number, value: string) => {
    if (!/^\d*$/.test(value)) return;
    const newDigits = [...digits];
    newDigits[index] = value.slice(-1);
    setDigits(newDigits);

    if (value && index < 5) {
      inputsRef.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      inputsRef.current[index - 1]?.focus();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const paste = e.clipboardData.getData('text').trim();
    if (/^\d{6}$/.test(paste)) {
      const pasteDigits = paste.split('');
      setDigits(pasteDigits);
      inputsRef.current[5]?.focus();
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    const otp = digits.join('');
    if (otp.length !== 6) {
      setError('Please enter all 6 digits of the OTP.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      await VerifyOTP(email, otp);
      setSuccessMsg('Account verified successfully!');
      setTimeout(() => {
        onSuccess();
      }, 1000);
    } catch (err: any) {
      setError(getErrorMessage(err, 'Verification failed. Please check the code.'));
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (cooldown > 0 || resending) return;
    setResending(true);
    setError(null);
    try {
      await ResendOTP(email);
      setSuccessMsg('New OTP has been sent to your email.');
      setCooldown(180);
    } catch (err: any) {
      setError(getErrorMessage(err, 'Failed to resend OTP.'));
    } finally {
      setResending(false);
    }
  };

  const formatCooldown = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    if (m > 0) {
      return `${m}m ${s > 0 ? `${s}s` : ''}`.trim();
    }
    return `${s}s`;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in">
      <div className="w-full max-w-[420px] bg-surface-container border border-outline-variant rounded-xl shadow-2xl p-6 relative">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-on-surface-variant hover:text-on-surface transition-colors"
        >
          <span className="material-symbols-outlined text-[20px]">close</span>
        </button>

        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-14 h-14 flex items-center justify-center mb-3">
            <img src={logoImg} alt="Koda API" className="w-14 h-14 rounded-2xl shadow-md object-contain" />
          </div>
          <h2 className="font-headline-sm text-headline-sm text-on-surface">Verify Your Email</h2>
          <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">
            We sent a 6-digit code to <span className="text-on-surface font-mono">{email}</span>
          </p>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-error-container/30 border border-error/30 rounded text-error text-body-sm flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px]">error</span>
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="mb-4 p-3 bg-primary/10 border border-primary/30 rounded text-primary text-body-sm flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px]">check_circle</span>
            <span>{successMsg}</span>
          </div>
        )}

        <form onSubmit={handleVerify} className="space-y-6">
          <div className="flex justify-between gap-2" onPaste={handlePaste}>
            {digits.map((digit, i) => (
              <input
                key={i}
                ref={(el) => {
                  inputsRef.current[i] = el;
                }}
                type="text"
                maxLength={1}
                value={digit}
                onChange={(e) => handleChange(i, e.target.value)}
                onKeyDown={(e) => handleKeyDown(i, e)}
                className="w-12 h-12 text-center font-mono text-lg bg-surface-container-lowest border border-outline-variant rounded-lg text-on-surface focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-colors shadow-inner"
              />
            ))}
          </div>

          <button
            type="submit"
            disabled={loading || digits.join('').length !== 6}
            className="w-full bg-primary hover:bg-primary-fixed disabled:opacity-50 text-on-primary font-label-xs text-label-xs py-2.5 px-4 rounded flex items-center justify-center gap-2 transition-colors shadow-sm"
          >
            {loading ? (
              <span className="material-symbols-outlined animate-spin text-[16px]">progress_activity</span>
            ) : (
              <>
                Verify & Continue
                <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
              </>
            )}
          </button>
        </form>

        <div className="mt-6 text-center text-body-sm text-on-surface-variant flex items-center justify-center gap-1">
          <span>Didn't receive the code?</span>
          <button
            onClick={handleResend}
            disabled={cooldown > 0 || resending}
            className="text-primary hover:underline font-medium disabled:text-on-surface-variant/50 disabled:no-underline ml-1"
          >
            {cooldown > 0 ? `Resend in ${formatCooldown(cooldown)}` : 'Resend Code'}
          </button>
        </div>
      </div>
    </div>
  );
};
