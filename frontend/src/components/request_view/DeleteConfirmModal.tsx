import React from 'react';
import { Button, Dialog, DialogFooter, DialogHeader, DialogTitle } from '../../../../../core/ui';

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
      <Dialog
        open={isOpen || !!deleteTarget || !!batchDeleteTargets}
        onClose={handleClose}
        overlayClassName="z-200 bg-black/75 backdrop-blur-sm animate-fade-in"
        className="w-full max-w-sm bg-surface-container border-outline-variant rounded-xl shadow-2xl p-5"
      >
        <DialogHeader className="p-0 pb-3 mb-3 bg-transparent border-outline-variant">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-error">delete_sweep</span>
            <DialogTitle className="font-headline-sm text-sm font-bold text-on-surface">
              Delete {count} Items
            </DialogTitle>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={handleClose}
            className="size-7 text-on-surface-variant hover:text-on-surface"
          >
            <span className="material-symbols-outlined text-lg">close</span>
          </Button>
        </DialogHeader>

        <div className="py-2 text-xs text-on-surface-variant leading-relaxed">
          Are you sure you want to delete all <span className="font-bold text-on-surface">{count} selected items</span>? This action cannot be undone.
        </div>

        <DialogFooter className="p-0 pt-4 mt-2 bg-transparent border-outline-variant">
          <Button
            variant="outline"
            onClick={handleClose}
            className="border-outline-variant text-on-surface-variant hover:text-on-surface"
          >
            Cancel
          </Button>
          <Button
            variant="destructive"
            onClick={handleConfirm}
            className="bg-error hover:bg-error/90 text-on-error font-bold shadow-xs"
          >
            Delete All ({count})
          </Button>
        </DialogFooter>
      </Dialog>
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
    <Dialog
      open={isOpen || !!deleteTarget || !!batchDeleteTargets}
      onClose={handleClose}
      overlayClassName="z-200 bg-black/75 backdrop-blur-sm animate-fade-in"
      className="w-full max-w-sm bg-surface-container border-outline-variant rounded-xl shadow-2xl p-5"
    >
      <DialogHeader className="p-0 pb-3 mb-3 bg-transparent border-outline-variant">
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined text-error">delete</span>
          <DialogTitle className="font-headline-sm text-sm font-bold text-on-surface">
            Delete {isFolder ? 'Folder' : 'Request'}
          </DialogTitle>
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={handleClose}
          className="size-7 text-on-surface-variant hover:text-on-surface"
        >
          <span className="material-symbols-outlined text-lg">close</span>
        </Button>
      </DialogHeader>

      <div className="py-2 text-xs text-on-surface-variant leading-relaxed">
        Are you sure you want to delete <span className="font-bold text-on-surface font-mono">&quot;{name}&quot;</span>
        {isFolder ? ' and all requests inside it' : ''}? This action cannot be undone.
      </div>

      <DialogFooter className="p-0 pt-4 mt-2 bg-transparent border-outline-variant">
        <Button
          variant="outline"
          onClick={handleClose}
          className="border-outline-variant text-on-surface-variant hover:text-on-surface"
        >
          Cancel
        </Button>
        <Button
          variant="destructive"
          onClick={handleConfirm}
          className="bg-error hover:bg-error/90 text-on-error font-bold shadow-xs"
        >
          Delete
        </Button>
      </DialogFooter>
    </Dialog>
  );
};
