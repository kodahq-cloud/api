import React, { useState } from 'react';
import { SavePrivateKeyFile } from '../../bindings/github.com/kodahq-cloud/api/app';

interface RecoveryCodeModalProps {
  isOpen: boolean;
  email: string;
  recoveryCode: string;
  continueLabel?: string;
  onContinue: () => void;
}

export const RecoveryCodeModal: React.FC<RecoveryCodeModalProps> = ({
  isOpen,
  email,
  recoveryCode,
  continueLabel = 'Continue',
  onContinue,
}) => {
  const [copied, setCopied] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savePath, setSavePath] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);

  if (!isOpen) return null;

  const handleCopy = () => {
    navigator.clipboard.writeText(recoveryCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = async () => {
    setSaveError(null);
    setSaving(true);
    const content = `Koda API Recovery Code\nAccount: ${email}\nRecovery Code: ${recoveryCode}\n\nKeep this code in a safe place. It is required to unlock your encrypted workspaces on a new device.\n`;
    try {
      if (typeof SavePrivateKeyFile === 'function') {
        const savedLocation = await SavePrivateKeyFile('koda_recovery_code.txt', content);
        if (savedLocation) {
          setSavePath(savedLocation);
          setDownloaded(true);
          setAcknowledged(true);
        }
      } else {
        const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'koda_recovery_code.txt';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        setDownloaded(true);
        setAcknowledged(true);
      }
    } catch (err: any) {
      setSaveError(err?.message || 'Failed to save recovery code file');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div className="bg-surface-container-low border border-outline-variant rounded-xl max-w-lg w-full p-6 shadow-2xl flex flex-col gap-5 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center text-primary flex-shrink-0">
            <span className="material-symbols-outlined text-[24px]">shield_lock</span>
          </div>
          <div>
            <h3 className="font-headline-sm text-headline-sm text-on-surface font-bold">
              Save Your Recovery Code
            </h3>
            <p className="font-body-sm text-body-xs text-on-surface-variant">
              Account: <span className="font-mono text-on-surface font-semibold">{email}</span>
            </p>
          </div>
        </div>

        <div className="p-3.5 bg-amber-500/10 border border-amber-500/30 rounded-lg text-amber-300 text-body-sm flex gap-3">
          <span className="material-symbols-outlined text-[20px] flex-shrink-0 text-amber-400">warning</span>
          <div className="flex flex-col gap-1">
            <span className="font-semibold text-amber-200">Zero-Knowledge Encryption Key</span>
            <p className="text-body-xs text-amber-300/90 leading-relaxed">
              Your private encryption key is protected by this Recovery Code. Save it in a password manager or safe location.
              You will need it (or approval from an existing device) when signing in on a <strong>new device</strong>.
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <label className="text-label-xs font-semibold text-on-surface-variant uppercase tracking-wider">
              Recovery Code
            </label>
            <button
              type="button"
              onClick={handleCopy}
              className="text-primary hover:text-primary-fixed text-label-xs font-medium flex items-center gap-1 transition-colors px-2 py-1 rounded hover:bg-primary/10 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[15px]">
                {copied ? 'check' : 'content_copy'}
              </span>
              <span>{copied ? 'Copied' : 'Copy Code'}</span>
            </button>
          </div>

          <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-4 font-mono text-sm tracking-wider text-on-surface text-center select-all break-all">
            {recoveryCode}
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={handleDownload}
            disabled={saving}
            className={`w-full h-10 px-4 border rounded-lg font-label-xs text-label-xs transition-colors flex items-center justify-center gap-2 font-medium cursor-pointer ${
              downloaded
                ? 'bg-primary/10 border-primary/30 text-primary hover:bg-primary/20'
                : 'bg-surface-container-high border-outline-variant hover:bg-surface-container-highest text-on-surface'
            } disabled:opacity-50 disabled:cursor-not-allowed`}
          >
            <span className={`material-symbols-outlined text-[18px] ${saving ? 'animate-spin' : ''}`}>
              {saving ? 'progress_activity' : downloaded ? 'check_circle' : 'download'}
            </span>
            <span>
              {saving
                ? 'Saving koda_recovery_code.txt...'
                : downloaded
                ? 'koda_recovery_code.txt Saved'
                : 'Download koda_recovery_code.txt'}
            </span>
          </button>

          {savePath && (
            <p className="text-[11px] text-primary/90 font-mono truncate px-1" title={savePath}>
              Saved to: {savePath}
            </p>
          )}
          {saveError && <p className="text-[11px] text-rose-400 px-1">{saveError}</p>}
        </div>

        <label className="flex items-start gap-2.5 cursor-pointer pt-2 border-t border-outline-variant/50">
          <input
            type="checkbox"
            checked={acknowledged}
            onChange={(e) => setAcknowledged(e.target.checked)}
            className="mt-1 rounded border-outline-variant bg-surface text-primary focus:ring-primary h-4 w-4 cursor-pointer"
          />
          <span className="text-body-xs text-on-surface-variant select-none">
            I have safely saved my Recovery Code and understand that Koda cannot recover it if lost.
          </span>
        </label>

        <button
          type="button"
          onClick={onContinue}
          disabled={!acknowledged}
          className="w-full h-11 bg-primary text-on-primary hover:bg-primary-fixed disabled:opacity-40 disabled:cursor-not-allowed rounded-lg font-label-xs text-body-sm font-semibold transition-all flex items-center justify-center gap-2 shadow-sm cursor-pointer"
        >
          <span>{continueLabel}</span>
          <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
        </button>
      </div>
    </div>
  );
};
