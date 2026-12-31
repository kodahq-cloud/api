import React from 'react';
import { MaterialIcon } from '../icons/MaterialIcon';
import { Button, Dialog, DialogDescription, DialogFooter, DialogTitle } from '../../../../../core/ui';
import { useI18n } from '../../utils/i18n';

interface UnsavedChangesModalProps {
  isOpen: boolean;
  requestName: string;
  isBatch?: boolean;
  currentIndex?: number;
  totalDirtyCount?: number;
  onClose: () => void;
  onSaveAndClose: () => void;
  onDiscardAndClose: () => void;
  onSaveAllAndClose?: () => void;
  onDiscardAllAndClose?: () => void;
}

export const UnsavedChangesModal: React.FC<UnsavedChangesModalProps> = ({
  isOpen,
  requestName,
  isBatch = false,
  currentIndex = 1,
  totalDirtyCount = 1,
  onClose,
  onSaveAndClose,
  onDiscardAndClose,
  onSaveAllAndClose,
  onDiscardAllAndClose,
}) => {
  const { t } = useI18n();

  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      overlayClassName="z-50 animate-fade-in"
      className="w-full max-w-lg bg-surface-container rounded-2xl border-outline-variant/60 shadow-2xl p-6 space-y-4"
    >
      <div className="flex items-center justify-between gap-3 text-warning">
        <div className="flex items-center gap-3">
          <div className="size-10 rounded-xl bg-warning/10 flex items-center justify-center border border-warning/20 shrink-0">
            <MaterialIcon name="warning" className="text-2xl" />
          </div>
          <div>
            <DialogTitle className="text-sm font-bold text-on-surface">
              {t('request.unsavedTitle', 'Unsaved Changes')}
            </DialogTitle>
            <DialogDescription className="text-xs text-on-surface-variant font-medium">
              "{requestName || 'Untitled Request'}"
            </DialogDescription>
          </div>
        </div>
        {isBatch && totalDirtyCount > 1 && (
          <span className="px-2 py-0.5 rounded-full bg-warning/15 text-warning border border-warning/30 text-label font-bold font-mono">
            {currentIndex} of {totalDirtyCount}
          </span>
        )}
      </div>

      <p className="text-xs text-on-surface-variant leading-relaxed">
        {t(
          'request.unsavedWarning',
          'You have unsaved changes. Closing without saving will discard your modifications and revert this request back to its last saved state.'
        )}
      </p>

      <DialogFooter className="flex-wrap justify-between gap-2 p-0 pt-2 bg-transparent border-outline-variant/40">
        {/* Cancel button */}
        <Button
          variant="outline"
          onClick={onClose}
          className="rounded-xl border-outline-variant hover:bg-surface-container-high text-on-surface"
        >
          {t('common.cancel', 'Cancel')}
        </Button>

        {/* Action buttons */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Batch actions (if multiple dirty tabs) */}
          {isBatch && totalDirtyCount > 1 && onDiscardAllAndClose && (
            <Button
              variant="ghost"
              onClick={onDiscardAllAndClose}
              className="rounded-xl bg-error/10 hover:bg-error/20 text-error/90 border border-error/20"
              title="Discard all remaining unsaved tabs and close"
            >
              {t('request.discardAll', 'Discard All')}
            </Button>
          )}

          {isBatch && totalDirtyCount > 1 && onSaveAllAndClose && (
            <Button
              variant="ghost"
              onClick={onSaveAllAndClose}
              className="rounded-xl bg-primary/10 hover:bg-primary/20 text-primary border border-primary/30"
              title="Save all remaining unsaved tabs and close"
            >
              {t('request.saveAll', 'Save All')}
            </Button>
          )}

          {/* Individual actions */}
          <Button
            variant="ghost"
            onClick={onDiscardAndClose}
            className="rounded-xl bg-error/15 hover:bg-error/25 text-error border border-error/30 font-semibold"
          >
            {t('request.discardAndClose', 'Discard & Close')}
          </Button>
          <Button
            onClick={onSaveAndClose}
            className="rounded-xl bg-primary hover:bg-primary/90 text-on-primary font-semibold shadow-xs"
          >
            {t('request.saveAndClose', 'Save & Close')}
          </Button>
        </div>
      </DialogFooter>
    </Dialog>
  );
};
