import React, { useCallback, useEffect, useState } from 'react';
import { Button, Dialog, DialogBody, DialogDescription, DialogHeader, DialogTitle } from '../../../../core/ui';
import {
  ListTrashedWorkspaces,
  RestoreWorkspace,
} from '../../bindings/github.com/kodahq-cloud/api/app';
import * as domain from '../../bindings/github.com/kodahq-cloud/api/internal/domain/models';
import { useI18n } from '../utils/i18n';
import { useToast } from './Toast';

interface TrashModalProps {
  isOpen: boolean;
  onClose: () => void;
  onRestored?: () => void;
}

const RETENTION_DAYS = 30;

function computeDaysLeft(deletedAt?: string | null): number {
  if (!deletedAt) return RETENTION_DAYS;
  const deletedMs = new Date(deletedAt).getTime();
  if (Number.isNaN(deletedMs)) return RETENTION_DAYS;
  const expiresMs = deletedMs + RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const diffDays = Math.ceil((expiresMs - Date.now()) / (24 * 60 * 60 * 1000));
  return Math.max(0, diffDays);
}

function formatDeletedDate(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export const TrashModal: React.FC<TrashModalProps> = ({ isOpen, onClose, onRestored }) => {
  const { t } = useI18n();
  const { showToast } = useToast();
  const [items, setItems] = useState<domain.Workspace[]>([]);
  const [loading, setLoading] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadTrash = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await ListTrashedWorkspaces();
      setItems((res || []).filter((w): w is domain.Workspace => w !== null));
    } catch (err: any) {
      setError(err?.message || String(err) || 'Failed to load trash');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      void loadTrash();
    }
  }, [isOpen, loadTrash]);

  const handleRestore = async (ws: domain.Workspace) => {
    setRestoringId(ws.id);
    setError(null);
    try {
      await RestoreWorkspace(ws.id);
      setItems((prev) => prev.filter((item) => item.id !== ws.id));
      showToast(t('trash.restoredSuccess', `Workspace "${ws.name}" restored`), 'success');
      onRestored?.();
    } catch (err: any) {
      const msg = err?.message || String(err) || 'Failed to restore workspace';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setRestoringId(null);
    }
  };

  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      ariaLabel={t('trash.title', 'Workspace Trash')}
      overlayClassName="z-50 bg-black/60 backdrop-blur-sm animate-fade-in"
      className="max-w-xl bg-surface-container-high border-outline-variant rounded-2xl max-h-[82vh] animate-scale-up"
    >
      <DialogHeader className="px-5 py-4 border-outline-variant/60">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="size-9 rounded-xl bg-error/10 border border-error/20 flex items-center justify-center text-error shrink-0">
            <span className="material-symbols-outlined text-xl">delete_sweep</span>
          </div>
          <div className="min-w-0">
            <DialogTitle className="font-headline-sm text-base font-bold text-on-surface truncate">
              {t('trash.title', 'Workspace Trash')}
            </DialogTitle>
            <DialogDescription className="text-label text-on-surface-variant truncate">
              {t('trash.subtitle', 'Deleted workspaces are kept for 30 days before permanent deletion.')}
            </DialogDescription>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => void loadTrash()}
            disabled={loading}
            title={t('common.refresh', 'Refresh')}
          >
            <span className={`material-symbols-outlined text-lg ${loading ? 'animate-spin' : ''}`}>
              refresh
            </span>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label="Close trash modal"
          >
            <span className="material-symbols-outlined text-xl">close</span>
          </Button>
        </div>
      </DialogHeader>

      <DialogBody className="p-5 space-y-3">
          {error && (
            <div className="p-2.5 bg-error-container/30 border border-error/30 rounded-lg text-error text-xs flex items-center gap-2">
              <span className="material-symbols-outlined text-base">error</span>
              <span>{error}</span>
            </div>
          )}

          {loading && items.length === 0 ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-on-surface-variant">
              <span className="material-symbols-outlined animate-spin text-lg">progress_activity</span>
              <span>Loading trash...</span>
            </div>
          ) : items.length === 0 ? (
            <div className="py-12 flex flex-col items-center justify-center text-center text-on-surface-variant gap-2">
              <span className="material-symbols-outlined text-icon-hero opacity-40">delete_outline</span>
              <p className="text-sm font-medium text-on-surface">{t('trash.emptyTitle', 'Trash is empty')}</p>
              <p className="text-xs max-w-xs">
                {t('trash.emptyHint', 'Deleted workspaces will appear here for 30 days so you can restore them anytime.')}
              </p>
            </div>
          ) : (
            items.map((ws) => {
              const daysLeft = computeDaysLeft(ws.deleted_at);
              const isRestoring = restoringId === ws.id;
              return (
                <div
                  key={ws.id}
                  className="p-3.5 rounded-xl bg-surface-container border border-outline-variant/60 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-on-surface truncate">{ws.name}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-2xs font-semibold shrink-0 border ${
                          daysLeft <= 5
                            ? 'bg-error/15 text-error border-error/30'
                            : 'bg-warning/15 text-warning border-warning/30'
                        }`}
                      >
                        {daysLeft} {t('trash.daysLeft', 'days left')}
                      </span>
                    </div>
                    <p className="mt-1 text-label text-on-surface-variant">
                      {t('trash.deletedOn', 'Deleted on')} {formatDeletedDate(ws.deleted_at)}
                    </p>
                  </div>

                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={isRestoring}
                    onClick={() => void handleRestore(ws)}
                    className="bg-primary/15 hover:bg-primary text-primary hover:text-on-primary border-primary/30 shrink-0"
                  >
                    <span className={`material-symbols-outlined text-base ${isRestoring ? 'animate-spin' : ''}`}>
                      {isRestoring ? 'progress_activity' : 'restore_from_trash'}
                    </span>
                    <span>{t('trash.restore', 'Restore')}</span>
                  </Button>
                </div>
              );
            })
          )}
      </DialogBody>
    </Dialog>
  );
};
