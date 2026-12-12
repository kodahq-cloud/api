import React, { useCallback, useEffect, useState } from 'react';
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

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-surface-container-high border border-outline-variant rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[82vh] animate-scale-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-outline-variant/60 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-error/10 border border-error/20 flex items-center justify-center text-error shrink-0">
              <span className="material-symbols-outlined text-[20px]">delete_sweep</span>
            </div>
            <div className="min-w-0">
              <h2 className="font-headline-sm text-base font-bold text-on-surface truncate">
                {t('trash.title', 'Workspace Trash')}
              </h2>
              <p className="text-[11px] text-on-surface-variant truncate">
                {t('trash.subtitle', 'Deleted workspaces are kept for 30 days before permanent deletion.')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void loadTrash()}
              disabled={loading}
              title={t('common.refresh', 'Refresh')}
              className="p-1.5 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest transition-colors cursor-pointer disabled:opacity-50"
            >
              <span className={`material-symbols-outlined text-[18px] ${loading ? 'animate-spin' : ''}`}>
                refresh
              </span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close trash modal"
              className="p-1.5 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[20px]">close</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {error && (
            <div className="p-2.5 bg-error-container/30 border border-error/30 rounded-lg text-error text-xs flex items-center gap-2">
              <span className="material-symbols-outlined text-[16px]">error</span>
              <span>{error}</span>
            </div>
          )}

          {loading && items.length === 0 ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-on-surface-variant">
              <span className="material-symbols-outlined animate-spin text-[18px]">progress_activity</span>
              <span>Loading trash...</span>
            </div>
          ) : items.length === 0 ? (
            <div className="py-12 flex flex-col items-center justify-center text-center text-on-surface-variant gap-2">
              <span className="material-symbols-outlined text-[40px] opacity-40">delete_outline</span>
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
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 border ${
                          daysLeft <= 5
                            ? 'bg-error/15 text-error border-error/30'
                            : 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                        }`}
                      >
                        {daysLeft} {t('trash.daysLeft', 'days left')}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-on-surface-variant">
                      {t('trash.deletedOn', 'Deleted on')} {formatDeletedDate(ws.deleted_at)}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={isRestoring}
                    onClick={() => void handleRestore(ws)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary/15 hover:bg-primary text-primary hover:text-on-primary border border-primary/30 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    <span className={`material-symbols-outlined text-[16px] ${isRestoring ? 'animate-spin' : ''}`}>
                      {isRestoring ? 'progress_activity' : 'restore_from_trash'}
                    </span>
                    <span>{t('trash.restore', 'Restore')}</span>
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
