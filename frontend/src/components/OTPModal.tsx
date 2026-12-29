import React, { useState, useRef, useEffect } from 'react';
import { Button, Dialog, DialogBody } from '../../../../core/ui';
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
    <Dialog
      open={isOpen}
      onClose={onClose}
      ariaLabel="Verify Your Email"
      overlayClassName="z-50 bg-black/70 backdrop-blur-sm animate-fade-in"
      className="max-w-[420px] bg-surface-container border-outline-variant relative"
    >
      <DialogBody className="p-6 relative">
        <Button
          variant="ghost"
          size="icon"
          onClick={onClose}
          aria-label="Close"
          className="absolute top-3 right-3 text-on-surface-variant hover:text-on-surface"
        >
          <span className="material-symbols-outlined text-xl">close</span>
        </Button>

        <div className="flex flex-col items-center text-center mb-6">
          <div className="size-14 flex items-center justify-center mb-3">
            <img src={logoImg} alt="Koda API" className="size-14 rounded-2xl shadow-md object-contain" />
          </div>
          <h2 className="font-headline-sm text-headline-sm text-on-surface">Verify Your Email</h2>
          <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">
            We sent a 6-digit code to <span className="text-on-surface font-mono">{email}</span>
          </p>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-error-container/30 border border-error/30 rounded text-error text-body-sm flex items-center gap-2">
            <span className="material-symbols-outlined text-lg">error</span>
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="mb-4 p-3 bg-primary/10 border border-primary/30 rounded text-primary text-body-sm flex items-center gap-2">
            <span className="material-symbols-outlined text-lg">check_circle</span>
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
                className="size-12 text-center font-mono text-lg bg-surface-container-lowest border border-outline-variant rounded-lg text-on-surface focus:outline-hidden focus:border-primary focus:ring-1 focus:ring-primary transition-colors shadow-inner"
              />
            ))}
          </div>

          <Button
            type="submit"
            disabled={loading || digits.join('').length !== 6}
            className="w-full h-10"
          >
            {loading ? (
              <span className="material-symbols-outlined animate-spin text-base">progress_activity</span>
            ) : (
              <>
                Verify & Continue
                <span className="material-symbols-outlined text-base">arrow_forward</span>
              </>
            )}
          </Button>
        </form>

        <div className="mt-6 text-center text-body-sm text-on-surface-variant flex items-center justify-center gap-1">
          <span>Didn't receive the code?</span>
          <Button
            variant="link"
            onClick={handleResend}
            disabled={cooldown > 0 || resending}
            className="ml-1 text-body-sm"
          >
            {cooldown > 0 ? `Resend in ${formatCooldown(cooldown)}` : 'Resend Code'}
          </Button>
        </div>
      </DialogBody>
    </Dialog>
  );
};
