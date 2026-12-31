import React, { useState, useEffect } from 'react';
import { MaterialIcon } from '../icons/MaterialIcon';
import { Button, Dialog, DialogFooter, DialogHeader, DialogTitle, Input, Label } from '../../../../../core/ui';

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
    <Dialog
      open={isOpen}
      onClose={onClose}
      overlayClassName="z-200 bg-black/75 backdrop-blur-sm animate-fade-in"
      className="w-full max-w-md bg-surface-container border-outline-variant rounded-xl shadow-2xl p-6"
    >
      <DialogHeader className="p-0 pb-4 mb-4 bg-transparent border-outline-variant">
        <div className="flex items-center gap-2">
          <MaterialIcon name="edit_note" className="text-primary" />
          <DialogTitle className="font-headline-sm text-headline-sm text-on-surface">Edit Project</DialogTitle>
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={onClose}
          className="text-on-surface-variant hover:text-on-surface"
        >
          <MaterialIcon name="close" className="text-xl" />
        </Button>
      </DialogHeader>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <Label className="block font-label-xs text-label-xs text-on-surface-variant uppercase tracking-wider mb-1.5">
            Project Name *
          </Label>
          <Input
            type="text"
            required
            autoFocus
            value={name}
            onChange={handleNameChange}
            placeholder="e.g. Identity Service API"
            className="h-9 bg-surface-container-lowest border-outline-variant text-on-surface placeholder:text-on-surface-variant/50 focus:border-primary"
          />
        </div>

        <div>
          <Label className="block font-label-xs text-label-xs text-on-surface-variant uppercase tracking-wider mb-1.5">
            Description (Optional)
          </Label>
          <textarea
            rows={3}
            value={desc}
            onChange={handleDescChange}
            placeholder="Describe the purpose of this project..."
            className="w-full px-3 py-2 bg-surface-container-lowest border border-outline-variant rounded-lg text-body-md text-on-surface placeholder:text-on-surface-variant/50 focus:outline-hidden focus:border-primary focus:ring-1 focus:ring-primary transition-colors resize-none text-xs"
          />
        </div>

        <DialogFooter className="p-0 pt-2 bg-transparent border-outline-variant gap-3">
          <Button
            variant="outline"
            onClick={onClose}
            className="rounded-xl border-outline-variant text-on-surface-variant hover:text-on-surface font-semibold"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={isSubmitting}
            className="rounded-xl bg-primary hover:bg-primary/90 text-on-primary font-semibold shadow-xs"
          >
            {isSubmitting ? 'Saving...' : 'Save Changes'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
};
