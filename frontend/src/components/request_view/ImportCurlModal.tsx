import React, { useState, useEffect } from 'react';
import { ApiFolder, ApiRequestItem, HttpMethod } from '../../types/request';
import { parseCurlCommand } from '../../utils/postman';
import { getMethodColor } from '../../constants/headers';
import { useI18n } from '../../utils/i18n';
import { ImportTargetOption, FolderPickerModal, getFolderPathString } from './FolderPickerModal';

interface ImportCurlModalProps {
  isOpen: boolean;
  activeProjectId: string;
  folders?: ApiFolder[];
  onClose: () => void;
  onImportAsNew: (req: ApiRequestItem, targetOption?: ImportTargetOption) => void;
  onApplyToCurrent?: (req: ApiRequestItem) => void;
  hasActiveTab?: boolean;
}

export const ImportCurlModal: React.FC<ImportCurlModalProps> = ({
  isOpen,
  activeProjectId,
  folders = [],
  onClose,
  onImportAsNew,
  onApplyToCurrent,
  hasActiveTab = false,
}) => {
  const { t } = useI18n();
  const [curlText, setCurlText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<ApiRequestItem | null>(null);

  // Destination Target Options
  const [targetType, setTargetType] = useState<'root' | 'existing_folder' | 'new_folder'>('root');
  const [selectedFolderId, setSelectedFolderId] = useState<string>('');
  const [newFolderName, setNewFolderName] = useState<string>('Imported Requests');
  const [isFolderPickerOpen, setIsFolderPickerOpen] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen) {
      setCurlText('');
      setError(null);
      setPreview(null);
      setTargetType('root');
      setNewFolderName('Imported Requests');
      if (folders.length > 0) {
        setSelectedFolderId(folders[0].id);
      }
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleChange = (text: string) => {
    setCurlText(text);
    setError(null);
    if (!text.trim()) {
      setPreview(null);
      return;
    }
    try {
      const parsed = parseCurlCommand(text, activeProjectId);
      setPreview(parsed);
    } catch (err: any) {
      setPreview(null);
      setError(err?.message || 'Failed to parse cURL command');
    }
  };

  const handleImportAsNewClick = () => {
    if (!preview) return;
    if (targetType === 'existing_folder' && folders.length > 0 && !selectedFolderId) {
      setError('Please select a target folder');
      return;
    }
    if (targetType === 'new_folder' && !newFolderName.trim()) {
      setError('Please enter a folder name');
      return;
    }

    onImportAsNew(preview, {
      type: targetType,
      folderId: targetType === 'existing_folder' ? (selectedFolderId || folders[0]?.id) : undefined,
      newFolderName: targetType === 'new_folder' ? newFolderName.trim() : undefined,
    });
    onClose();
  };

  const methodColor = preview ? getMethodColor(preview.method as HttpMethod).text : 'text-primary';

  return (
    <div
      data-testid="import-curl-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-surface-container-high border border-outline-variant rounded-2xl w-full max-w-lg shadow-2xl flex flex-col max-h-[90vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-outline-variant/60">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-primary/10 flex items-center justify-center text-primary">
              <span className="material-symbols-outlined text-[18px]">terminal</span>
            </div>
            <div>
              <h2 className="text-sm font-bold text-on-surface">Import cURL</h2>
              <p className="text-[11px] text-on-surface-variant">Paste a cURL command to import headers, params & body</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        {/* Content */}
        <div className="p-4 space-y-3 overflow-y-auto flex-1 text-xs">
          <textarea
            rows={5}
            placeholder={`curl -X POST https://api.example.com/v1/users \\\n  -H "Authorization: Bearer token" \\\n  -H "Content-Type: application/json" \\\n  -d '{"name": "Alice"}'`}
            value={curlText}
            onChange={(e) => handleChange(e.target.value)}
            className="w-full bg-surface-container-lowest border border-outline-variant rounded-xl p-3 font-mono text-[11px] text-on-surface focus:border-primary focus:outline-none transition-colors"
          />

          {/* Import Destination Selection */}
          <div className="space-y-2 pt-2 border-t border-outline-variant/60">
            <label className="text-[11px] font-bold text-on-surface uppercase tracking-wider block">
              Import Destination
            </label>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setTargetType('root')}
                className={`flex flex-col items-center justify-center p-2 rounded-xl border text-center transition-all cursor-pointer ${
                  targetType === 'root'
                    ? 'border-primary bg-primary/10 text-primary font-semibold shadow-xs'
                    : 'border-outline-variant hover:border-outline-variant/80 bg-surface-container-lowest/60 text-on-surface'
                }`}
              >
                <span className="material-symbols-outlined text-[17px] mb-1">home</span>
                <span className="text-xs">Root Level</span>
              </button>

              <button
                type="button"
                onClick={() => setTargetType('existing_folder')}
                className={`flex flex-col items-center justify-center p-2 rounded-xl border text-center transition-all cursor-pointer ${
                  targetType === 'existing_folder'
                    ? 'border-primary bg-primary/10 text-primary font-semibold shadow-xs'
                    : 'border-outline-variant hover:border-outline-variant/80 bg-surface-container-lowest/60 text-on-surface'
                }`}
              >
                <span className="material-symbols-outlined text-[17px] mb-1">folder</span>
                <span className="text-xs">Select Folder</span>
              </button>

              <button
                type="button"
                onClick={() => setTargetType('new_folder')}
                className={`flex flex-col items-center justify-center p-2 rounded-xl border text-center transition-all cursor-pointer ${
                  targetType === 'new_folder'
                    ? 'border-primary bg-primary/10 text-primary font-semibold shadow-xs'
                    : 'border-outline-variant hover:border-outline-variant/80 bg-surface-container-lowest/60 text-on-surface'
                }`}
              >
                <span className="material-symbols-outlined text-[17px] mb-1">create_new_folder</span>
                <span className="text-xs">New Folder</span>
              </button>
            </div>

            {/* Existing Folder Select with Hierarchical Modal Picker */}
            {targetType === 'existing_folder' && (
              <div className="pt-1 animate-fade-in">
                {folders.length === 0 ? (
                  <div className="p-2.5 bg-surface-container-lowest border border-outline-variant rounded-xl text-on-surface-variant text-[11px] text-center">
                    No folders found in this project. Items will be imported to root or you can choose &ldquo;New Folder&rdquo;.
                  </div>
                ) : (
                  <div>
                    <label className="text-[11px] font-medium text-on-surface-variant block mb-1.5">
                      Destination Folder (Hierarchy):
                    </label>
                    <div
                      onClick={() => setIsFolderPickerOpen(true)}
                      className="w-full bg-surface-container-lowest border border-outline-variant hover:border-primary/60 rounded-xl p-2.5 flex items-center justify-between gap-2.5 cursor-pointer transition-colors group shadow-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center text-primary shrink-0 group-hover:bg-primary/20 transition-colors">
                          <span className="material-symbols-outlined text-[17px]">folder_open</span>
                        </div>
                        <div className="min-w-0 flex-1 text-xs">
                          {selectedFolderId ? (
                            <span className="font-mono text-primary font-medium truncate block">
                              {getFolderPathString(selectedFolderId, folders)}
                            </span>
                          ) : (
                            <span className="text-on-surface-variant italic">
                              Click to select target folder...
                            </span>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsFolderPickerOpen(true);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-surface-container hover:bg-surface-container-high border border-outline-variant text-[11px] font-semibold text-on-surface flex items-center gap-1 shrink-0 transition-colors cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[14px]">account_tree</span>
                        <span>Browse...</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* New Folder Name Input */}
            {targetType === 'new_folder' && (
              <div className="pt-1 animate-fade-in">
                <label className="text-[11px] font-medium text-on-surface-variant block mb-1">
                  New Folder Name:
                </label>
                <input
                  type="text"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="Enter new folder name..."
                  className="w-full bg-surface-container-lowest border border-outline-variant rounded-xl p-2 text-xs text-on-surface focus:border-primary focus:outline-none"
                />
              </div>
            )}
          </div>

          {error && (
            <div className="p-3 bg-error/10 border border-error/20 rounded-xl text-error text-xs flex items-center gap-2">
              <span className="material-symbols-outlined text-[16px]">error</span>
              <span>{error}</span>
            </div>
          )}

          {preview && (
            <div className="bg-surface-container-lowest/80 border border-outline-variant rounded-xl p-3 space-y-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className={`font-mono font-bold text-xs ${methodColor}`}>
                  {preview.method}
                </span>
                <span className="text-on-surface font-mono text-xs truncate flex-1" title={preview.url}>
                  {preview.url}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-on-surface-variant border-t border-outline-variant/40">
                <span>Headers: <strong>{preview.headers.filter((h) => h.key).length}</strong></span>
                <span>Query Params: <strong>{preview.params.filter((p) => p.key).length}</strong></span>
                <span>Auth: <strong>{preview.authType}</strong></span>
                <span>Body: <strong>{preview.bodyType}</strong></span>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-outline-variant/60 flex items-center justify-end gap-2 bg-surface-container">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
          >
            {t('common.cancel', 'Cancel')}
          </button>

          {hasActiveTab && onApplyToCurrent && (
            <button
              type="button"
              disabled={!preview}
              onClick={() => {
                if (preview) {
                  onApplyToCurrent(preview);
                  onClose();
                }
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
                preview
                  ? 'border-primary/40 text-primary hover:bg-primary/10 cursor-pointer'
                  : 'border-outline-variant/40 text-on-surface-variant/40 cursor-not-allowed'
              }`}
            >
              Apply to Active Tab
            </button>
          )}

          <button
            type="button"
            data-testid="confirm-curl-import-btn"
            disabled={!preview}
            onClick={handleImportAsNewClick}
            className={`px-4 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
              preview
                ? 'bg-primary hover:bg-primary/90 text-on-primary shadow-xs cursor-pointer'
                : 'bg-surface-container-highest text-on-surface-variant/40 cursor-not-allowed'
            }`}
          >
            <span className="material-symbols-outlined text-[14px]">add_circle</span>
            <span>Import as New Request</span>
          </button>
        </div>
      </div>

      {/* Hierarchical Folder Picker Modal */}
      <FolderPickerModal
        isOpen={isFolderPickerOpen}
        folders={folders}
        selectedFolderId={selectedFolderId}
        onSelect={(folderId) => setSelectedFolderId(folderId)}
        onClose={() => setIsFolderPickerOpen(false)}
      />
    </div>
  );
};
