import React, { useEffect, useState } from 'react';
import { ApplyUpdate, DownloadAndStage } from '../../bindings/github.com/kodahq-cloud/api/app';
import * as domain from '../../bindings/github.com/kodahq-cloud/api/internal/domain/models';
import { EventsOn } from '../lib/wails';

interface UpdateProgress {
  status: 'checking' | 'downloading' | 'verifying' | 'installing' | 'completed' | 'error';
  downloaded: number;
  total: number;
  percent: number;
  error?: string;
}

interface UpdateModalProps {
  isOpen: boolean;
  updateInfo: domain.UpdateInfo | null;
  onClose: () => void;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export const UpdateModal: React.FC<UpdateModalProps> = ({ isOpen, updateInfo, onClose }) => {
  const [progress, setProgress] = useState<UpdateProgress | null>(null);
  const [isInstalling, setIsInstalling] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    const unsub = EventsOn('update:progress', (data: UpdateProgress) => {
      if (!data) return;
      setProgress(data);
      if (data.status === 'error') {
        setIsInstalling(false);
        setErrorMsg(data.error || 'Update failed');
      } else if (data.status === 'completed') {
        setIsInstalling(false);
      }
    });
    return () => {
      if (typeof unsub === 'function') unsub();
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isInstalling) {
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isInstalling, onClose]);

  if (!isOpen || !updateInfo || !updateInfo.update_available) return null;

  const handleInstall = async () => {
    setErrorMsg(null);
    setIsInstalling(true);
    setProgress({
      status: 'downloading',
      downloaded: 0,
      total: updateInfo.file_size_bytes || 0,
      percent: 0,
      error: '',
    });

    try {
      const stagedPath = await DownloadAndStage(updateInfo);
      await ApplyUpdate(stagedPath);
    } catch (err: any) {
      setIsInstalling(false);
      setErrorMsg(err?.message || String(err) || 'Failed to download and install update');
    }
  };

  const pct = Math.min(100, Math.max(0, Math.round(progress?.percent || 0)));

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-fade-in">
      <div className="w-full max-w-lg rounded-2xl bg-surface border border-outline-variant shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-outline-variant flex items-center justify-between bg-surface-container">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
              <span className="material-symbols-outlined text-[20px]">system_update</span>
            </div>
            <div>
              <h2 className="text-sm font-bold text-on-surface">Software Update Available</h2>
              <p className="text-[11px] text-on-surface-variant font-mono">
                v{updateInfo.current_version} → v{updateInfo.latest_version}
              </p>
            </div>
          </div>
          {!isInstalling && (
            <button
              onClick={onClose}
              title="Close update dialog"
              className="p-1.5 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          )}
        </div>

        {/* Body */}
        <div className="p-6 space-y-4">
          {updateInfo.title && (
            <div className="text-sm font-semibold text-on-surface">{updateInfo.title}</div>
          )}

          {updateInfo.changelog && (
            <div className="max-h-48 overflow-y-auto rounded-xl bg-surface-container-lowest border border-outline-variant p-3.5 text-xs text-on-surface-variant whitespace-pre-wrap leading-relaxed font-mono">
              {updateInfo.changelog}
            </div>
          )}

          {/* Package Metadata */}
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="p-2.5 rounded-xl bg-surface-container border border-outline-variant/60">
              <span className="text-[10px] text-on-surface-variant block">Package</span>
              <span className="font-mono text-on-surface font-medium truncate block">
                {updateInfo.file_name || `${updateInfo.platform}-${updateInfo.arch}`}
              </span>
            </div>
            <div className="p-2.5 rounded-xl bg-surface-container border border-outline-variant/60">
              <span className="text-[10px] text-on-surface-variant block">Size</span>
              <span className="font-mono text-on-surface font-medium">
                {formatBytes(updateInfo.file_size_bytes)}
              </span>
            </div>
          </div>

          {/* Progress Bar */}
          {(isInstalling || progress?.status === 'completed') && (
            <div className="space-y-2 p-3.5 rounded-xl bg-surface-container border border-outline-variant">
              <div className="flex items-center justify-between text-xs">
                <span className="text-on-surface font-medium">
                  {progress?.status === 'verifying'
                    ? 'Verifying package checksum...'
                    : progress?.status === 'installing'
                      ? 'Launching installer...'
                      : progress?.status === 'completed'
                        ? 'Update ready. Restarting application...'
                        : 'Downloading update...'}
                </span>
                <span className="font-mono text-primary font-semibold">{pct}%</span>
              </div>
              <div className="w-full h-2 rounded-full bg-surface-container-highest overflow-hidden">
                <div
                  className="h-full bg-primary transition-all duration-150 rounded-full"
                  style={{ width: `${pct}%` }}
                />
              </div>
              {progress?.total ? (
                <div className="text-[11px] font-mono text-on-surface-variant text-right">
                  {formatBytes(progress.downloaded)} / {formatBytes(progress.total)}
                </div>
              ) : null}
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-xl bg-error/10 border border-error/30 text-xs text-error flex items-start gap-2">
              <span className="material-symbols-outlined text-[16px] shrink-0 mt-0.5">error</span>
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-outline-variant bg-surface-container flex items-center justify-end gap-2.5">
          {!isInstalling && (
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
            >
              Later
            </button>
          )}
          <button
            onClick={handleInstall}
            disabled={isInstalling || !updateInfo.download_url}
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-primary hover:bg-primary-fixed text-on-primary disabled:opacity-50 transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px]">
              {isInstalling ? 'progress_activity' : 'download'}
            </span>
            {isInstalling ? 'Updating...' : 'Download & Install'}
          </button>
        </div>
      </div>
    </div>
  );
};
