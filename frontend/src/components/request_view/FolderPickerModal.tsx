import React, { useState, useMemo } from 'react';
import { ApiFolder } from '../../types/request';

export interface ImportTargetOption {
  type: 'root' | 'existing_folder' | 'new_folder';
  folderId?: string;
  newFolderName?: string;
}

export interface FolderPickerModalProps {
  isOpen: boolean;
  folders: ApiFolder[];
  selectedFolderId?: string;
  onSelect: (folderId: string) => void;
  onClose: () => void;
}

export function getFolderBreadcrumbs(folderId: string | undefined, folders: ApiFolder[]): ApiFolder[] {
  if (!folderId) return [];
  const map = new Map<string, ApiFolder>();
  folders.forEach((f) => map.set(f.id, f));

  const chain: ApiFolder[] = [];
  const visited = new Set<string>();
  let currentId: string | undefined = folderId;

  while (currentId && !visited.has(currentId)) {
    visited.add(currentId);
    const folder = map.get(currentId);
    if (!folder) break;
    chain.unshift(folder);
    currentId = folder.parentId || (folder as any).parent_id;
  }
  return chain;
}

export function getFolderPathString(folderId: string | undefined, folders: ApiFolder[]): string {
  const chain = getFolderBreadcrumbs(folderId, folders);
  if (chain.length === 0) return '';
  return chain.map((f) => f.name).join(' > ');
}

interface TreeNode {
  folder: ApiFolder;
  children: TreeNode[];
  level: number;
}

export const FolderPickerModal: React.FC<FolderPickerModalProps> = ({
  isOpen,
  folders,
  selectedFolderId,
  onSelect,
  onClose,
}) => {
  const [currentSelectedId, setCurrentSelectedId] = useState<string>(selectedFolderId || '');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>(() => {
    // Default: expand all parent folders of the currently selected folder
    const initial: Record<string, boolean> = {};
    if (selectedFolderId) {
      const ancestors = getFolderBreadcrumbs(selectedFolderId, folders);
      ancestors.forEach((a) => {
        initial[a.id] = true;
      });
    }
    return initial;
  });

  // Build hierarchical folder tree
  const folderTree = useMemo(() => {
    const parentMap = new Map<string, ApiFolder[]>();
    const folderMap = new Map<string, ApiFolder>();

    folders.forEach((f) => {
      folderMap.set(f.id, f);
      const pid = f.parentId || (f as any).parent_id || '__root__';
      const existing = parentMap.get(pid) || [];
      existing.push(f);
      parentMap.set(pid, existing);
    });

    const buildNodes = (parentId: string, level: number): TreeNode[] => {
      const children = parentMap.get(parentId) || [];
      return children.map((f) => ({
        folder: f,
        children: buildNodes(f.id, level + 1),
        level,
      }));
    };

    return buildNodes('__root__', 0);
  }, [folders]);

  // Filter folders when search query is active
  const filteredFolders = useMemo(() => {
    if (!searchQuery.trim()) return null;
    const q = searchQuery.toLowerCase();
    return folders
      .filter((f) => f.name.toLowerCase().includes(q))
      .map((f) => ({
        folder: f,
        path: getFolderPathString(f.id, folders),
      }));
  }, [folders, searchQuery]);

  if (!isOpen) return null;

  const toggleExpand = (folderId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedFolders((prev) => ({
      ...prev,
      [folderId]: !prev[folderId],
    }));
  };

  const handleConfirm = () => {
    if (currentSelectedId) {
      onSelect(currentSelectedId);
    }
    onClose();
  };

  const renderTreeNodes = (nodes: TreeNode[]) => {
    return nodes.map((node) => {
      const { folder, children, level } = node;
      const isExpanded = expandedFolders[folder.id] ?? true;
      const isSelected = currentSelectedId === folder.id;
      const hasChildren = children.length > 0;

      return (
        <div key={folder.id} className="select-none">
          <div
            onClick={() => setCurrentSelectedId(folder.id)}
            onDoubleClick={() => {
              setCurrentSelectedId(folder.id);
              onSelect(folder.id);
              onClose();
            }}
            style={{ paddingLeft: `${level * 18 + 10}px` }}
            className={`flex items-center gap-2 py-2 pr-3 rounded-xl cursor-pointer transition-all ${
              isSelected
                ? 'bg-primary/15 text-primary font-semibold border border-primary/30 shadow-xs'
                : 'hover:bg-surface-container text-on-surface border border-transparent'
            }`}
          >
            {hasChildren ? (
              <button
                type="button"
                onClick={(e) => toggleExpand(folder.id, e)}
                className="w-5 h-5 flex items-center justify-center rounded hover:bg-surface-container-high text-on-surface-variant transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]">
                  {isExpanded ? 'expand_more' : 'chevron_right'}
                </span>
              </button>
            ) : (
              <span className="w-5 h-5" />
            )}

            <span className="material-symbols-outlined text-[18px] text-primary shrink-0">
              {isExpanded && hasChildren ? 'folder_open' : 'folder'}
            </span>

            <span className="text-xs truncate flex-1">{folder.name}</span>

            {isSelected && (
              <span className="material-symbols-outlined text-[16px] text-primary shrink-0">
                check_circle
              </span>
            )}
          </div>

          {hasChildren && isExpanded && (
            <div className="mt-0.5 space-y-0.5">{renderTreeNodes(children)}</div>
          )}
        </div>
      );
    });
  };

  const selectedPath = currentSelectedId ? getFolderPathString(currentSelectedId, folders) : '';

  return (
    <div
      data-testid="folder-picker-modal"
      className="fixed inset-0 z-60 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-surface-container-high border border-outline-variant rounded-2xl w-full max-w-md shadow-2xl flex flex-col max-h-[85vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-outline-variant/60">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-primary/10 flex items-center justify-center text-primary">
              <span className="material-symbols-outlined text-[18px]">folder_copy</span>
            </div>
            <div>
              <h2 className="text-sm font-bold text-on-surface">Select Target Folder</h2>
              <p className="text-[11px] text-on-surface-variant">Choose destination folder for imported items</p>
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

        {/* Search */}
        <div className="p-3 border-b border-outline-variant/60 bg-surface-container-lowest/50">
          <div className="relative flex items-center">
            <span className="material-symbols-outlined absolute left-3 text-on-surface-variant text-[16px]">
              search
            </span>
            <input
              type="text"
              placeholder="Search folders..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-surface-container-lowest border border-outline-variant rounded-xl pl-9 pr-3 py-1.5 text-xs text-on-surface placeholder:text-on-surface-variant/60 focus:border-primary focus:outline-none transition-colors"
            />
          </div>
        </div>

        {/* Folder Hierarchy List */}
        <div className="p-3 overflow-y-auto flex-1 max-h-[360px] space-y-1">
          {folders.length === 0 ? (
            <div className="text-center py-8 text-on-surface-variant text-xs">
              No folders exist in this project yet.
            </div>
          ) : filteredFolders !== null ? (
            // Search Flat Results with Breadcrumb View
            filteredFolders.length === 0 ? (
              <div className="text-center py-8 text-on-surface-variant text-xs">
                No folders matching &ldquo;{searchQuery}&rdquo;
              </div>
            ) : (
              filteredFolders.map(({ folder, path }) => {
                const isSelected = currentSelectedId === folder.id;
                return (
                  <div
                    key={folder.id}
                    onClick={() => setCurrentSelectedId(folder.id)}
                    onDoubleClick={() => {
                      setCurrentSelectedId(folder.id);
                      onSelect(folder.id);
                      onClose();
                    }}
                    className={`p-2.5 rounded-xl cursor-pointer transition-all flex items-start gap-2.5 ${
                      isSelected
                        ? 'bg-primary/15 text-primary font-semibold border border-primary/30 shadow-xs'
                        : 'hover:bg-surface-container text-on-surface border border-transparent'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[18px] text-primary shrink-0 mt-0.5">
                      folder
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold truncate">{folder.name}</div>
                      <div className="text-[10px] text-on-surface-variant truncate font-mono mt-0.5">
                        {path}
                      </div>
                    </div>
                    {isSelected && (
                      <span className="material-symbols-outlined text-[16px] text-primary shrink-0 mt-0.5">
                        check_circle
                      </span>
                    )}
                  </div>
                );
              })
            )
          ) : (
            // Hierarchical Tree View
            <div className="space-y-0.5">{renderTreeNodes(folderTree)}</div>
          )}
        </div>

        {/* Selected Breadcrumb Preview Bar */}
        <div className="px-4 py-2.5 bg-surface-container-lowest border-t border-outline-variant/60 flex items-center gap-2 text-xs">
          <span className="text-[11px] font-semibold text-on-surface-variant uppercase tracking-wider shrink-0">
            Selected:
          </span>
          <div className="min-w-0 flex-1 font-mono text-[11px] text-primary truncate font-medium">
            {selectedPath ? (
              <span>{selectedPath}</span>
            ) : (
              <span className="text-on-surface-variant italic font-sans">No folder selected</span>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-outline-variant/60 flex items-center justify-end gap-2 bg-surface-container">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={!currentSelectedId}
            className="px-4 py-1.5 rounded-xl bg-primary text-on-primary text-xs font-semibold hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-sm cursor-pointer flex items-center gap-1.5"
          >
            <span className="material-symbols-outlined text-[16px]">check</span>
            <span>Select This Folder</span>
          </button>
        </div>
      </div>
    </div>
  );
};
