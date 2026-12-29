import React, { useState } from 'react';
import { Button, Dialog, DialogBody, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../../../core/ui';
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
    <Dialog
      open={isOpen}
      onClose={() => {}}
      closeOnBackdrop={false}
      closeOnEscape={false}
      ariaLabel="Save Your Recovery Code"
      overlayClassName="bg-black/80 backdrop-blur-sm z-50"
      className="bg-surface-container-low border-outline-variant max-w-lg max-h-[90vh]"
    >
      <DialogHeader className="justify-start">
        <div className="size-10 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shrink-0">
          <span className="material-symbols-outlined text-2xl">shield_lock</span>
        </div>
        <div>
          <DialogTitle className="font-headline-sm text-headline-sm text-on-surface font-bold">
            Save Your Recovery Code
          </DialogTitle>
          <DialogDescription className="font-body-sm text-body-xs text-on-surface-variant">
            Account: <span className="font-mono text-on-surface font-semibold">{email}</span>
          </DialogDescription>
        </div>
      </DialogHeader>

      <DialogBody className="flex flex-col gap-5 p-6">
        <div className="p-3.5 bg-warning/10 border border-warning/30 rounded-lg text-warning text-body-sm flex gap-3">
          <span className="material-symbols-outlined text-xl shrink-0 text-warning">warning</span>
          <div className="flex flex-col gap-1">
            <span className="font-semibold text-warning">Zero-Knowledge Encryption Key</span>
            <p className="text-body-xs text-warning/90 leading-relaxed">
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
            <Button variant="ghost" size="sm" onClick={handleCopy} className="text-primary hover:text-primary-fixed hover:bg-primary/10">
              <span className="material-symbols-outlined text-icon-sm">
                {copied ? 'check' : 'content_copy'}
              </span>
              <span>{copied ? 'Copied' : 'Copy Code'}</span>
            </Button>
          </div>

          <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-4 font-mono text-sm tracking-wider text-on-surface text-center select-all break-all">
            {recoveryCode}
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <Button
            variant="secondary"
            onClick={handleDownload}
            disabled={saving}
            className={`w-full h-10 ${
              downloaded
                ? 'bg-primary/10 border-primary/30 text-primary hover:bg-primary/20'
                : 'bg-surface-container-high border-outline-variant hover:bg-surface-container-highest text-on-surface'
            }`}
          >
            <span className={`material-symbols-outlined text-lg ${saving ? 'animate-spin' : ''}`}>
              {saving ? 'progress_activity' : downloaded ? 'check_circle' : 'download'}
            </span>
            <span>
              {saving
                ? 'Saving koda_recovery_code.txt...'
                : downloaded
                ? 'koda_recovery_code.txt Saved'
                : 'Download koda_recovery_code.txt'}
            </span>
          </Button>

          {savePath && (
            <p className="text-label text-primary/90 font-mono truncate px-1" title={savePath}>
              Saved to: {savePath}
            </p>
          )}
          {saveError && <p className="text-label text-destructive px-1">{saveError}</p>}
        </div>

        <label className="flex items-start gap-2.5 cursor-pointer pt-2 border-t border-outline-variant/50">
          <input
            type="checkbox"
            checked={acknowledged}
            onChange={(e) => setAcknowledged(e.target.checked)}
            className="mt-1 rounded border-outline-variant bg-surface text-primary focus:ring-primary size-4 cursor-pointer"
          />
          <span className="text-body-xs text-on-surface-variant select-none">
            I have safely saved my Recovery Code and understand that Koda cannot recover it if lost.
          </span>
        </label>
      </DialogBody>

      <DialogFooter>
        <Button onClick={onContinue} disabled={!acknowledged} className="w-full h-11 text-body-sm font-semibold">
          <span>{continueLabel}</span>
          <span className="material-symbols-outlined text-lg">arrow_forward</span>
        </Button>
      </DialogFooter>
    </Dialog>
  );
};
