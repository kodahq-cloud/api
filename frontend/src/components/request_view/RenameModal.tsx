import React, { useState, useEffect } from 'react';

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
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
      <div className="w-full max-w-sm bg-surface-container border border-outline-variant rounded-xl shadow-2xl p-5 relative">
        <div className="flex items-center justify-between pb-3 mb-3 border-b border-outline-variant">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-primary">edit</span>
            <h3 className="font-headline-sm text-sm font-bold text-on-surface">
              Rename {isFolder ? 'Folder' : 'Request'}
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

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block font-label-xs text-[10px] text-on-surface-variant uppercase tracking-wider mb-1.5 font-semibold">
              Name *
            </label>
            <input
              type="text"
              required
              autoFocus
              value={val}
              onChange={handleChange}
              placeholder={`Enter new ${isFolder ? 'folder' : 'request'} name`}
              className="w-full px-3 py-2 bg-surface-container-low border border-outline-variant rounded-lg text-xs font-medium text-on-surface focus:outline-none focus:border-primary"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-outline-variant">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 border border-outline-variant text-on-surface-variant hover:text-on-surface rounded-lg text-xs transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 bg-primary hover:bg-primary/90 text-on-primary rounded-lg text-xs font-semibold shadow-xs transition-all cursor-pointer"
            >
              Save
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
