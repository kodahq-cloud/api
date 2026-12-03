import React, { useState, useRef, useEffect } from 'react';
import {
  ForgotPassword as apiForgotPassword,
  ResetPassword as apiResetPassword,
  GetLocalKeyPair as apiGetLocalKeyPair,
} from '../../bindings/github.com/kodahq-cloud/api/app';
import { getErrorMessage } from '../utils/error';
import logoImg from '../assets/images/logo.png';

interface ForgotPasswordProps {
  onSuccess: () => void;
  onNavigateLogin: () => void;
}

export const ForgotPassword: React.FC<ForgotPasswordProps> = ({ onSuccess, onNavigateLogin }) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [email, setEmail] = useState('');
  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Key recovery states
  const [hasLocalKey, setHasLocalKey] = useState<boolean | null>(null);
  const [privateKeyInput, setPrivateKeyInput] = useState('');
  const [keyInputMode, setKeyInputMode] = useState<'paste' | 'upload'>('paste');
  const [uploadedFileName, setUploadedFileName] = useState('');

  const inputsRef = useRef<(HTMLInputElement | null)[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    if (cooldown > 0) {
      timer = setTimeout(() => setCooldown(cooldown - 1), 1000);
    }
    return () => clearTimeout(timer);
  }, [cooldown]);

  const formatCooldown = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    if (m > 0) {
      return `${m}m ${s > 0 ? `${s}s` : ''}`.trim();
    }
    return `${s}s`;
  };

  // Step 1: Send OTP
  const handleSendOTP = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) {
      setError('Please enter your account email.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      await apiForgotPassword(email);
      setSuccessMsg('Reset code has been sent to your email.');
      setCooldown(180); // 3 minutes cooldown
      setStep(2);
      setTimeout(() => inputsRef.current[0]?.focus(), 150);
    } catch (err: any) {
      setError(getErrorMessage(err, 'Failed to send recovery OTP.'));
    } finally {
      setLoading(false);
    }
  };

  const handleResendOTP = async () => {
    if (cooldown > 0 || resending) return;
    setResending(true);
    setError(null);
    try {
      await apiForgotPassword(email);
      setSuccessMsg('New reset code has been sent to your email.');
      setCooldown(180); // 3 minutes cooldown
    } catch (err: any) {
      setError(getErrorMessage(err, 'Failed to resend recovery OTP.'));
    } finally {
      setResending(false);
    }
  };

  // Step 2: Handle OTP input
  const handleDigitChange = (index: number, value: string) => {
    if (!/^\d*$/.test(value)) return;
    const newDigits = [...digits];
    newDigits[index] = value.slice(-1);
    setDigits(newDigits);

    if (value && index < 5) {
      inputsRef.current[index + 1]?.focus();
    }
  };

  const handleDigitKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      inputsRef.current[index - 1]?.focus();
    }
  };

  const handleDigitPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const paste = e.clipboardData.getData('text').trim();
    if (/^\d{6}$/.test(paste)) {
      setDigits(paste.split(''));
      inputsRef.current[5]?.focus();
    }
  };

  const handleVerifyOTP = async (e: React.FormEvent) => {
    e.preventDefault();
    const otp = digits.join('');
    if (otp.length !== 6) {
      setError('Please enter all 6 digits of the OTP code.');
      return;
    }
    setError(null);

    // Check if OS Keychain has the private key for this email
    try {
      const keyMap = await apiGetLocalKeyPair(email);
      if (keyMap && keyMap.private_key) {
        setHasLocalKey(true);
        setPrivateKeyInput(keyMap.private_key);
      } else {
        setHasLocalKey(false);
        setPrivateKeyInput('');
      }
    } catch (err) {
      setHasLocalKey(false);
      setPrivateKeyInput('');
    }

    setSuccessMsg('Code accepted. Now choose your new password.');
    setStep(3);
  };

  // Handle file upload for koda_api_key.txt
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadedFileName(file.name);
    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      if (content) {
        setPrivateKeyInput(content.trim());
        setError(null);
      }
    };
    reader.onerror = () => {
      setError('Failed to read private key file.');
    };
    reader.readAsText(file);
  };

  // Step 3: Reset Password
  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPassword || !confirmPassword) {
      setError('Please fill in both password fields.');
      return;
    }
    if (newPassword.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    // If new device, validate private key input
    if (hasLocalKey === false) {
      const trimmedKey = privateKeyInput.trim();
      if (!trimmedKey) {
        setError('Please enter or upload your RSA Private Key (koda_api_key.txt).');
        return;
      }
      if (!trimmedKey.includes('-----BEGIN') || !trimmedKey.includes('PRIVATE KEY')) {
        setError('Invalid Private Key format. Ensure it contains a valid PEM RSA Private Key block.');
        return;
      }
    }

    setLoading(true);
    setError(null);
    try {
      const otp = digits.join('');
      await apiResetPassword(email, otp, newPassword, privateKeyInput.trim());
      setSuccessMsg('Password has been successfully updated! Redirecting to login...');
      setTimeout(() => {
        onSuccess();
      }, 1500);
    } catch (err: any) {
      setError(getErrorMessage(err, 'Failed to reset password. The code might have expired.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-background text-on-background font-body-md min-h-screen flex items-center justify-center p-4 antialiased selection:bg-primary-container selection:text-on-primary-container">
      {/* Decorative ambient background effect */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden z-0 flex justify-center items-center">
        <div className="w-[800px] h-[800px] bg-primary/5 rounded-full blur-[120px] opacity-50 absolute mix-blend-screen"></div>
      </div>

      {/* Main Card Container */}
      <main className="relative z-10 w-full max-w-[480px] bg-surface-container rounded-xl border border-outline-variant shadow-2xl shadow-black/50 p-7 flex flex-col gap-5">
        {/* Header */}
        <header className="flex flex-col items-center gap-2.5 text-center">
          <div className="w-14 h-14 flex items-center justify-center">
            <img src={logoImg} alt="Koda API" className="w-14 h-14 rounded-2xl shadow-lg object-contain" />
          </div>
          <div>
            <h1 className="font-headline-sm text-headline-sm text-on-surface mb-0.5 font-semibold">
              Recover your access
            </h1>
            <p className="font-body-sm text-body-sm text-on-surface-variant">
              Follow the steps below to reset your Koda API password.
            </p>
          </div>
        </header>

        {error && (
          <div className="p-3 bg-error-container/30 border border-error/30 rounded text-error text-body-sm flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px]">error</span>
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="p-3 bg-primary/10 border border-primary/30 rounded text-primary text-body-sm flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px]">check_circle</span>
            <span>{successMsg}</span>
          </div>
        )}

        {/* Step 1: Account Identity */}
        {step === 1 && (
          <form onSubmit={handleSendOTP} className="flex flex-col gap-5">
            <fieldset className="flex flex-col gap-3">
              <div className="flex items-center gap-2 mb-1">
                <span className="flex items-center justify-center w-5 h-5 rounded-full bg-primary-container/20 text-primary font-label-xs text-[10px] font-bold">
                  1
                </span>
                <legend className="font-label-xs text-label-xs text-on-surface uppercase tracking-wider font-semibold">
                  Account Identity
                </legend>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-[18px] text-on-surface-variant pointer-events-none">
                    mail
                  </span>
                  <input
                    id="email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="developer@company.com"
                    className="w-full h-10 bg-surface-container-lowest border border-outline-variant rounded-lg pl-9 pr-3 py-2 text-on-surface font-code-md text-code-md focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-colors placeholder:text-on-surface-variant/50 shadow-inner"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="h-10 px-4 bg-primary text-on-primary hover:bg-primary-fixed rounded-lg font-label-xs text-label-xs transition-colors whitespace-nowrap active:scale-95 duration-100 flex items-center justify-center gap-2 font-semibold shadow-sm"
                >
                  {loading ? (
                    <span className="material-symbols-outlined animate-spin text-[16px]">progress_activity</span>
                  ) : (
                    <>
                      <span>Send OTP</span>
                      <span className="material-symbols-outlined text-[16px]">send</span>
                    </>
                  )}
                </button>
              </div>
            </fieldset>
          </form>
        )}

        {/* Step 2: Verification Code */}
        {step === 2 && (
          <form onSubmit={handleVerifyOTP} className="flex flex-col gap-5">
            <fieldset className="flex flex-col gap-3">
              <div className="flex items-center justify-between mb-1">
                <div className="flex items-center gap-2">
                  <span className="flex items-center justify-center w-5 h-5 rounded-full bg-primary-container/20 text-primary font-label-xs text-[10px] font-bold">
                    2
                  </span>
                  <legend className="font-label-xs text-label-xs text-on-surface uppercase tracking-wider font-semibold">
                    Verification Code
                  </legend>
                </div>
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="text-primary text-label-xs hover:underline"
                >
                  Change Email
                </button>
              </div>

              <p className="text-body-sm text-on-surface-variant mb-1">
                Enter the 6-digit code sent to <span className="text-on-surface font-mono">{email}</span>
              </p>

              <div className="flex justify-between gap-2 mb-2" onPaste={handleDigitPaste}>
                {digits.map((digit, i) => (
                  <input
                    key={i}
                    ref={(el) => {
                      inputsRef.current[i] = el;
                    }}
                    type="text"
                    maxLength={1}
                    value={digit}
                    onChange={(e) => handleDigitChange(i, e.target.value)}
                    onKeyDown={(e) => handleDigitKeyDown(i, e)}
                    className="w-12 h-12 text-center font-mono text-lg bg-surface-container-lowest border border-outline-variant rounded-lg text-on-surface focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-colors shadow-inner"
                  />
                ))}
              </div>

              <button
                type="submit"
                disabled={digits.join('').length !== 6}
                className="w-full h-10 bg-primary text-on-primary hover:bg-primary-fixed disabled:opacity-50 rounded-lg font-label-xs text-label-xs transition-colors flex items-center justify-center gap-2 font-semibold shadow-sm"
              >
                <span>Verify Code</span>
                <span className="material-symbols-outlined text-[16px]">check_circle</span>
              </button>

              <div className="text-center text-body-sm text-on-surface-variant mt-1 flex items-center justify-center gap-1">
                <span>Didn't receive the code?</span>
                <button
                  type="button"
                  onClick={handleResendOTP}
                  disabled={cooldown > 0 || resending}
                  className="text-primary hover:underline font-medium disabled:text-on-surface-variant/50 disabled:no-underline ml-1"
                >
                  {cooldown > 0 ? `Resend in ${formatCooldown(cooldown)}` : 'Resend Code'}
                </button>
              </div>
            </fieldset>
          </form>
        )}

        {/* Step 3: New Password & Private Key Verification */}
        {step === 3 && (
          <form onSubmit={handleResetPassword} className="flex flex-col gap-4">
            <fieldset className="flex flex-col gap-3">
              <div className="flex items-center gap-2 mb-0.5">
                <span className="flex items-center justify-center w-5 h-5 rounded-full bg-primary-container/20 text-primary font-label-xs text-[10px] font-bold">
                  3
                </span>
                <legend className="font-label-xs text-label-xs text-on-surface uppercase tracking-wider font-semibold">
                  New Password & Key Verification
                </legend>
              </div>

              {/* Local Keychain Status vs New Device Key Prompt */}
              {hasLocalKey === true ? (
                <div className="p-2.5 bg-primary/10 border border-primary/30 rounded-lg text-primary text-body-xs flex items-center gap-2">
                  <span className="material-symbols-outlined text-[18px] text-primary">verified_user</span>
                  <span>Local RSA key detected in OS Keychain and will be automatically re-encrypted.</span>
                </div>
              ) : (
                <div className="flex flex-col gap-3 p-3.5 bg-surface-container-lowest border border-outline-variant rounded-lg">
                  {/* Advisory Alert */}
                  <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-lg text-amber-300 text-body-xs flex flex-col gap-1.5">
                    <div className="flex items-center gap-1.5 font-semibold text-amber-200">
                      <span className="material-symbols-outlined text-[16px] text-amber-400">info</span>
                      <span>Private Key Not Found on This Device</span>
                    </div>
                    <p className="text-body-xs text-amber-300/90 leading-relaxed">
                      • You can <strong>reset your password on your previous device</strong> without manual key entry.<br />
                      • If you do not have access to your previous device, you <strong>must provide the Private Key</strong> saved during registration (<span className="font-mono text-amber-100 font-semibold">koda_api_key.txt</span>).
                    </p>
                  </div>

                  <div className="flex items-center gap-2 text-on-surface">
                    <span className="material-symbols-outlined text-[18px] text-primary">vpn_key</span>
                    <span className="text-label-xs font-semibold uppercase tracking-wider">
                      Input Private Key (Required)
                    </span>
                  </div>

                  {/* Dual Mode Switcher: Paste vs Upload */}
                  <div className="flex bg-surface-container border border-outline-variant/60 rounded-lg p-0.5 gap-1">
                    <button
                      type="button"
                      onClick={() => setKeyInputMode('paste')}
                      className={`flex-1 py-1 px-2 rounded text-label-xs font-medium transition-colors flex items-center justify-center gap-1.5 ${
                        keyInputMode === 'paste'
                          ? 'bg-primary text-on-primary shadow-sm'
                          : 'text-on-surface-variant hover:text-on-surface'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[14px]">edit_note</span>
                      <span>Paste Key Text</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setKeyInputMode('upload')}
                      className={`flex-1 py-1 px-2 rounded text-label-xs font-medium transition-colors flex items-center justify-center gap-1.5 ${
                        keyInputMode === 'upload'
                          ? 'bg-primary text-on-primary shadow-sm'
                          : 'text-on-surface-variant hover:text-on-surface'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[14px]">upload_file</span>
                      <span>Upload koda_api_key.txt</span>
                    </button>
                  </div>

                  {keyInputMode === 'paste' ? (
                    <textarea
                      rows={4}
                      value={privateKeyInput}
                      onChange={(e) => setPrivateKeyInput(e.target.value)}
                      placeholder="-----BEGIN RSA PRIVATE KEY-----&#10;...&#10;-----END RSA PRIVATE KEY-----"
                      className="w-full bg-surface-container-low border border-outline-variant rounded-lg p-2.5 font-mono text-[11px] text-on-surface focus:outline-none focus:border-primary transition-colors resize-none placeholder:text-on-surface-variant/40"
                    />
                  ) : (
                    <div className="flex flex-col gap-2">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".txt,.pem,.key"
                        onChange={handleFileUpload}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="w-full h-16 border border-dashed border-outline-variant hover:border-primary bg-surface-container-low hover:bg-surface-container rounded-lg flex flex-col items-center justify-center gap-1 text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[20px] text-primary">upload</span>
                        <span className="text-label-xs">
                          {uploadedFileName ? (
                            <span className="text-primary font-mono">{uploadedFileName} (Selected)</span>
                          ) : (
                            'Click to select koda_api_key.txt file'
                          )}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Password Fields */}
              <div className="relative">
                <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-[18px] text-on-surface-variant pointer-events-none">
                  lock
                </span>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="New password (min 6 chars)"
                  className="w-full h-10 bg-surface-container-lowest border border-outline-variant rounded-lg pl-9 pr-9 py-2 text-on-surface font-code-md text-code-md focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-colors placeholder:text-on-surface-variant/50 shadow-inner"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-on-surface-variant hover:text-primary transition-colors"
                >
                  <span className="material-symbols-outlined text-[16px]">
                    {showPassword ? 'visibility_off' : 'visibility'}
                  </span>
                </button>
              </div>

              <div className="relative">
                <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-[18px] text-on-surface-variant pointer-events-none">
                  lock_clock
                </span>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirm new password"
                  className="w-full h-10 bg-surface-container-lowest border border-outline-variant rounded-lg pl-9 pr-3 py-2 text-on-surface font-code-md text-code-md focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-colors placeholder:text-on-surface-variant/50 shadow-inner"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full h-10 bg-primary text-on-primary hover:bg-primary-fixed rounded-lg font-label-xs text-label-xs transition-colors flex items-center justify-center gap-2 font-semibold shadow-sm mt-1"
              >
                {loading ? (
                  <span className="material-symbols-outlined animate-spin text-[16px]">progress_activity</span>
                ) : (
                  <>
                    <span>Update Password</span>
                    <span className="material-symbols-outlined text-[16px]">done_all</span>
                  </>
                )}
              </button>
            </fieldset>
          </form>
        )}

        {/* Back to Login */}
        <div className="mt-1 text-center">
          <button
            onClick={onNavigateLogin}
            className="text-on-surface-variant hover:text-on-surface text-body-sm flex items-center justify-center gap-1 mx-auto transition-colors"
          >
            <span className="material-symbols-outlined text-[16px]">arrow_back</span>
            <span>Back to Login</span>
          </button>
        </div>
      </main>
    </div>
  );
};

export default ForgotPassword;
