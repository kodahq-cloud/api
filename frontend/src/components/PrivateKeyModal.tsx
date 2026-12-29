import React, { useState } from 'react';
import { Button, Dialog, DialogBody, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../../../core/ui';
import { SavePrivateKeyFile } from '../../bindings/github.com/kodahq-cloud/api/app';
import { useI18n } from '../utils/i18n';

interface PrivateKeyModalProps {
  isOpen: boolean;
  email: string;
  privateKey: string;
  onContinue: () => void;
}

export const PrivateKeyModal: React.FC<PrivateKeyModalProps> = ({
  isOpen,
  email,
  privateKey,
  onContinue,
}) => {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savePath, setSavePath] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(privateKey);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = async () => {
    setSaveError(null);
    setSaving(true);
    try {
      if (typeof SavePrivateKeyFile === 'function') {
        const savedLocation = await SavePrivateKeyFile('koda_api_key.txt', privateKey);
        if (savedLocation) {
          setSavePath(savedLocation);
          setDownloaded(true);
          setAcknowledged(true);
        }
      } else {
        // Fallback for pure browser environment
        const blob = new Blob([privateKey], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'koda_api_key.txt';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        setDownloaded(true);
        setAcknowledged(true);
      }
    } catch (err: any) {
      console.error('Failed to save private key:', err);
      try {
        const blob = new Blob([privateKey], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'koda_api_key.txt';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        setDownloaded(true);
        setAcknowledged(true);
      } catch {
        setSaveError(err?.message || 'Failed to save file');
      }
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
      ariaLabel={t('auth.privateKeyTitle', 'Save Your RSA Private Key')}
      overlayClassName="bg-black/80 backdrop-blur-sm z-50"
      className="bg-surface-container-low border-outline-variant max-w-lg max-h-[90vh]"
    >
      <DialogHeader className="justify-start">
        <div className="size-10 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shrink-0">
          <span className="material-symbols-outlined text-2xl">vpn_key</span>
        </div>
        <div>
          <DialogTitle className="font-headline-sm text-headline-sm text-on-surface font-bold">
            {t('auth.privateKeyTitle', 'Save Your RSA Private Key')}
          </DialogTitle>
          <DialogDescription className="font-body-sm text-body-xs text-on-surface-variant">
            Account: <span className="font-mono text-on-surface font-semibold">{email}</span>
          </DialogDescription>
        </div>
      </DialogHeader>

      <DialogBody className="flex flex-col gap-5 p-6">
        {/* Warning Callout */}
        <div className="p-3.5 bg-warning/10 border border-warning/30 rounded-lg text-warning text-body-sm flex gap-3">
          <span className="material-symbols-outlined text-xl shrink-0 text-warning">warning</span>
          <div className="flex flex-col gap-1">
            <span className="font-semibold text-warning">Confidential Encryption Key</span>
            <p className="text-body-xs text-warning/90 leading-relaxed">
              This private key is used for zero-knowledge data encryption. Save this file in a safe location.
              It will be required if you perform a <strong>Password Reset on a new device</strong>.
            </p>
          </div>
        </div>

        {/* Private Key Box */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <label className="text-label-xs font-semibold text-on-surface-variant uppercase tracking-wider">
              RSA 2048-bit Private Key
            </label>
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={handleCopy} className="text-primary hover:text-primary-fixed hover:bg-primary/10">
                <span className="material-symbols-outlined text-icon-sm">
                  {copied ? 'check' : 'content_copy'}
                </span>
                <span>{copied ? t('auth.copiedKey', 'Copied') : 'Copy Key'}</span>
              </Button>
            </div>
          </div>

          <div className="relative">
            <textarea
              readOnly
              value={privateKey}
              rows={6}
              className="w-full bg-surface-container-lowest border border-outline-variant rounded-lg p-3 font-mono text-label text-on-surface/80 resize-none focus:outline-hidden select-all"
            />
          </div>
        </div>

        {/* Download Action */}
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
                ? 'Saving koda_api_key.txt...'
                : downloaded
                ? 'koda_api_key.txt Saved / Downloaded'
                : t('auth.downloadKey', 'Download / Save koda_api_key.txt')}
            </span>
          </Button>

          {savePath && (
            <p className="text-label text-primary/90 font-mono truncate px-1" title={savePath}>
              Saved to: {savePath}
            </p>
          )}

          {saveError && (
            <p className="text-label text-destructive px-1">
              {saveError}
            </p>
          )}
        </div>

        {/* Acknowledgment Checkbox */}
        <label className="flex items-start gap-2.5 cursor-pointer pt-2 border-t border-outline-variant/50">
          <input
            type="checkbox"
            checked={acknowledged}
            onChange={(e) => setAcknowledged(e.target.checked)}
            className="mt-1 rounded border-outline-variant bg-surface text-primary focus:ring-primary size-4 cursor-pointer"
          />
          <span className="text-body-xs text-on-surface-variant select-none">
            I understand and have safely saved / downloaded my <span className="text-on-surface font-mono">koda_api_key.txt</span> file.
          </span>
        </label>
      </DialogBody>

      <DialogFooter>
        <Button onClick={onContinue} disabled={!acknowledged} className="w-full h-11 text-body-sm font-semibold">
          <span>Continue to Email Verification</span>
          <span className="material-symbols-outlined text-lg">arrow_forward</span>
        </Button>
      </DialogFooter>
    </Dialog>
  );
};
