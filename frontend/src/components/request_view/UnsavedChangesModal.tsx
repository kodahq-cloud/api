import React from 'react';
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

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-fade-in">
      <div
        className="w-full max-w-lg bg-surface-container rounded-2xl border border-outline-variant/60 shadow-2xl overflow-hidden p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 text-amber-400">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-400/10 flex items-center justify-center border border-amber-400/20 shrink-0">
              <span className="material-symbols-outlined text-[24px]">warning</span>
            </div>
            <div>
              <h3 className="text-sm font-bold text-on-surface">
                {t('request.unsavedTitle', 'Unsaved Changes')}
              </h3>
              <p className="text-xs text-on-surface-variant font-medium">
                "{requestName || 'Untitled Request'}"
              </p>
            </div>
          </div>
          {isBatch && totalDirtyCount > 1 && (
            <span className="px-2 py-0.5 rounded-full bg-amber-400/15 text-amber-400 border border-amber-400/30 text-[11px] font-bold font-mono">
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

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-outline-variant/40">
          {/* Cancel button */}
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-xl border border-outline-variant hover:bg-surface-container-high text-xs font-medium text-on-surface transition-colors cursor-pointer"
          >
            {t('common.cancel', 'Cancel')}
          </button>

          {/* Action buttons */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Batch actions (if multiple dirty tabs) */}
            {isBatch && totalDirtyCount > 1 && onDiscardAllAndClose && (
              <button
                type="button"
                onClick={onDiscardAllAndClose}
                className="px-2.5 py-1.5 rounded-xl bg-error/10 hover:bg-error/20 text-error/90 border border-error/20 text-xs font-medium transition-colors cursor-pointer"
                title="Discard all remaining unsaved tabs and close"
              >
                {t('request.discardAll', 'Discard All')}
              </button>
            )}

            {isBatch && totalDirtyCount > 1 && onSaveAllAndClose && (
              <button
                type="button"
                onClick={onSaveAllAndClose}
                className="px-2.5 py-1.5 rounded-xl bg-primary/10 hover:bg-primary/20 text-primary border border-primary/30 text-xs font-medium transition-colors cursor-pointer"
                title="Save all remaining unsaved tabs and close"
              >
                {t('request.saveAll', 'Save All')}
              </button>
            )}

            {/* Individual actions */}
            <button
              type="button"
              onClick={onDiscardAndClose}
              className="px-3 py-1.5 rounded-xl bg-error/15 hover:bg-error/25 text-error border border-error/30 text-xs font-semibold transition-colors cursor-pointer"
            >
              {t('request.discardAndClose', 'Discard & Close')}
            </button>
            <button
              type="button"
              onClick={onSaveAndClose}
              className="px-3 py-1.5 rounded-xl bg-primary hover:bg-primary/90 text-on-primary text-xs font-semibold shadow-xs transition-colors cursor-pointer"
            >
              {t('request.saveAndClose', 'Save & Close')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
