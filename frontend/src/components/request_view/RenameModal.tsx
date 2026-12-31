import React, { useState, useEffect } from 'react';
import { MaterialIcon } from '../icons/MaterialIcon';
import { Button, Dialog, DialogFooter, DialogHeader, DialogTitle, Input, Label } from '../../../../../core/ui';

export interface RenameTarget {
  id: string;
  name: string;
  isFolder: boolean;
}

export interface RenameModalProps {
  isOpen?: boolean;
  targetName?: string;
  targetType?: 'folder' | 'request';
  renameTarget?: RenameTarget | null;
  renameInputValue?: string;
  setRenameInputValue?: (value: string) => void;
  onClose: () => void;
  onSave?: (newName: string) => void;
  onConfirmRename?: (id: string, isFolder: boolean, newName: string) => void;
}

export const RenameModal: React.FC<RenameModalProps> = ({
  isOpen = true,
  targetName,
  targetType = 'request',
  renameTarget,
  renameInputValue,
  setRenameInputValue,
  onClose,
  onSave,
  onConfirmRename,
}) => {
  const initial = renameInputValue ?? targetName ?? renameTarget?.name ?? '';
  const [val, setVal] = useState(initial);

  useEffect(() => {
    setVal(initial);
  }, [initial]);

  if (!isOpen && !renameTarget) return null;

  const isFolder = targetType === 'folder' || renameTarget?.isFolder;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!val.trim()) return;
    if (renameTarget && onConfirmRename) {
      onConfirmRename(renameTarget.id, renameTarget.isFolder, val.trim());
    } else if (onSave) {
      onSave(val.trim());
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setVal(e.target.value);
    if (setRenameInputValue) setRenameInputValue(e.target.value);
  };

  return (
    <Dialog
      open={isOpen || !!renameTarget}
      onClose={onClose}
      overlayClassName="z-200 bg-black/75 backdrop-blur-sm animate-fade-in"
      className="w-full max-w-sm bg-surface-container border-outline-variant rounded-xl shadow-2xl p-5"
    >
      <DialogHeader className="p-0 pb-3 mb-3 bg-transparent border-outline-variant">
        <div className="flex items-center gap-2">
          <MaterialIcon name="edit" className="text-primary" />
          <DialogTitle className="font-headline-sm text-sm font-bold text-on-surface">
            Rename {isFolder ? 'Folder' : 'Request'}
          </DialogTitle>
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={onClose}
          className="size-7 text-on-surface-variant hover:text-on-surface"
        >
          <MaterialIcon name="close" className="text-lg" />
        </Button>
      </DialogHeader>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <Label className="block font-label-xs text-2xs text-on-surface-variant uppercase tracking-wider mb-1.5 font-semibold">
            Name *
          </Label>
          <Input
            type="text"
            required
            autoFocus
            value={val}
            onChange={handleChange}
            placeholder={`Enter new ${isFolder ? 'folder' : 'request'} name`}
            className="h-9 bg-surface-container-low border-outline-variant font-medium text-on-surface focus:border-primary"
          />
        </div>

        <DialogFooter className="p-0 pt-2 bg-transparent border-outline-variant">
          <Button
            variant="outline"
            onClick={onClose}
            className="border-outline-variant text-on-surface-variant hover:text-on-surface"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            className="bg-primary hover:bg-primary/90 text-on-primary font-semibold shadow-xs"
          >
            Save
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
};
