import React, { useEffect, useRef, useState } from 'react';
import {
  UnlockWithRecoveryCode,
  StartDeviceApproval,
  PollDeviceApproval,
  ResetEncryptionKeys,
} from '../../bindings/github.com/kodahq-cloud/api/app';
import { getErrorMessage } from '../utils/error';
import { RecoveryCodeModal } from './RecoveryCodeModal';

interface UnlockDeviceModalProps {
  isOpen: boolean;
  email: string;
  onUnlocked: () => void;
  onLogout: () => void;
}

export const UnlockDeviceModal: React.FC<UnlockDeviceModalProps> = ({
  isOpen,
  email,
  onUnlocked,
  onLogout,
}) => {
  const [tab, setTab] = useState<'code' | 'device'>('code');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Device approval state
  const [approvalId, setApprovalId] = useState<string | null>(null);
  const [verificationCode, setVerificationCode] = useState<string | null>(null);
  const [approvalStatus, setApprovalStatus] = useState<string>('idle');

  // Emergency reset state
  const [confirmReset, setConfirmReset] = useState(false);
  const [newRecoveryCode, setNewRecoveryCode] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen || tab !== 'device' || !approvalId || approvalStatus !== 'pending') return;
    const timer = setInterval(async () => {
      try {
        const res = await PollDeviceApproval(approvalId);
        if (res?.status === 'completed') {
          setApprovalStatus('completed');
          clearInterval(timer);
          onUnlocked();
        } else if (res?.status === 'rejected' || res?.status === 'expired') {
          setApprovalStatus(res.status);
          setError(
            res.status === 'rejected'
              ? 'Approval request was rejected from your other device.'
              : 'Approval request expired. Please try again.'
          );
          clearInterval(timer);
        }
      } catch (err: any) {
        // Ignore transient poll errors
      }
    }, 2500);
    return () => clearInterval(timer);
  }, [isOpen, tab, approvalId, approvalStatus, onUnlocked]);

  if (!isOpen) return null;

  if (newRecoveryCode) {
    return (
      <RecoveryCodeModal
        isOpen={true}
        email={email}
        recoveryCode={newRecoveryCode}
        continueLabel="Enter Workspace"
        onContinue={() => {
          setNewRecoveryCode(null);
          onUnlocked();
        }}
      />
    );
  }

  const handleUnlockCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recoveryCode.trim()) {
      setError('Please enter your recovery code.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await UnlockWithRecoveryCode(recoveryCode.trim());
      onUnlocked();
    } catch (err: any) {
      setError(getErrorMessage(err, 'Invalid recovery code. Please check for typos and try again.'));
    } finally {
      setLoading(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      const match = text.match(/KODA-[A-Z0-9-]{20,}/i);
      setRecoveryCode(match ? match[0].toUpperCase() : text.trim());
    };
    reader.readAsText(file);
  };

  const handleStartDeviceApproval = async () => {
    setLoading(true);
    setError(null);
    try {
      const info = await StartDeviceApproval();
      setApprovalId(info?.id || null);
      setVerificationCode(info?.verification_code || null);
      setApprovalStatus('pending');
    } catch (err: any) {
      setError(getErrorMessage(err, 'Failed to start device approval request.'));
    } finally {
      setLoading(false);
    }
  };

  const handleResetEncryptionKey = async () => {
    setLoading(true);
    setError(null);
    try {
      const code = await ResetEncryptionKeys();
      setNewRecoveryCode(code);
    } catch (err: any) {
      setError(getErrorMessage(err, 'Failed to reset encryption keys.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div className="bg-surface-container-low border border-outline-variant rounded-xl max-w-md w-full p-6 shadow-2xl flex flex-col gap-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
              <span className="material-symbols-outlined text-[22px]">lock_open</span>
            </div>
            <div>
              <h3 className="font-headline-sm text-headline-sm text-on-surface font-bold">
                Unlock This Device
              </h3>
              <p className="text-body-xs text-on-surface-variant font-mono">{email}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="text-xs text-on-surface-variant hover:text-error transition-colors cursor-pointer"
          >
            Sign Out
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1 p-1 bg-surface rounded-lg border border-outline-variant">
          <button
            type="button"
            onClick={() => {
              setTab('code');
              setError(null);
            }}
            className={`py-2 px-3 rounded text-xs font-medium transition-colors cursor-pointer ${
              tab === 'code'
                ? 'bg-primary text-on-primary'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            Recovery Code
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('device');
              setError(null);
            }}
            className={`py-2 px-3 rounded text-xs font-medium transition-colors cursor-pointer ${
              tab === 'device'
                ? 'bg-primary text-on-primary'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            Approve from Device
          </button>
        </div>

        {error && (
          <div className="p-3 bg-error-container/30 border border-error/30 rounded text-error text-body-xs flex items-center gap-2">
            <span className="material-symbols-outlined text-[16px]">error</span>
            <span>{error}</span>
          </div>
        )}

        {tab === 'code' ? (
          <form onSubmit={handleUnlockCode} className="flex flex-col gap-4">
            <p className="text-body-xs text-on-surface-variant">
              Enter your Recovery Code (e.g. <span className="font-mono">KODA-XXXX-...</span>) to decrypt your private key on this device.
            </p>
            <input
              type="text"
              value={recoveryCode}
              onChange={(e) => setRecoveryCode(e.target.value)}
              placeholder="KODA-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
              className="w-full bg-surface border border-outline-variant rounded-lg px-3 py-2.5 font-mono text-xs text-on-surface focus:outline-none focus:border-primary"
            />
            <div className="flex items-center justify-between">
              <input
                ref={fileInputRef}
                type="file"
                accept=".txt"
                onChange={handleFileUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="text-xs text-primary hover:underline flex items-center gap-1 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[15px]">upload_file</span>
                Upload koda_recovery_code.txt
              </button>
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full h-10 bg-primary text-on-primary rounded-lg text-sm font-semibold hover:bg-primary-fixed disabled:opacity-50 cursor-pointer"
            >
              {loading ? 'Unlocking...' : 'Unlock Device'}
            </button>

            <div className="pt-3 border-t border-outline-variant/50">
              {!confirmReset ? (
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  className="text-xs text-on-surface-variant hover:text-error transition-colors cursor-pointer"
                >
                  Lost your recovery code and all old devices?
                </button>
              ) : (
                <div className="p-3 bg-error-container/20 border border-error/30 rounded-lg flex flex-col gap-2">
                  <p className="text-[11px] text-error leading-relaxed">
                    Resetting your encryption key will generate a new Recovery Code. Existing encrypted workspaces cannot be decrypted with the new key.
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={handleResetEncryptionKey}
                      disabled={loading}
                      className="px-3 py-1.5 bg-error text-on-error rounded text-xs font-medium cursor-pointer"
                    >
                      Confirm Reset Key
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmReset(false)}
                      className="px-3 py-1.5 bg-surface border border-outline-variant rounded text-xs text-on-surface cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          </form>
        ) : (
          <div className="flex flex-col gap-4">
            <p className="text-body-xs text-on-surface-variant">
              Approve this login from another device where you are already signed in and unlocked.
            </p>
            {approvalStatus !== 'pending' ? (
              <button
                type="button"
                onClick={handleStartDeviceApproval}
                disabled={loading}
                className="w-full h-10 bg-primary text-on-primary rounded-lg text-sm font-semibold hover:bg-primary-fixed disabled:opacity-50 cursor-pointer"
              >
                {loading ? 'Requesting...' : 'Send Approval Request'}
              </button>
            ) : (
              <div className="p-4 bg-surface border border-outline-variant rounded-lg flex flex-col items-center gap-3 text-center">
                <span className="material-symbols-outlined animate-spin text-primary text-[28px]">
                  progress_activity
                </span>
                <div className="text-xs text-on-surface-variant">
                  Open Koda API on your other device and approve the request matching code:
                </div>
                <div className="text-2xl font-mono font-bold tracking-widest text-primary">
                  {verificationCode}
                </div>
                <button
                  type="button"
                  onClick={handleStartDeviceApproval}
                  className="text-xs text-on-surface-variant hover:text-primary underline cursor-pointer"
                >
                  Generate New Request
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
