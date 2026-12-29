import React, { useState } from 'react';
import { Button, Dialog, DialogFooter, DialogHeader, DialogTitle, Input, Label } from '../../../../../core/ui';
import { ApiFolder, ApiRequestItem } from '../../types/request';

export interface SaveTargetModalState {
  request: ApiRequestItem;
  selectedFolderId: string;
}

export interface SaveTargetModalProps {
  isOpen?: boolean;
  saveTargetModal?: SaveTargetModalState | null;
  initialName?: string;
  folders: ApiFolder[];
  onClose: () => void;
  onSave?: (name: string, folderId: string) => void;
  onChangeRequestName?: (name: string) => void;
  onChangeFolderId?: (folderId: string) => void;
  onConfirmSave?: (req: ApiRequestItem, folderId: string) => void;
}

export const SaveTargetModal: React.FC<SaveTargetModalProps> = ({
  isOpen = true,
  saveTargetModal,
  initialName = '',
  folders,
  onClose,
  onSave,
  onChangeRequestName,
  onChangeFolderId,
  onConfirmSave,
}) => {
  const reqName = saveTargetModal?.request?.name ?? initialName;
  const [name, setName] = useState(reqName);
  const [folderId, setFolderId] = useState(saveTargetModal?.selectedFolderId ?? '');

  if (!isOpen && !saveTargetModal) return null;

  const handleNameChange = (val: string) => {
    setName(val);
    if (onChangeRequestName) onChangeRequestName(val);
  };

  const handleFolderChange = (val: string) => {
    setFolderId(val);
    if (onChangeFolderId) onChangeFolderId(val);
  };

  const handleConfirm = () => {
    if (saveTargetModal && onConfirmSave) {
      onConfirmSave(saveTargetModal.request, folderId);
    } else if (onSave) {
      onSave(name, folderId);
    }
  };

  return (
    <Dialog
      open={isOpen || !!saveTargetModal}
      onClose={onClose}
      overlayClassName="z-200 bg-black/75 backdrop-blur-sm animate-fade-in"
      className="w-full max-w-sm bg-surface-container border-outline-variant rounded-xl shadow-2xl p-5"
    >
      <DialogHeader className="p-0 pb-3 mb-3 bg-transparent border-outline-variant">
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined text-primary">save</span>
          <DialogTitle className="font-headline-sm text-sm font-bold text-on-surface">
            Save to Location
          </DialogTitle>
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={onClose}
          className="size-7 text-on-surface-variant hover:text-on-surface"
        >
          <span className="material-symbols-outlined text-lg">close</span>
        </Button>
      </DialogHeader>

      <div className="space-y-3">
        <div>
          <Label className="text-xs font-semibold text-on-surface block mb-1">
            Request Name
          </Label>
          <Input
            type="text"
            value={name}
            onChange={(e) => handleNameChange(e.target.value)}
            className="bg-surface-container-low border-outline-variant text-on-surface focus:border-primary"
            placeholder="Enter request name"
            autoFocus
          />
        </div>

        <div>
          <Label className="text-xs font-semibold text-on-surface block mb-1">
            Destination Folder
          </Label>
          <div className="relative">
            <select
              value={folderId}
              onChange={(e) => handleFolderChange(e.target.value)}
              className="w-full bg-surface-container-low border border-outline-variant rounded-lg pl-3 pr-8 py-1.5 text-xs text-on-surface focus:outline-hidden focus:border-primary appearance-none cursor-pointer"
            >
              <option value="" className="bg-surface-container-low text-on-surface">(Root Collection)</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id} className="bg-surface-container-low text-on-surface">
                  📁 {f.name}
                </option>
              ))}
            </select>
            <span className="material-symbols-outlined text-lg text-on-surface-variant pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2">
              expand_more
            </span>
          </div>
        </div>
      </div>

      <DialogFooter className="p-0 mt-5 pt-3 bg-transparent border-outline-variant">
        <Button
          variant="outline"
          onClick={onClose}
          className="border-outline-variant text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high"
        >
          Cancel
        </Button>
        <Button
          aria-label="Save"
          onClick={handleConfirm}
          className="bg-primary hover:bg-primary/90 text-on-primary font-semibold shadow-xs"
        >
          Save
        </Button>
      </DialogFooter>
    </Dialog>
  );
};
