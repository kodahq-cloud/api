import React, { useState } from 'react';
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
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
      <div className="w-full max-w-sm bg-surface-container border border-outline-variant rounded-xl shadow-2xl p-5 relative">
        <div className="flex items-center justify-between pb-3 mb-3 border-b border-outline-variant">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-primary">save</span>
            <h3 className="font-headline-sm text-sm font-bold text-on-surface">
              Save to Location
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <label className="text-xs font-semibold text-on-surface block mb-1">
              Request Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
              className="w-full bg-surface-container-low border border-outline-variant rounded-lg px-3 py-1.5 text-xs text-on-surface focus:outline-none focus:border-primary"
              placeholder="Enter request name"
              autoFocus
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-on-surface block mb-1">
              Destination Folder
            </label>
            <div className="relative">
              <select
                value={folderId}
                onChange={(e) => handleFolderChange(e.target.value)}
                className="w-full bg-surface-container-low border border-outline-variant rounded-lg pl-3 pr-8 py-1.5 text-xs text-on-surface focus:outline-none focus:border-primary appearance-none cursor-pointer"
              >
                <option value="" className="bg-surface-container-low text-on-surface">(Root Collection)</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id} className="bg-surface-container-low text-on-surface">
                    📁 {f.name}
                  </option>
                ))}
              </select>
              <span className="material-symbols-outlined text-[18px] text-on-surface-variant pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2">
                expand_more
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 mt-5 pt-3 border-t border-outline-variant">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg border border-outline-variant text-xs text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            aria-label="Save"
            onClick={handleConfirm}
            className="px-4 py-1.5 rounded-lg bg-primary hover:bg-primary/90 text-on-primary text-xs font-semibold transition-colors cursor-pointer shadow-xs"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
};
