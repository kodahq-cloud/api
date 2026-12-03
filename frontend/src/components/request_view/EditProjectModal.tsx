import React, { useState, useEffect } from 'react';

export interface EditProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialName?: string;
  initialDescription?: string;
  editProjectName?: string;
  setEditProjectName?: (name: string) => void;
  editProjectDesc?: string;
  setEditProjectDesc?: (desc: string) => void;
  onSave?: (name: string, description: string) => Promise<void> | void;
  onSubmit?: (e: React.FormEvent) => void;
  isSubmitting?: boolean;
}

export const EditProjectModal: React.FC<EditProjectModalProps> = ({
  isOpen,
  onClose,
  initialName = '',
  initialDescription = '',
  editProjectName,
  setEditProjectName,
  editProjectDesc,
  setEditProjectDesc,
  onSave,
  onSubmit,
  isSubmitting = false,
}) => {
  const [name, setName] = useState(editProjectName ?? initialName);
  const [desc, setDesc] = useState(editProjectDesc ?? initialDescription);

  useEffect(() => {
    setName(editProjectName ?? initialName);
  }, [editProjectName, initialName]);

  useEffect(() => {
    setDesc(editProjectDesc ?? initialDescription);
  }, [editProjectDesc, initialDescription]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (onSubmit) {
      onSubmit(e);
    } else if (onSave) {
      await onSave(name, desc);
      onClose();
    }
  };

  const handleNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setName(e.target.value);
    if (setEditProjectName) setEditProjectName(e.target.value);
  };

  const handleDescChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setDesc(e.target.value);
    if (setEditProjectDesc) setEditProjectDesc(e.target.value);
  };

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
      <div className="w-full max-w-md bg-surface-container border border-outline-variant rounded-xl shadow-2xl p-6 relative">
        <div className="flex items-center justify-between pb-4 mb-4 border-b border-outline-variant">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-primary">edit_note</span>
            <h3 className="font-headline-sm text-headline-sm text-on-surface">Edit Project</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block font-label-xs text-label-xs text-on-surface-variant uppercase tracking-wider mb-1.5">
              Project Name *
            </label>
            <input
              type="text"
              required
              autoFocus
              value={name}
              onChange={handleNameChange}
              placeholder="e.g. Identity Service API"
              className="w-full px-3 py-2 bg-surface-container-lowest border border-outline-variant rounded-lg text-body-md text-on-surface placeholder:text-on-surface-variant/50 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-colors text-xs"
            />
          </div>

          <div>
            <label className="block font-label-xs text-label-xs text-on-surface-variant uppercase tracking-wider mb-1.5">
              Description (Optional)
            </label>
            <textarea
              rows={3}
              value={desc}
              onChange={handleDescChange}
              placeholder="Describe the purpose of this project..."
              className="w-full px-3 py-2 bg-surface-container-lowest border border-outline-variant rounded-lg text-body-md text-on-surface placeholder:text-on-surface-variant/50 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-colors resize-none text-xs"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-outline-variant">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-outline-variant text-on-surface-variant hover:text-on-surface rounded-xl text-xs font-semibold transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2 bg-primary hover:bg-primary/90 text-on-primary rounded-xl text-xs font-semibold shadow-xs transition-all cursor-pointer disabled:opacity-50"
            >
              {isSubmitting ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
