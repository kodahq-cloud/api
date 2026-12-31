import React, { useState, useRef, useEffect } from 'react';
import { MaterialIcon } from '../icons/MaterialIcon';
import {
  Button,
  Dialog,
  DialogBody,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from '../../../../../core/ui';
import { ApiFolder, ApiRequestItem, Environment } from '../../types/request';
import { parseAnyCollection } from '../../utils/postman';
import { parseBrunoDirectoryFiles } from '../../utils/bruno';
import {
  resolveImportTargets,
  applyConflictResolutions,
  ConflictResolution,
  ImportConflictItem,
} from '../../utils/importConflict';
import { useI18n } from '../../utils/i18n';
import { FolderPickerModal, getFolderPathString } from './FolderPickerModal';

export interface ImportTargetOption {
  type: 'root' | 'existing_folder' | 'new_folder';
  folderId?: string;
  newFolderName?: string;
}

interface ImportPostmanModalProps {
  isOpen: boolean;
  activeProjectId: string;
  folders?: ApiFolder[];
  requests?: ApiRequestItem[];
  onClose: () => void;
  onImport: (
    folders: ApiFolder[],
    requests: ApiRequestItem[],
    collectionName: string,
    targetOption?: ImportTargetOption,
    environments?: Environment[]
  ) => Promise<void>;
}

export const ImportPostmanModal: React.FC<ImportPostmanModalProps> = ({
  isOpen,
  activeProjectId,
  folders = [],
  requests = [],
  onClose,
  onImport,
}) => {
  const { t } = useI18n();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const [importMode, setImportMode] = useState<'file' | 'paste' | 'bruno'>('file');
  const [pasteContent, setPasteContent] = useState<string>('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Destination Target Options
  const [targetType, setTargetType] = useState<'root' | 'existing_folder' | 'new_folder'>('root');
  const [selectedFolderId, setSelectedFolderId] = useState<string>('');
  const [newFolderName, setNewFolderName] = useState<string>('');
  const [isFolderPickerOpen, setIsFolderPickerOpen] = useState<boolean>(false);

  const [preview, setPreview] = useState<{
    format: 'postman' | 'koda' | 'openapi' | 'har' | 'insomnia' | 'bruno' | 'yaml';
    collectionName: string;
    folders: ApiFolder[];
    requests: ApiRequestItem[];
    environments: Environment[];
  } | null>(null);

  const [conflictState, setConflictState] = useState<{
    foldersToCreate: ApiFolder[];
    nonConflictingRequests: ApiRequestItem[];
    conflicts: ImportConflictItem[];
    currentIndex: number;
    decisions: ConflictResolution[];
  } | null>(null);
  const [applyToAll, setApplyToAll] = useState(false);

  useEffect(() => {
    if (isOpen) {
      if (folders.length > 0 && !selectedFolderId) {
        setSelectedFolderId(folders[0].id);
      }
    } else {
      setImportMode('file');
      setPasteContent('');
      setFileName(null);
      setError(null);
      setPreview(null);
      setConflictState(null);
      setApplyToAll(false);
      setTargetType('root');
      setNewFolderName('');
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleModeChange = (mode: 'file' | 'paste' | 'bruno') => {
    if (mode === importMode) return;
    setImportMode(mode);
    setError(null);
    setPreview(null);
    setConflictState(null);
    setApplyToAll(false);
    setFileName(null);
    if (mode !== 'paste') {
      setPasteContent('');
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (folderInputRef.current) folderInputRef.current.value = '';
  };

  const handlePasteChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value;
    setPasteContent(value);
    validateAndPreview(value);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    processFile(file);
  };

  const handleFolderChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    setError(null);
    setFileName(`${fileList.length} files (Bruno Folder)`);
    try {
      const entries: { path: string; content: string }[] = [];
      for (const file of Array.from(fileList)) {
        const rel = (file as any).webkitRelativePath || file.name;
        if (rel.toLowerCase().endsWith('.bru') || rel.endsWith('bruno.json')) {
          entries.push({ path: rel, content: await file.text() });
        }
      }
      const res = parseBrunoDirectoryFiles(entries, activeProjectId);
      if (res.requests.length === 0) {
        throw new Error('No valid .bru requests found in the selected directory.');
      }
      setPreview({
        format: 'bruno',
        collectionName: res.projectName,
        folders: res.folders,
        requests: res.requests,
        environments: [],
      });
    } catch (err: any) {
      setError(err?.message || 'Failed to parse Bruno directory');
      setPreview(null);
    }
  };

  const processFile = (file: File) => {
    setFileName(file.name);
    setError(null);
    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      validateAndPreview(content);
    };
    reader.onerror = () => {
      setError('Failed to read file');
    };
    reader.readAsText(file);
  };

  const validateAndPreview = (content: string) => {
    setError(null);
    if (!content.trim()) {
      setPreview(null);
      return;
    }
    try {
      const parsed = parseAnyCollection(content, activeProjectId);
      setPreview({
        format: parsed.format,
        collectionName: parsed.projectName,
        folders: parsed.folders,
        requests: parsed.requests,
        environments: parsed.environments || (parsed.environment ? [parsed.environment] : []),
      });
      if (!newFolderName) {
        setNewFolderName(parsed.projectName || 'Imported Collection');
      }
    } catch (err: any) {
      setPreview(null);
      setError(err?.message || 'Invalid collection JSON format');
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      processFile(file);
    }
  };

  const finalizeImport = async (
    foldersToCreate: ApiFolder[],
    finalRequests: ApiRequestItem[]
  ) => {
    if (!preview) return;
    setIsLoading(true);
    setError(null);
    try {
      await onImport(
        foldersToCreate,
        finalRequests,
        preview.collectionName,
        undefined,
        preview.environments
      );
      setConflictState(null);
      setApplyToAll(false);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to import collection');
    } finally {
      setIsLoading(false);
    }
  };

  const handleExecuteImport = async () => {
    if (!preview) return;
    if (targetType === 'existing_folder' && folders.length > 0 && !selectedFolderId) {
      setError('Please select a target folder');
      return;
    }
    if (targetType === 'new_folder' && !newFolderName.trim()) {
      setError('Please enter a folder name');
      return;
    }

    const targetOption: ImportTargetOption = {
      type: targetType,
      folderId: targetType === 'existing_folder' ? (selectedFolderId || folders[0]?.id) : undefined,
      newFolderName: targetType === 'new_folder' ? (newFolderName.trim() || preview.collectionName) : undefined,
    };

    const resolved = resolveImportTargets({
      importedFolders: preview.folders,
      importedRequests: preview.requests,
      existingFolders: folders,
      existingRequests: requests,
      projectId: activeProjectId,
      collectionName: preview.collectionName,
      targetOption,
    });

    if (resolved.conflicts.length > 0) {
      setApplyToAll(false);
      setConflictState({
        foldersToCreate: resolved.foldersToCreate,
        nonConflictingRequests: resolved.nonConflictingRequests,
        conflicts: resolved.conflicts,
        currentIndex: 0,
        decisions: [],
      });
      return;
    }

    await finalizeImport(resolved.foldersToCreate, resolved.nonConflictingRequests);
  };

  const handleConflictDecision = async (decision: ConflictResolution) => {
    if (!conflictState) return;
    const { foldersToCreate, nonConflictingRequests, conflicts, currentIndex, decisions } = conflictState;

    if (applyToAll) {
      const allDecisions = [...decisions];
      for (let i = currentIndex; i < conflicts.length; i++) {
        allDecisions[i] = decision;
      }
      const finalRequests = applyConflictResolutions(nonConflictingRequests, conflicts, allDecisions);
      await finalizeImport(foldersToCreate, finalRequests);
      return;
    }

    const nextDecisions = [...decisions];
    nextDecisions[currentIndex] = decision;

    if (currentIndex + 1 < conflicts.length) {
      setConflictState({
        ...conflictState,
        currentIndex: currentIndex + 1,
        decisions: nextDecisions,
      });
    } else {
      const finalRequests = applyConflictResolutions(nonConflictingRequests, conflicts, nextDecisions);
      await finalizeImport(foldersToCreate, finalRequests);
    }
  };

  return (
    <>
      <Dialog
        open={isOpen}
        onClose={onClose}
        overlayClassName="z-50 animate-fade-in"
        className="bg-surface-container-high border-outline-variant rounded-2xl w-full max-w-xl shadow-2xl max-h-[90vh]"
      >
        <div data-testid="import-postman-modal" className="flex flex-col flex-1 min-h-0 overflow-hidden">
          {/* Header */}
          <DialogHeader className="p-4 bg-transparent border-outline-variant/60">
            <div className="flex items-center gap-2">
              <div className="size-8 rounded-xl bg-primary/10 flex items-center justify-center text-primary">
                <MaterialIcon name="upload_file" className="text-lg" />
              </div>
              <div>
                <DialogTitle className="text-sm font-bold text-on-surface">Import Collection</DialogTitle>
                <DialogDescription className="text-label text-on-surface-variant">
                  Upload a file, paste Postman/spec JSON, or import a Bruno folder
                </DialogDescription>
              </div>
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={onClose}
              className="size-7 text-on-surface-variant hover:text-on-surface hover:bg-surface-container"
            >
              <MaterialIcon name="close" className="text-lg" />
            </Button>
          </DialogHeader>

          {/* Content */}
          <DialogBody className="p-4 space-y-4 text-xs">
          {/* Import Source Tabs */}
          <div
            role="tablist"
            aria-label="Import source"
            className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-surface-container-lowest border border-outline-variant/80"
          >
            <button
              type="button"
              role="tab"
              aria-selected={importMode === 'file'}
              data-testid="import-tab-file"
              onClick={() => handleModeChange('file')}
              className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                importMode === 'file'
                  ? 'bg-primary text-on-primary shadow-xs'
                  : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container'
              }`}
            >
              <MaterialIcon name="upload_file" className="text-icon-sm" />
              <span>Upload File</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={importMode === 'paste'}
              data-testid="import-tab-paste"
              onClick={() => handleModeChange('paste')}
              className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                importMode === 'paste'
                  ? 'bg-primary text-on-primary shadow-xs'
                  : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container'
              }`}
            >
              <MaterialIcon name="content_paste" className="text-icon-sm" />
              <span>Paste Raw</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={importMode === 'bruno'}
              data-testid="import-tab-bruno"
              onClick={() => handleModeChange('bruno')}
              className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                importMode === 'bruno'
                  ? 'bg-primary text-on-primary shadow-xs'
                  : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container'
              }`}
            >
              <MaterialIcon name="folder_open" className="text-icon-sm" />
              <span>Bruno Folder</span>
            </button>
          </div>

          {/* Tab Panel: Upload File */}
          {importMode === 'file' && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-all ${
                isDragging
                  ? 'border-primary bg-primary/5 scale-[1.01]'
                  : 'border-outline-variant/80 hover:border-primary/60 bg-surface-container-lowest/50'
              }`}
            >
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileChange}
                accept=".json,.koda.json,.yaml,.yml,.har,.bru,application/json,application/x-yaml,text/yaml"
                className="hidden"
              />
              <MaterialIcon name="cloud_upload" className="text-4xl text-primary/80 mb-1.5" />
              <p className="font-semibold text-on-surface text-sm">
                {fileName ? fileName : 'Click to upload or drag & drop collection/spec file'}
              </p>
              <p className="text-label text-on-surface-variant mt-1">
                Supports Postman, OpenAPI/Swagger, HAR, Insomnia, Bruno (.bru), Git YAML, and Koda API (.koda.json)
              </p>
            </div>
          )}

          {/* Tab Panel: Paste Raw JSON/YAML */}
          {importMode === 'paste' && (
            <div className="space-y-1.5 animate-fade-in">
              <div className="flex items-center justify-between">
                <label className="text-label font-medium text-on-surface-variant">
                  Paste Postman JSON, Koda API JSON, OpenAPI/Swagger, HAR, or Insomnia content:
                </label>
                {pasteContent && (
                  <button
                    type="button"
                    onClick={() => {
                      setPasteContent('');
                      setPreview(null);
                      setError(null);
                    }}
                    className="text-label font-semibold text-on-surface-variant hover:text-error cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
              <textarea
                data-testid="import-paste-textarea"
                value={pasteContent}
                onChange={handlePasteChange}
                rows={8}
                spellCheck={false}
                placeholder={'{\n  "info": {\n    "name": "My Postman Collection",\n    "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"\n  },\n  "item": []\n}'}
                className="w-full rounded-xl bg-surface-container-lowest border border-outline-variant focus:border-primary focus:outline-none p-3 font-mono text-xs text-on-surface placeholder:text-on-surface-variant/50 resize-y"
              />
            </div>
          )}

          {/* Tab Panel: Bruno Folder */}
          {importMode === 'bruno' && (
            <div
              onClick={() => folderInputRef.current?.click()}
              className="border-2 border-dashed border-outline-variant/80 hover:border-primary/60 bg-surface-container-lowest/50 rounded-xl p-8 text-center cursor-pointer transition-all animate-fade-in"
            >
              <input
                type="file"
                ref={folderInputRef}
                onChange={handleFolderChange}
                {...({ webkitdirectory: '', directory: '' } as any)}
                className="hidden"
              />
              <MaterialIcon name="folder_open" className="text-4xl text-primary/80 mb-1.5" />
              <p className="font-semibold text-on-surface text-sm">
                {fileName ? fileName : 'Select a Bruno Collection Folder'}
              </p>
              <p className="text-label text-on-surface-variant mt-1">
                Scans the folder recursively for <code className="font-mono">.bru</code> requests and <code className="font-mono">bruno.json</code>
              </p>
              <div className="mt-3 flex justify-center">
                <span className="px-3.5 py-1.5 rounded-lg text-label font-semibold bg-surface-container-high text-on-surface border border-outline-variant">
                  {fileName ? 'Change Folder' : 'Browse Bruno Folder'}
                </span>
              </div>
            </div>
          )}

          {/* Import Destination Selection */}
          <div className="space-y-2 pt-2 border-t border-outline-variant/60">
            <label className="text-label font-bold text-on-surface uppercase tracking-wider block">
              Import Destination
            </label>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setTargetType('root')}
                className={`flex flex-col items-center justify-center p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                  targetType === 'root'
                    ? 'border-primary bg-primary/10 text-primary font-semibold shadow-xs'
                    : 'border-outline-variant hover:border-outline-variant/80 bg-surface-container-lowest/60 text-on-surface'
                }`}
              >
                <MaterialIcon name="home" className="text-lg mb-1" />
                <span className="text-xs">Root Level</span>
              </button>

              <button
                type="button"
                onClick={() => setTargetType('existing_folder')}
                className={`flex flex-col items-center justify-center p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                  targetType === 'existing_folder'
                    ? 'border-primary bg-primary/10 text-primary font-semibold shadow-xs'
                    : 'border-outline-variant hover:border-outline-variant/80 bg-surface-container-lowest/60 text-on-surface'
                }`}
              >
                <MaterialIcon name="folder" className="text-lg mb-1" />
                <span className="text-xs">Select Folder</span>
              </button>

              <button
                type="button"
                onClick={() => setTargetType('new_folder')}
                className={`flex flex-col items-center justify-center p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                  targetType === 'new_folder'
                    ? 'border-primary bg-primary/10 text-primary font-semibold shadow-xs'
                    : 'border-outline-variant hover:border-outline-variant/80 bg-surface-container-lowest/60 text-on-surface'
                }`}
              >
                <MaterialIcon name="create_new_folder" className="text-lg mb-1" />
                <span className="text-xs">New Folder</span>
              </button>
            </div>

            {/* Existing Folder Select with Hierarchical Modal Picker */}
            {targetType === 'existing_folder' && (
              <div className="pt-1 animate-fade-in">
                {folders.length === 0 ? (
                  <div className="p-2.5 bg-surface-container-lowest border border-outline-variant rounded-xl text-on-surface-variant text-label text-center">
                    No folders found in this project. Items will be imported to root or you can choose &ldquo;New Folder&rdquo;.
                  </div>
                ) : (
                  <div>
                    <label className="text-label font-medium text-on-surface-variant block mb-1.5">
                      Destination Folder (Hierarchy):
                    </label>
                    <div
                      onClick={() => setIsFolderPickerOpen(true)}
                      className="w-full bg-surface-container-lowest border border-outline-variant hover:border-primary/60 rounded-xl p-2.5 flex items-center justify-between gap-2.5 cursor-pointer transition-colors group shadow-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <div className="size-7 rounded-lg bg-primary/10 flex items-center justify-center text-primary shrink-0 group-hover:bg-primary/20 transition-colors">
                          <MaterialIcon name="folder_open" className="text-icon-md" />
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
                        className="px-2.5 py-1 rounded-lg bg-surface-container hover:bg-surface-container-high border border-outline-variant text-label font-semibold text-on-surface flex items-center gap-1 shrink-0 transition-colors cursor-pointer"
                      >
                        <MaterialIcon name="account_tree" className="text-sm" />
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
                <label className="text-label font-medium text-on-surface-variant block mb-1">
                  New Folder Name:
                </label>
                <Input
                  type="text"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="Enter new folder name..."
                  className="bg-surface-container-lowest border-outline-variant rounded-xl text-on-surface focus:border-primary"
                />
              </div>
            )}
          </div>

          {/* Error Message */}
          {error && (
            <div className="p-3 bg-error/10 border border-error/20 rounded-xl text-error text-xs flex items-center gap-2">
              <MaterialIcon name="error" className="text-base" />
              <span>{error}</span>
            </div>
          )}

          {/* Inspection Preview */}
          {preview && (
            <div className="bg-surface-container-lowest/80 border border-outline-variant rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <span className="text-on-surface-variant font-medium">Collection:</span>
                  <span className="font-bold text-primary">{preview.collectionName}</span>
                </div>
                <span className={`px-2 py-0.5 rounded-full text-2xs font-semibold uppercase tracking-wider ${
                  preview.format === 'koda'
                    ? 'bg-primary/10 text-primary border border-primary/20'
                    : preview.format === 'openapi'
                      ? 'bg-proto-ws/10 text-proto-ws border border-proto-ws/20'
                      : 'bg-warning/10 text-warning border border-warning/20'
                }`}>
                  {preview.format === 'koda'
                    ? 'Koda API Backup'
                    : preview.format === 'openapi'
                      ? 'OpenAPI / Swagger'
                      : preview.format === 'bruno'
                        ? 'Bruno'
                        : preview.format === 'har'
                          ? 'HAR'
                          : preview.format === 'insomnia'
                            ? 'Insomnia'
                            : preview.format === 'yaml'
                              ? 'YAML'
                              : 'Postman v2.1'}
                </span>
              </div>
              <div className="flex items-center gap-4 text-on-surface">
                <div className="flex items-center gap-1.5">
                  <MaterialIcon name="folder" className="text-icon-sm text-warning" />
                  <span><strong>{preview.folders.length}</strong> Folders</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <MaterialIcon name="http" className="text-icon-sm text-success" />
                  <span><strong>{preview.requests.length}</strong> Requests</span>
                </div>
                {preview.environments.length > 0 && (
                  <div className="flex items-center gap-1.5">
                    <MaterialIcon name="tune" className="text-icon-sm text-primary" />
                    <span><strong>{preview.environments.length}</strong> Environments</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Conflict Resolution Alert */}
          {conflictState && conflictState.conflicts[conflictState.currentIndex] && (() => {
            const currentConflict = conflictState.conflicts[conflictState.currentIndex];
            const remainingCount = conflictState.conflicts.length - conflictState.currentIndex;
            return (
              <div
                data-testid="import-conflict-alert"
                className="p-3.5 bg-warning/10 border border-warning/30 rounded-xl space-y-3 animate-fade-in"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 text-warning font-bold text-xs">
                    <MaterialIcon name="warning" className="text-lg" />
                    <span>Duplicate Request Found</span>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-warning/20 text-warning text-2xs font-bold">
                    {conflictState.currentIndex + 1} / {conflictState.conflicts.length}
                  </span>
                </div>

                <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-2.5 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="px-1.5 py-0.5 rounded bg-primary/15 text-primary font-mono text-2xs font-bold">
                      {currentConflict.importedRequest.method}
                    </span>
                    <span className="font-semibold text-on-surface truncate">
                      {currentConflict.importedRequest.name}
                    </span>
                  </div>
                  <div className="text-label text-on-surface-variant flex items-center gap-1">
                    <MaterialIcon name="folder" className="text-ui" />
                    <span className="truncate">{currentConflict.folderPath}</span>
                  </div>
                </div>

                <p className="text-label text-on-surface-variant">
                  A request with the same name and method already exists in this folder. Choose how to handle it:
                </p>

                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    data-testid="conflict-skip-btn"
                    disabled={isLoading}
                    onClick={() => handleConflictDecision('skip')}
                    className="px-3 py-1.5 rounded-lg border border-outline-variant bg-surface-container-lowest hover:bg-surface-container text-on-surface font-semibold text-xs transition-colors cursor-pointer disabled:opacity-50"
                  >
                    Skip
                  </button>
                  <button
                    type="button"
                    data-testid="conflict-duplicate-btn"
                    disabled={isLoading}
                    onClick={() => handleConflictDecision('duplicate')}
                    className="px-3 py-1.5 rounded-lg border border-primary/40 bg-primary/10 hover:bg-primary/20 text-primary font-semibold text-xs transition-colors cursor-pointer disabled:opacity-50"
                  >
                    Duplicate
                  </button>
                  <button
                    type="button"
                    data-testid="conflict-replace-btn"
                    disabled={isLoading}
                    onClick={() => handleConflictDecision('replace')}
                    className="px-3 py-1.5 rounded-lg bg-warning hover:bg-warning text-white font-semibold text-xs transition-colors cursor-pointer disabled:opacity-50"
                  >
                    Replace
                  </button>
                </div>

                {remainingCount > 1 && (
                  <label className="flex items-center gap-2 pt-1 text-label text-on-surface cursor-pointer select-none">
                    <input
                      type="checkbox"
                      data-testid="conflict-apply-all-checkbox"
                      checked={applyToAll}
                      onChange={(e) => setApplyToAll(e.target.checked)}
                      className="rounded border-outline-variant text-primary focus:ring-primary cursor-pointer"
                    />
                    <span>Apply to all remaining conflicts ({remainingCount})</span>
                  </label>
                )}
              </div>
            );
          })()}
        </DialogBody>

        {/* Footer */}
        <DialogFooter className="p-4 border-outline-variant/60 bg-surface-container">
          <Button
            variant="ghost"
            onClick={() => {
              if (conflictState) {
                setConflictState(null);
                setApplyToAll(false);
              } else {
                onClose();
              }
            }}
            disabled={isLoading}
            className="rounded-xl font-semibold text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high"
          >
            {conflictState ? 'Back' : t('common.cancel', 'Cancel')}
          </Button>
          {!conflictState && (
            <Button
              data-testid="confirm-import-btn"
              disabled={!preview || isLoading}
              onClick={handleExecuteImport}
              className="rounded-xl font-bold bg-primary hover:bg-primary/90 text-on-primary shadow-xs"
            >
              {isLoading ? (
                <>
                  <MaterialIcon name="progress_activity" className="text-sm animate-spin" />
                  <span>Importing...</span>
                </>
              ) : (
                <>
                  <MaterialIcon name="download" className="text-sm" />
                  <span>Import Collection</span>
                </>
              )}
            </Button>
          )}
        </DialogFooter>
        </div>
      </Dialog>

      {/* Hierarchical Folder Picker Modal */}
      <FolderPickerModal
        isOpen={isFolderPickerOpen}
        folders={folders}
        selectedFolderId={selectedFolderId}
        onSelect={(folderId) => setSelectedFolderId(folderId)}
        onClose={() => setIsFolderPickerOpen(false)}
      />
    </>
  );
};
