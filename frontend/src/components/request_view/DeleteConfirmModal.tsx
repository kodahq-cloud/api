import React from 'react';

export interface DeleteTarget {
  id: string;
  name: string;
  isFolder: boolean;
}

export interface DeleteConfirmModalProps {
  isOpen?: boolean;
  targetName?: string;
  targetType?: 'folder' | 'request';
  itemCount?: number;
  onClose?: () => void;
  onConfirm?: () => void;
  deleteTarget?: DeleteTarget | null;
  onConfirmDelete?: (id: string, isFolder: boolean) => void;
  batchDeleteTargets?: DeleteTarget[] | null;
  onCloseBatch?: () => void;
  onConfirmBatchDelete?: (targets: DeleteTarget[]) => void;
}

export const DeleteConfirmModal: React.FC<DeleteConfirmModalProps> = ({
  isOpen = true,
  targetName,
  targetType = 'request',
  itemCount,
  onClose,
  onConfirm,
  deleteTarget,
  onConfirmDelete,
  batchDeleteTargets,
  onCloseBatch,
  onConfirmBatchDelete,
}) => {
  // Batch delete mode
  const isBatch = (itemCount !== undefined && itemCount > 1) || (batchDeleteTargets && batchDeleteTargets.length > 1);
  const count = itemCount ?? batchDeleteTargets?.length ?? 2;

  if (!isOpen && !deleteTarget && !batchDeleteTargets) return null;

  if (isBatch) {
    const handleClose = onCloseBatch || onClose || (() => {});
    const handleConfirm = () => {
      if (batchDeleteTargets && onConfirmBatchDelete) {
        onConfirmBatchDelete(batchDeleteTargets);
      } else if (onConfirm) {
        onConfirm();
      }
    };

    return (
      <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
        <div className="w-full max-w-sm bg-surface-container border border-outline-variant rounded-xl shadow-2xl p-5 relative">
          <div className="flex items-center justify-between pb-3 mb-3 border-b border-outline-variant">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-error">delete_sweep</span>
              <h3 className="font-headline-sm text-sm font-bold text-on-surface">
                Delete {count} Items
              </h3>
            </div>
            <button
              type="button"
              onClick={handleClose}
              className="text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>

          <div className="py-2 text-xs text-on-surface-variant leading-relaxed">
            Are you sure you want to delete all <span className="font-bold text-on-surface">{count} selected items</span>? This action cannot be undone.
          </div>

          <div className="pt-4 flex items-center justify-end gap-2 border-t border-outline-variant mt-2">
            <button
              type="button"
              onClick={handleClose}
              className="px-3 py-1.5 border border-outline-variant text-on-surface-variant hover:text-on-surface rounded-lg text-xs transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              className="px-4 py-1.5 bg-error hover:bg-error/90 text-on-error rounded-lg text-xs font-bold transition-colors cursor-pointer shadow-xs"
            >
              Delete All ({count})
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Single delete mode
  const name = targetName ?? deleteTarget?.name ?? 'item';
  const isFolder = targetType === 'folder' || deleteTarget?.isFolder;
  const handleClose = onClose || (() => {});
  const handleConfirm = () => {
    if (deleteTarget && onConfirmDelete) {
      onConfirmDelete(deleteTarget.id, deleteTarget.isFolder);
    } else if (onConfirm) {
      onConfirm();
    }
  };

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
      <div className="w-full max-w-sm bg-surface-container border border-outline-variant rounded-xl shadow-2xl p-5 relative">
        <div className="flex items-center justify-between pb-3 mb-3 border-b border-outline-variant">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-error">delete</span>
            <h3 className="font-headline-sm text-sm font-bold text-on-surface">
              Delete {isFolder ? 'Folder' : 'Request'}
            </h3>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        <div className="py-2 text-xs text-on-surface-variant leading-relaxed">
          Are you sure you want to delete <span className="font-bold text-on-surface font-mono">&quot;{name}&quot;</span>
          {isFolder ? ' and all requests inside it' : ''}? This action cannot be undone.
        </div>

        <div className="pt-4 flex items-center justify-end gap-2 border-t border-outline-variant mt-2">
          <button
            type="button"
            onClick={handleClose}
            className="px-3 py-1.5 border border-outline-variant text-on-surface-variant hover:text-on-surface rounded-lg text-xs transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            className="px-4 py-1.5 bg-error hover:bg-error/90 text-on-error rounded-lg text-xs font-bold transition-colors cursor-pointer shadow-xs"
          >
            Delete
          </button>
        </div>
      </div>
    </div>
  );
};
