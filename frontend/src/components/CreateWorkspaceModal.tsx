import React, { useState, useEffect } from 'react';
import { CreateWorkspace } from '../../bindings/github.com/kodahq-cloud/api/app';
import * as domain from '../../bindings/github.com/kodahq-cloud/api/internal/domain/models';
import { useI18n } from '../utils/i18n';

interface CreateWorkspaceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (newWorkspace: domain.Workspace) => void;
}

export const CreateWorkspaceModal: React.FC<CreateWorkspaceModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
}) => {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setName('');
      setErrorMessage(null);
      setIsSubmitting(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMessage(t('workspace.nameRequired', 'Please enter a workspace name.'));
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      const newWs = await CreateWorkspace(trimmedName, 1);
      if (newWs && newWs.id) {
        onSuccess(newWs);
        onClose();
      } else {
        throw new Error('Failed to create workspace');
      }
    } catch (err: any) {
      const msg = typeof err === 'string' ? err : err?.message || 'Failed to create workspace.';
      setErrorMessage(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-fade-in">
      <div className="w-full max-w-md bg-surface-container border border-outline-variant rounded-2xl shadow-2xl overflow-hidden flex flex-col">
        <div className="px-6 py-4 border-b border-outline-variant/60 flex items-center justify-between bg-surface-container-low">
          <div className="flex items-center gap-2.5">
            <span className="material-symbols-outlined text-primary text-[22px]">domain_add</span>
            <h2 className="font-headline-sm text-base font-bold text-on-surface">
              {t('workspace.createTitle', 'Create New Workspace')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest transition-colors cursor-pointer"
            aria-label="Close"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {errorMessage && (
            <div className="p-3 rounded-xl bg-error/10 border border-error/30 text-error text-xs font-medium flex items-start gap-2">
              <span className="material-symbols-outlined text-[16px] shrink-0 mt-0.5">error</span>
              <span>{errorMessage}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-on-surface-variant mb-1.5">
              {t('workspace.nameLabel', 'Workspace Name')}
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('workspace.namePlaceholder', 'e.g. Engineering Team')}
              autoFocus
              disabled={isSubmitting}
              className="w-full px-3.5 py-2.5 rounded-xl bg-surface-container-lowest border border-outline-variant focus:border-primary focus:outline-none text-sm text-on-surface placeholder:text-on-surface-variant/50"
            />
          </div>

          <p className="text-[11px] text-on-surface-variant leading-relaxed">
            {t(
              'workspace.proSyncNote',
              'Workspaces are synced end-to-end encrypted with your Pro account. You can create unlimited workspaces and invite Pro members.'
            )}
          </p>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-on-surface-variant hover:bg-surface-container-highest transition-colors cursor-pointer"
            >
              {t('common.cancel', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !name.trim()}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-primary hover:bg-primary-hover text-on-primary transition-all shadow-md disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
            >
              {isSubmitting ? (
                <>
                  <span className="material-symbols-outlined text-[16px] animate-spin">progress_activity</span>
                  <span>{t('common.creating', 'Creating...')}</span>
                </>
              ) : (
                <>
                  <span className="material-symbols-outlined text-[16px]">add_circle</span>
                  <span>{t('workspace.createButton', 'Create Workspace')}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
