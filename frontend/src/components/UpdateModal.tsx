import React, { useEffect, useState } from 'react';
import { Button, Dialog, DialogBody, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../../../core/ui';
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
    <Dialog
      open={isOpen}
      onClose={onClose}
      closeOnBackdrop={!isDownloading && !isInstalling}
      closeOnEscape={!isDownloading && !isInstalling}
      ariaLabel="Update Available"
      overlayClassName="z-100 bg-black/70 select-none animate-fade-in"
      className="max-w-lg rounded-2xl max-h-[85vh]"
    >
      <DialogHeader className="px-6 py-4">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-primary/15 border border-primary/30 text-primary flex items-center justify-center">
            <span className="material-symbols-outlined text-xl">auto_awesome</span>
          </div>
          <div>
            <div className="flex items-center gap-2">
              <DialogTitle>Update Available</DialogTitle>
              <span className="px-2 py-0.5 rounded-full text-2xs font-semibold bg-success/15 text-success border border-success/30">
                {latestVersionLabel}
              </span>
            </div>
            <DialogDescription>
              A newer version of Koda API was found. Would you like to update now?
            </DialogDescription>
          </div>
        </div>
        {!isDownloading && !isInstalling && (
          <Button variant="ghost" size="icon" onClick={onClose} title="Close update dialog">
            <span className="material-symbols-outlined text-lg">close</span>
          </Button>
        )}
      </DialogHeader>

      <DialogBody className="p-6 space-y-4 text-xs">
          {/* Version comparison card */}
          <div className="grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-background border border-border">
            <div>
              <span className="text-2xs text-muted-foreground uppercase font-medium tracking-wider">
                Current Version
              </span>
              <p className="text-sm font-semibold text-foreground font-mono mt-0.5">
                {currentVersionLabel}
              </p>
            </div>
            <div>
              <span className="text-2xs text-success uppercase font-medium tracking-wider">
                Latest Release
              </span>
              <p className="text-sm font-bold text-success font-mono mt-0.5 flex items-center gap-1.5">
                {latestVersionLabel}
                <span className="material-symbols-outlined text-base">check_circle</span>
              </p>
            </div>
          </div>

          {/* Progress Bar Card */}
          {(isDownloading || isReadyToInstall || isInstalling) && (
            <div className="p-4 rounded-xl bg-primary/12 border border-primary/30 space-y-2.5">
              <div className="flex items-center justify-between text-label">
                <span className="font-semibold text-primary flex items-center gap-1.5">
                  <span
                    className={`material-symbols-outlined text-icon-sm ${
                      isReadyToInstall && !isInstalling
                        ? 'text-success'
                        : 'text-primary animate-spin'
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
                <span className="font-mono text-foreground font-semibold">{pct}%</span>
              </div>

              <div className="h-2 w-full bg-surface-alt rounded-full overflow-hidden p-0.5 border border-primary/40">
                <div
                  className="h-full bg-linear-to-r from-primary to-success rounded-full transition-all duration-200"
                  style={{ width: `${Math.max(5, pct)}%` }}
                />
              </div>

              <div className="flex items-center justify-between text-2xs text-muted-foreground">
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
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-destructive/12 border border-destructive/35 text-destructive text-label">
              <span className="material-symbols-outlined text-base text-destructive shrink-0 mt-0.5">
                error
              </span>
              <div className="space-y-1">
                <span className="font-semibold text-destructive">Update Error</span>
                <p className="text-muted-foreground text-2xs">{errorMsg}</p>
                {updateInfo.download_url && (
                  <button
                    type="button"
                    onClick={handleOpenInBrowser}
                    className="mt-1 text-primary hover:text-primary-hover text-2xs underline underline-offset-2 cursor-pointer flex items-center gap-1"
                  >
                    <span className="material-symbols-outlined text-xs">open_in_new</span>
                    Try downloading in browser instead
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Platform note */}
          {!isDownloading && !isReadyToInstall && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-background border border-border text-foreground">
              <span className="material-symbols-outlined text-base text-primary shrink-0 mt-0.5">
                verified_user
              </span>
              <div className="text-label leading-relaxed">
                <span className="font-semibold text-foreground">
                  {getPlatformLabel(updateInfo.platform)}
                </span>
                <p className="text-muted-foreground text-2xs mt-0.5">
                  Update will be downloaded directly inside Koda API and applied seamlessly without requiring browser intervention. If you choose <span className="text-foreground font-medium">Update Later</span>, you can still view release details and install anytime in <span className="text-primary font-medium">Settings → About</span>.
                </p>
              </div>
            </div>
          )}

          {/* Release notes */}
          {updateInfo.changelog && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-label text-muted-foreground font-medium">
                <span className="flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-sm">description</span>
                  What&apos;s New in {latestVersionLabel}
                </span>
                {updateInfo.file_size_bytes > 0 && (
                  <span className="text-2xs text-muted-foreground font-mono">
                    Size: {formatBytes(updateInfo.file_size_bytes)}
                  </span>
                )}
              </div>
              <div className="max-h-40 overflow-y-auto rounded-xl bg-surface-alt border border-border p-3 text-label text-foreground whitespace-pre-wrap font-sans leading-relaxed select-text">
                {updateInfo.changelog}
              </div>
            </div>
          )}
      </DialogBody>

      <DialogFooter className="h-14 px-6 gap-2.5">
        {isDownloading && (
          <Button variant="outline" onClick={handleCancelDownload}>
            Cancel
          </Button>
        )}

        {!isDownloading && !isInstalling && (
          <Button variant="outline" onClick={onClose}>
            Update Later
          </Button>
        )}

        {isReadyToInstall ? (
          <Button variant="success" onClick={handleApplyUpdate} disabled={isInstalling}>
            <span className={`material-symbols-outlined text-icon-sm ${isInstalling ? 'animate-spin' : ''}`}>
              {isInstalling ? 'progress_activity' : 'refresh'}
            </span>
            <span>{isInstalling ? 'Applying...' : 'Install & Restart'}</span>
          </Button>
        ) : isDownloading ? (
          <Button disabled>
            <span className="material-symbols-outlined text-icon-sm animate-spin">progress_activity</span>
            <span>Downloading... ({pct}%)</span>
          </Button>
        ) : (
          <Button onClick={handleStartDownload} disabled={!updateInfo.download_url}>
            <span className="material-symbols-outlined text-icon-sm">download</span>
            <span>Update Now (In-App)</span>
          </Button>
        )}
      </DialogFooter>
    </Dialog>
  );
};
