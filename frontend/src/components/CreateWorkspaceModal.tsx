import React, { useState, useEffect } from 'react';
import { Button, Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitle, Input, Label } from '../../../../core/ui';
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
      const newWs = await CreateWorkspace(trimmedName);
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
    <Dialog
      open={isOpen}
      onClose={onClose}
      ariaLabel={t('workspace.createTitle', 'Create New Workspace')}
      overlayClassName="z-50 animate-fade-in"
      className="max-w-md bg-surface-container border-outline-variant rounded-2xl"
    >
      <DialogHeader className="px-6 py-4 bg-surface-container-low border-outline-variant/60">
        <div className="flex items-center gap-2.5">
          <span className="material-symbols-outlined text-primary text-icon-lg">domain_add</span>
          <DialogTitle className="font-headline-sm text-base font-bold text-on-surface">
            {t('workspace.createTitle', 'Create New Workspace')}
          </DialogTitle>
        </div>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close">
          <span className="material-symbols-outlined text-lg">close</span>
        </Button>
      </DialogHeader>

      <form onSubmit={handleSubmit} className="flex flex-col min-h-0">
        <DialogBody className="p-6 space-y-4">
          {errorMessage && (
            <div className="p-3 rounded-xl bg-error/10 border border-error/30 text-error text-xs font-medium flex items-start gap-2">
              <span className="material-symbols-outlined text-base shrink-0 mt-0.5">error</span>
              <span>{errorMessage}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <Label className="block text-xs font-semibold text-on-surface-variant">
              {t('workspace.nameLabel', 'Workspace Name')}
            </Label>
            <Input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('workspace.namePlaceholder', 'e.g. Engineering Team')}
              autoFocus
              disabled={isSubmitting}
              className="h-10 rounded-xl bg-surface-container-lowest border-outline-variant text-sm"
            />
          </div>

          <p className="text-label text-on-surface-variant leading-relaxed">
            {t(
              'workspace.proSyncNote',
              'Workspaces are synced end-to-end encrypted with your Pro account. You can create unlimited workspaces and invite Pro members.'
            )}
          </p>
        </DialogBody>

        <DialogFooter className="px-6 py-3.5 gap-2.5">
          <Button variant="ghost" onClick={onClose} disabled={isSubmitting}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button type="submit" disabled={isSubmitting || !name.trim()}>
            {isSubmitting ? (
              <>
                <span className="material-symbols-outlined text-base animate-spin">progress_activity</span>
                <span>{t('common.creating', 'Creating...')}</span>
              </>
            ) : (
              <>
                <span className="material-symbols-outlined text-base">add_circle</span>
                <span>{t('workspace.createButton', 'Create Workspace')}</span>
              </>
            )}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
};
