import React, { useEffect, useState } from 'react';
import {
  ApplyUpdate,
  CancelDownload,
  DownloadAndStage,
} from '../../bindings/github.com/kodahq-cloud/api/app';
import * as domain from '../../bindings/github.com/kodahq-cloud/api/internal/domain/models';
import { EventsOn } from '../lib/wails';

interface UpdateProgress {
  status: 'idle' | 'checking' | 'downloading' | 'verifying' | 'installing' | 'completed' | 'error';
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

function getPlatformLabel(os?: string): string {
  switch (os) {
    case 'windows':
      return 'Windows Installer (User Scope • No Admin/Root Required)';
    case 'darwin':
      return 'macOS Application Package';
    case 'linux':
      return 'Linux Package (.deb / .rpm / AppImage)';
    default:
      return 'Desktop Installer';
  }
}

export const UpdateModal: React.FC<UpdateModalProps> = ({ isOpen, updateInfo, onClose }) => {
  const [progress, setProgress] = useState<UpdateProgress>({
    status: 'idle',
    downloaded: 0,
    total: 0,
    percent: 0,
  });
  const [isDownloading, setIsDownloading] = useState(false);
  const [isReadyToInstall, setIsReadyToInstall] = useState(false);
  const [isInstalling, setIsInstalling] = useState(false);
  const [stagedPath, setStagedPath] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    const unsub = EventsOn('update:progress', (data: UpdateProgress) => {
      if (!data) return;
      setProgress(data);
      if (data.status === 'error') {
        setIsDownloading(false);
        setIsInstalling(false);
        setIsReadyToInstall(false);
        setErrorMsg(data.error || 'Update failed');
      } else if (data.status === 'completed') {
        setIsDownloading(false);
        setIsReadyToInstall(true);
      }
    });
    return () => {
      if (typeof unsub === 'function') unsub();
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isDownloading && !isInstalling) {
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isDownloading, isInstalling, onClose]);

  if (!isOpen || !updateInfo || !updateInfo.update_available) return null;

  const latestVersionLabel = updateInfo.latest_version.startsWith('v')
    ? updateInfo.latest_version
    : `v${updateInfo.latest_version}`;
  const currentVersionLabel = `v${updateInfo.current_version.replace(/^v/i, '')}`;
  const pct = Math.min(100, Math.max(0, Math.round(progress.percent || 0)));

  const handleStartDownload = async () => {
    setErrorMsg(null);
    setIsDownloading(true);
    setIsReadyToInstall(false);
    setIsInstalling(false);
    setStagedPath(null);
    setProgress({
      status: 'downloading',
      downloaded: 0,
      total: updateInfo.file_size_bytes || 0,
      percent: 0,
      error: '',
    });

    try {
      const destPath = await DownloadAndStage(updateInfo);
      setStagedPath(destPath);
      setIsDownloading(false);
      setIsReadyToInstall(true);
    } catch (err: any) {
      const msg = err?.message || String(err) || 'Failed to download update';
      setIsDownloading(false);
      setIsReadyToInstall(false);
      if (!/cancel/i.test(msg)) {
        setErrorMsg(msg);
      }
    }
  };

  const handleApplyUpdate = async () => {
    if (!stagedPath) return;
    setErrorMsg(null);
    setIsInstalling(true);
    try {
      await ApplyUpdate(stagedPath);
    } catch (err: any) {
      setIsInstalling(false);
      setErrorMsg(err?.message || String(err) || 'Failed to launch installer');
    }
  };

  const handleCancelDownload = async () => {
    try {
      await CancelDownload();
    } catch {
      // ignore
    }
    setIsDownloading(false);
    setIsReadyToInstall(false);
    setIsInstalling(false);
    setProgress({
      status: 'idle',
      downloaded: 0,
      total: 0,
      percent: 0,
    });
  };

  const handleOpenInBrowser = () => {
    if (!updateInfo.download_url) return;
    window.open(updateInfo.download_url, '_blank', 'noopener,noreferrer');
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-xs select-none p-4 animate-fade-in"
      onClick={isDownloading || isInstalling ? undefined : onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-[var(--koda-surface)] border border-[var(--koda-border-strong)] shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--koda-border)] px-6 py-4 bg-[var(--koda-bg)]">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-[var(--koda-accent)]/15 border border-[var(--koda-accent)]/30 text-[var(--koda-accent)] flex items-center justify-center">
              <span className="material-symbols-outlined text-[20px]">auto_awesome</span>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-[var(--koda-text)]">Update Available</h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                  {latestVersionLabel}
                </span>
              </div>
              <p className="text-[11px] text-[var(--koda-text-muted)]">
                A newer version of Koda API was found. Would you like to update now?
              </p>
            </div>
          </div>
          {!isDownloading && !isInstalling && (
            <button
              type="button"
              onClick={onClose}
              title="Close update dialog"
              className="p-1.5 rounded-lg text-[var(--koda-text-muted)] hover:text-white hover:bg-[var(--koda-hover)] transition-colors cursor-pointer flex items-center justify-center"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          )}
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-4 text-xs">
          {/* Version comparison card */}
          <div className="grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-[var(--koda-bg)] border border-[var(--koda-border)]">
            <div>
              <span className="text-[10px] text-[var(--koda-text-muted)] uppercase font-medium tracking-wider">
                Current Version
              </span>
              <p className="text-sm font-semibold text-[var(--koda-text)] font-mono mt-0.5">
                {currentVersionLabel}
              </p>
            </div>
            <div>
              <span className="text-[10px] text-emerald-400 uppercase font-medium tracking-wider">
                Latest Release
              </span>
              <p className="text-sm font-bold text-emerald-400 font-mono mt-0.5 flex items-center gap-1.5">
                {latestVersionLabel}
                <span className="material-symbols-outlined text-[16px]">check_circle</span>
              </p>
            </div>
          </div>

          {/* Progress Bar Card */}
          {(isDownloading || isReadyToInstall || isInstalling) && (
            <div className="p-4 rounded-xl bg-blue-950/20 border border-blue-800/40 space-y-2.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-blue-200 flex items-center gap-1.5">
                  <span
                    className={`material-symbols-outlined text-[15px] ${
                      isReadyToInstall && !isInstalling
                        ? 'text-emerald-400'
                        : 'text-[var(--koda-accent)] animate-spin'
                    }`}
                  >
                    {isReadyToInstall && !isInstalling ? 'check_circle' : 'progress_activity'}
                  </span>
                  {isInstalling
                    ? 'Launching installer & restarting...'
                    : isReadyToInstall
                      ? 'Download Complete! Ready to apply.'
                      : progress.status === 'verifying'
                        ? 'Verifying package checksum...'
                        : 'Downloading update directly in app...'}
                </span>
                <span className="font-mono text-[var(--koda-text)] font-semibold">{pct}%</span>
              </div>

              <div className="h-2 w-full bg-[var(--koda-surface-alt)] rounded-full overflow-hidden p-0.5 border border-blue-950">
                <div
                  className="h-full bg-linear-to-r from-blue-500 to-emerald-400 rounded-full transition-all duration-200"
                  style={{ width: `${Math.max(5, pct)}%` }}
                />
              </div>

              <div className="flex items-center justify-between text-[10px] text-[var(--koda-text-muted)]">
                <span>
                  {progress.downloaded > 0
                    ? `${formatBytes(progress.downloaded)} of ${formatBytes(progress.total || updateInfo.file_size_bytes)}`
                    : updateInfo.file_name || 'Downloading file...'}
                </span>
                <span>{isReadyToInstall ? 'Verified' : 'Direct in-app download'}</span>
              </div>
            </div>
          )}

          {/* Error message */}
          {errorMsg && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-950/20 border border-rose-800/40 text-rose-300 text-[11px]">
              <span className="material-symbols-outlined text-[16px] text-rose-400 shrink-0 mt-0.5">
                error
              </span>
              <div className="space-y-1">
                <span className="font-semibold text-rose-200">Update Error</span>
                <p className="text-[var(--koda-text-muted)] text-[10px]">{errorMsg}</p>
                {updateInfo.download_url && (
                  <button
                    type="button"
                    onClick={handleOpenInBrowser}
                    className="mt-1 text-[var(--koda-accent)] hover:text-[var(--koda-accent-hover)] text-[10px] underline underline-offset-2 cursor-pointer flex items-center gap-1"
                  >
                    <span className="material-symbols-outlined text-[12px]">open_in_new</span>
                    Try downloading in browser instead
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Platform note */}
          {!isDownloading && !isReadyToInstall && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-[var(--koda-bg)] border border-[var(--koda-border)] text-[var(--koda-text)]">
              <span className="material-symbols-outlined text-[16px] text-[var(--koda-accent)] shrink-0 mt-0.5">
                verified_user
              </span>
              <div className="text-[11px] leading-relaxed">
                <span className="font-semibold text-[var(--koda-text)]">
                  {getPlatformLabel(updateInfo.platform)}
                </span>
                <p className="text-[var(--koda-text-muted)] text-[10px] mt-0.5">
                  Update will be downloaded directly inside Koda API and applied seamlessly without requiring browser intervention. If you choose <span className="text-[var(--koda-text)] font-medium">Update Later</span>, you can still view release details and install anytime in <span className="text-[var(--koda-accent)] font-medium">Settings → About</span>.
                </p>
              </div>
            </div>
          )}

          {/* Release notes */}
          {updateInfo.changelog && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-[var(--koda-text-muted)] font-medium">
                <span className="flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[14px]">description</span>
                  What&apos;s New in {latestVersionLabel}
                </span>
                {updateInfo.file_size_bytes > 0 && (
                  <span className="text-[10px] text-[var(--koda-text-muted)] font-mono">
                    Size: {formatBytes(updateInfo.file_size_bytes)}
                  </span>
                )}
              </div>
              <div className="max-h-40 overflow-y-auto rounded-xl bg-[var(--koda-surface-alt)] border border-[var(--koda-border)] p-3 text-[11px] text-[var(--koda-text)] whitespace-pre-wrap font-sans leading-relaxed select-text">
                {updateInfo.changelog}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex h-14 items-center justify-end border-t border-[var(--koda-border)] px-6 bg-[var(--koda-bg)]">
          <div className="flex items-center gap-2.5">
            {isDownloading && (
              <button
                type="button"
                onClick={handleCancelDownload}
                className="px-3.5 py-1.5 rounded-lg border border-[var(--koda-border-strong)] text-[var(--koda-text)] hover:bg-[var(--koda-elevated)] text-xs font-medium transition-colors cursor-pointer"
              >
                Cancel
              </button>
            )}

            {!isDownloading && !isInstalling && (
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-1.5 rounded-lg border border-[var(--koda-border-strong)] text-[var(--koda-text)] hover:bg-[var(--koda-elevated)] text-xs font-medium transition-colors cursor-pointer"
              >
                Update Later
              </button>
            )}

            {isReadyToInstall ? (
              <button
                type="button"
                onClick={handleApplyUpdate}
                disabled={isInstalling}
                className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold shadow-md shadow-emerald-600/20 transition-all cursor-pointer"
              >
                <span className={`material-symbols-outlined text-[15px] ${isInstalling ? 'animate-spin' : ''}`}>
                  {isInstalling ? 'progress_activity' : 'refresh'}
                </span>
                <span>{isInstalling ? 'Applying...' : 'Install & Restart'}</span>
              </button>
            ) : isDownloading ? (
              <button
                type="button"
                disabled
                className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[var(--koda-accent)]/60 text-white/80 text-xs font-semibold cursor-not-allowed"
              >
                <span className="material-symbols-outlined text-[15px] animate-spin">progress_activity</span>
                <span>Downloading... ({pct}%)</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStartDownload}
                disabled={!updateInfo.download_url}
                className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[var(--koda-accent)] hover:bg-[var(--koda-accent-hover)] disabled:opacity-50 text-white text-xs font-semibold shadow-md shadow-blue-600/20 transition-all cursor-pointer"
              >
                <span className="material-symbols-outlined text-[15px]">download</span>
                <span>Update Now (In-App)</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
