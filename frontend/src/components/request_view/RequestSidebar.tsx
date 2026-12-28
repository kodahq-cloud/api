import React, { useState, useEffect, useRef, useMemo } from 'react';
import { ApiFolder, ApiRequestItem, Environment, HttpMethod, RequestProtocol } from '../../types/request';
import { METHOD_COLORS, getMethodColor } from '../../constants/headers';
import { LocalProject } from '../../types/workspace';
import { useI18n } from '../../utils/i18n';
import { useWorkspaceAccess } from '../../contexts/WorkspaceAccess';
import { GraphqlIcon } from '../icons/GraphqlIcon';
import { useChatStore } from '../../stores/chatStore';
import { useRequestStore } from '../../stores/requestStore';
import { isMockable } from '../../utils/mockResponses';
import { useUserStore } from '../../stores/userStore';

interface RequestSidebarProps {
  currentProject?: LocalProject;
  activeProjectId?: string;
  projects?: LocalProject[];
  folders: ApiFolder[];
  requests: ApiRequestItem[];
  draftRequests?: Record<string, ApiRequestItem>;
  environments: Environment[];
  activeEnvironmentId: string;
  activeRequestId: string;
  layout: 'horizontal' | 'vertical';
  isRequestDirty: (id: string) => boolean;
  selectedItemIds: string[];
  onToggleLayout: () => void;
  onBack: () => void;
  onSelectProject: (id: string) => void;
  onSelectRequest: (id: string, e?: React.MouseEvent, rangeIds?: string[]) => void;
  onSelectFolder: (id: string, e?: React.MouseEvent, rangeIds?: string[]) => void;
  onSelectEnvironment: (id: string) => void;
  onOpenEnvModal: () => void;
  onOpenCookieJarModal: () => void;
  onOpenEditProjectModal: () => void;
  onNewFolder: (parentFolderId?: string) => void;
  onNewRequest: (protocol?: RequestProtocol, folderId?: string) => void;
  onRenameFolder: (folder: ApiFolder) => void;
  onDeleteFolder: (folder: ApiFolder) => void;
  onDuplicateFolder: (folder: ApiFolder) => void;
  onRenameRequest: (req: ApiRequestItem) => void;
  onDuplicateRequest: (req: ApiRequestItem) => void;
  onSetupMock?: (req: ApiRequestItem) => void;
  onOpenRunner?: (folderId?: string) => void;
  onDeleteRequest: (req: ApiRequestItem) => void;
  onBatchDelete: () => void;
  onBatchDuplicate: () => void;
  onBatchMove: (targetFolderId?: string) => void;
  onMoveItem: (sourceIds: string | string[], targetFolderId?: string, targetIndex?: number) => void;
  onAddToChat?: (type: 'request' | 'folder', item: ApiRequestItem | ApiFolder) => void;
  onClearSelection?: () => void;
  inlineRenameTarget?: { id: string; name: string; type: 'folder' | 'request' } | null;
  onClearInlineRenameTarget?: () => void;
}

export const RequestSidebar: React.FC<RequestSidebarProps> = ({
  currentProject,
  activeProjectId,
  projects = [],
  folders,
  requests,
  draftRequests,
  environments,
  activeEnvironmentId,
  activeRequestId,
  layout,
  isRequestDirty,
  selectedItemIds,
  onToggleLayout,
  onBack,
  onSelectProject,
  onSelectRequest,
  onSelectFolder,
  onSelectEnvironment,
  onOpenEnvModal,
  onOpenCookieJarModal,
  onOpenEditProjectModal,
  onAddToChat,
  onClearSelection,
  inlineRenameTarget,
  onClearInlineRenameTarget,
  onNewFolder,
  onNewRequest,
  onRenameFolder,
  onDeleteFolder,
  onDuplicateFolder,
  onRenameRequest,
  onDuplicateRequest,
  onSetupMock,
  onOpenRunner,
  onDeleteRequest,
  onBatchDelete,
  onBatchDuplicate,
  onBatchMove,
  onMoveItem,
}) => {
const getExpandedFoldersStorageKey = (projId?: string) => {
  const userId = useUserStore.getState().user?.id;
  const userPrefix = userId ? `${userId}_` : '';
  return `koda_api_expanded_folders_${userPrefix}${projId || 'default'}`;
};

  const { t } = useI18n();
  const { readOnly: workspaceReadOnly } = useWorkspaceAccess();
  const { openChatWithMention } = useChatStore();
  const isGuest = useUserStore((state) => Boolean(state.user?.is_guest));
  const [searchQuery, setSearchQuery] = useState('');

  const effectiveProjectId = activeProjectId || currentProject?.id || '';
  const loadedProjectIdRef = useRef<string | null>(effectiveProjectId || null);

  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>(() => {
    if (!effectiveProjectId) return {};
    const stored = localStorage.getItem(getExpandedFoldersStorageKey(effectiveProjectId));
    if (stored) {
      try {
        const parsed = JSON.parse(stored);
        if (parsed && typeof parsed === 'object') return parsed;
      } catch {}
    }
    return {};
  });

  // Sync / load saved folder state when effectiveProjectId changes
  useEffect(() => {
    if (!effectiveProjectId) return;
    if (loadedProjectIdRef.current === effectiveProjectId) return;
    const stored = localStorage.getItem(getExpandedFoldersStorageKey(effectiveProjectId));
    let initial: Record<string, boolean> = {};
    if (stored) {
      try {
        const parsed = JSON.parse(stored);
        if (parsed && typeof parsed === 'object') {
          initial = parsed;
        }
      } catch {}
    }
    setExpandedFolders(initial);
    loadedProjectIdRef.current = effectiveProjectId;
  }, [effectiveProjectId]);

  // Save expanded folders whenever they change, scoped to the current project
  useEffect(() => {
    if (!effectiveProjectId || loadedProjectIdRef.current !== effectiveProjectId) return;
    try {
      localStorage.setItem(getExpandedFoldersStorageKey(effectiveProjectId), JSON.stringify(expandedFolders));
    } catch {}
  }, [expandedFolders, effectiveProjectId]);

  const [showProjectDropdown, setShowProjectDropdown] = useState(false);
  const [showAddDropdown, setShowAddDropdown] = useState(false);
  const [showEnvDropdown, setShowEnvDropdown] = useState(false);
  const envDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showEnvDropdown) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (envDropdownRef.current && !envDropdownRef.current.contains(e.target as Node)) {
        setShowEnvDropdown(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowEnvDropdown(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showEnvDropdown]);

  // Context Menu State
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    targetId?: string;
    targetType?: 'folder' | 'request';
    targetItem?: any;
  } | null>(null);
  const [showSubmenu, setShowSubmenu] = useState(false);
  const [showMoveSubmenu, setShowMoveSubmenu] = useState(false);
  const [showBatchMoveMenu, setShowBatchMoveMenu] = useState(false);

  // Inline Rename State
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState<string>('');
  const [editingType, setEditingType] = useState<'folder' | 'request' | null>(null);

  useEffect(() => {
    if (inlineRenameTarget) {
      setEditingItemId(inlineRenameTarget.id);
      setEditingName(inlineRenameTarget.name);
      setEditingType(inlineRenameTarget.type);
    }
  }, [inlineRenameTarget]);

  const startInlineRename = (id: string, initialName: string, type: 'folder' | 'request') => {
    setEditingItemId(id);
    setEditingName(initialName);
    setEditingType(type);
  };

  const cancelInlineRename = () => {
    setEditingItemId(null);
    setEditingName('');
    setEditingType(null);
    if (onClearInlineRenameTarget) {
      onClearInlineRenameTarget();
    }
  };

  const commitInlineRename = () => {
    if (!editingItemId || !editingName.trim() || !editingType) {
      cancelInlineRename();
      return;
    }
    const trimmed = editingName.trim();
    if (editingType === 'folder') {
      const folder = folders.find((f) => f.id === editingItemId);
      if (folder && folder.name !== trimmed) {
        onRenameFolder({ ...folder, name: trimmed });
      }
    } else {
      const req = requests.find((r) => r.id === editingItemId);
      if (req && req.name !== trimmed) {
        onRenameRequest({ ...req, name: trimmed });
      }
    }
    cancelInlineRename();
  };

  // Shift selection anchor
  const [lastSelectedId, setLastSelectedId] = useState<string | null>(null);

  // Drag and Drop
  const [draggedIds, setDraggedIds] = useState<string[]>([]);
  const [dragOverFolderId, setDragOverFolderId] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);

  // Dropdown for adding items inside a specific folder
  const [activeFolderAddMenu, setActiveFolderAddMenu] = useState<string | null>(null);

  // Close context menus & dropdowns on outside click
  useEffect(() => {
    const handleOutsideClick = () => {
      setContextMenu(null);
      setShowSubmenu(false);
      setShowMoveSubmenu(false);
      setShowBatchMoveMenu(false);
      setShowProjectDropdown(false);
      setShowAddDropdown(false);
      setActiveFolderAddMenu(null);
    };
    window.addEventListener('click', handleOutsideClick);
    return () => window.removeEventListener('click', handleOutsideClick);
  }, []);

  const toggleFolder = (folderId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedFolders((prev) => ({ ...prev, [folderId]: !prev[folderId] }));
  };

  // Flash / pulse highlight for mentioned entity
  const [highlightedEntityId, setHighlightedEntityId] = useState<string | null>(null);
  const requestedEntityTarget = useRequestStore((state) => state.requestedEntityTarget);
  const clearEntityFocus = useRequestStore((state) => state.clearEntityFocus);

  // Handle focus requested from Chat mention clicks
  useEffect(() => {
    if (!requestedEntityTarget) return;
    const { id, type } = requestedEntityTarget;

    // Helper to find all ancestor folder IDs
    const expandParents = (targetFolderId: string | undefined) => {
      const toExpand: Record<string, boolean> = {};
      let curId = targetFolderId;
      while (curId) {
        toExpand[curId] = true; // true = expanded
        const parent = folders.find((f) => f.id === curId);
        curId = parent?.parentId || (parent as any)?.parent_id;
      }
      return toExpand;
    };

    if (type === 'request') {
      const targetReq = requests.find((r) => r.id === id);
      if (targetReq) {
        const folderId = targetReq.folderId || (targetReq as any).folder_id;
        if (folderId) {
          const parentsToExpand = expandParents(folderId);
          setExpandedFolders((prev) => ({ ...prev, ...parentsToExpand }));
        }
        // Select & open request
        onSelectRequest(targetReq.id);
      }
    } else if (type === 'folder') {
      const targetFolder = folders.find((f) => f.id === id);
      if (targetFolder) {
        const parentId = targetFolder.parentId || (targetFolder as any).parent_id;
        const parentsToExpand = expandParents(parentId);
        // Also expand the folder itself so its contents are visible
        parentsToExpand[targetFolder.id] = true;
        setExpandedFolders((prev) => ({ ...prev, ...parentsToExpand }));
        onSelectFolder(targetFolder.id);
      }
    }

    // Set highlight animation
    setHighlightedEntityId(id);

    // Scroll target into view after rendering
    setTimeout(() => {
      const el = document.getElementById(`sidebar-item-${id}`);
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }, 60);

    // Remove pulse highlight and clear sidebar selection after 2.5s
    // NOTE: clearEntityFocus() is called INSIDE the timer (not before it),
    // because calling it early would set requestedEntityTarget = null which
    // would re-trigger this effect's cleanup and cancel the timer itself.
    const timer = setTimeout(() => {
      setHighlightedEntityId(null);
      clearEntityFocus();
      if (onClearSelection) {
        onClearSelection();
      }
    }, 2500);

    return () => clearTimeout(timer);
  }, [requestedEntityTarget?.timestamp]);

  const handleContextMenu = (e: React.MouseEvent, targetId?: string, targetType?: 'folder' | 'request', item?: any) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      targetId,
      targetType,
      targetItem: item,
    });
    setShowSubmenu(false);
  };

  const q = searchQuery.trim().toLowerCase();
  const isSearching = q.length > 0;

  const {
    sortedFolders,
    sortedRequests,
    folderMap,
    childFoldersMap,
    folderRequestsMap,
    visibleFolderIds,
    visibleRequestIds,
    dirtyFolderIds,
    rootFolders,
    rootRequests,
  } = useMemo(() => {
    const sFolders = [...folders].sort((a, b) => (a.sort || 0) - (b.sort || 0));
    const sRequests = [...requests].sort((a, b) => (a.sort || 0) - (b.sort || 0));

    const fMap = new Map<string, ApiFolder>();
    const cMap = new Map<string | undefined, ApiFolder[]>();
    const rMap = new Map<string | undefined, ApiRequestItem[]>();

    sFolders.forEach((f) => {
      fMap.set(f.id, f);
      const pid = f.parentId || (f as any).parent_id || undefined;
      if (!cMap.has(pid)) cMap.set(pid, []);
      cMap.get(pid)!.push(f);
    });

    sRequests.forEach((r) => {
      const fid = r.folder_id || (r as any).folderId || undefined;
      if (!rMap.has(fid)) rMap.set(fid, []);
      rMap.get(fid)!.push(r);
    });

    // 1. Compute dirty folder IDs bottom-up in O(R)
    const dFolderIds = new Set<string>();
    if (isRequestDirty) {
      // Check all requests in requests array
      sRequests.forEach((r) => {
        if (isRequestDirty(r.id)) {
          let currFid: string | undefined = r.folder_id || (r as any).folderId || undefined;
          while (currFid) {
            dFolderIds.add(currFid);
            const parent = fMap.get(currFid);
            currFid = parent ? (parent.parentId || (parent as any).parent_id || undefined) : undefined;
          }
        }
      });
      // Also check any drafts
      if (draftRequests) {
        Object.values(draftRequests).forEach((draft) => {
          if (isRequestDirty(draft.id)) {
            let currFid: string | undefined = draft.folder_id || (draft as any).folderId || undefined;
            while (currFid) {
              dFolderIds.add(currFid);
              const parent = fMap.get(currFid);
              currFid = parent ? (parent.parentId || (parent as any).parent_id || undefined) : undefined;
            }
          }
        });
      }
    }

    // 2. Compute search visibility in O(F + R)
    const vFolderIds = new Set<string>();
    const vReqIds = new Set<string>();

    if (!isSearching) {
      sFolders.forEach((f) => vFolderIds.add(f.id));
      sRequests.forEach((r) => vReqIds.add(r.id));
    } else {
      // Check directly matching requests & mark ancestor folders
      sRequests.forEach((r) => {
        const matches = Boolean(
          (r.name && r.name.toLowerCase().includes(q)) ||
          (r.url && r.url.toLowerCase().includes(q)) ||
          (r.method && r.method.toLowerCase().includes(q))
        );
        if (matches) {
          vReqIds.add(r.id);
          let currFid: string | undefined = r.folder_id || (r as any).folderId || undefined;
          while (currFid) {
            vFolderIds.add(currFid);
            const parent = fMap.get(currFid);
            currFid = parent ? (parent.parentId || (parent as any).parent_id || undefined) : undefined;
          }
        }
      });

      // Check directly matching folders: mark self, ancestors, and all descendant folders & requests
      const markDescendants = (folderId: string) => {
        vFolderIds.add(folderId);
        const children = cMap.get(folderId) || [];
        children.forEach((c) => markDescendants(c.id));
        const reqs = rMap.get(folderId) || [];
        reqs.forEach((r) => vReqIds.add(r.id));
      };

      sFolders.forEach((f) => {
        if (f.name && f.name.toLowerCase().includes(q)) {
          markDescendants(f.id);
          let currFid: string | undefined = f.parentId || (f as any).parent_id || undefined;
          while (currFid) {
            vFolderIds.add(currFid);
            const parent = fMap.get(currFid);
            currFid = parent ? (parent.parentId || (parent as any).parent_id || undefined) : undefined;
          }
        }
      });
    }

    const rFolders = (cMap.get(undefined) || []).filter((f) => vFolderIds.has(f.id));
    const rRequests = (rMap.get(undefined) || []).filter((r) => vReqIds.has(r.id));

    return {
      sortedFolders: sFolders,
      sortedRequests: sRequests,
      folderMap: fMap,
      childFoldersMap: cMap,
      folderRequestsMap: rMap,
      visibleFolderIds: vFolderIds,
      visibleRequestIds: vReqIds,
      dirtyFolderIds: dFolderIds,
      rootFolders: rFolders,
      rootRequests: rRequests,
    };
  }, [folders, requests, draftRequests, searchQuery, isRequestDirty]);

  const filteredRequests = sortedRequests.filter((r) => visibleRequestIds.has(r.id));

  const visibleOrderIds = useMemo(() => {
    const ids: string[] = [];
    const traverseFolder = (folder: ApiFolder) => {
      if (!visibleFolderIds.has(folder.id)) return;
      ids.push(folder.id);
      const isExpanded = isSearching || Boolean(expandedFolders[folder.id]);
      if (isExpanded) {
        const childFolders = (childFoldersMap.get(folder.id) || []).filter((f) => visibleFolderIds.has(f.id));
        childFolders.forEach(traverseFolder);
        const folderRequests = (folderRequestsMap.get(folder.id) || []).filter((r) => visibleRequestIds.has(r.id));
        folderRequests.forEach((r) => ids.push(r.id));
      }
    };
    rootFolders.forEach(traverseFolder);
    rootRequests.filter((r) => visibleRequestIds.has(r.id)).forEach((r) => ids.push(r.id));
    return ids;
  }, [visibleFolderIds, expandedFolders, childFoldersMap, folderRequestsMap, visibleRequestIds, rootFolders, rootRequests, isSearching]);

  const handleItemClick = (
    id: string,
    type: 'folder' | 'request',
    e: React.MouseEvent
  ) => {
    if (e.shiftKey && lastSelectedId && visibleOrderIds.includes(lastSelectedId) && visibleOrderIds.includes(id)) {
      const idxA = visibleOrderIds.indexOf(lastSelectedId);
      const idxB = visibleOrderIds.indexOf(id);
      const start = Math.min(idxA, idxB);
      const end = Math.max(idxA, idxB);
      const rangeIds = visibleOrderIds.slice(start, end + 1);
      if (type === 'request') {
        onSelectRequest(id, e, rangeIds);
      } else {
        onSelectFolder(id, e, rangeIds);
      }
    } else {
      setLastSelectedId(id);
      if (type === 'request') {
        onSelectRequest(id, e);
      } else {
        onSelectFolder(id, e);
      }
    }
  };

  const handleDragStart = (id: string, e: React.DragEvent) => {
    if (workspaceReadOnly) {
      e.preventDefault();
      return;
    }
    const ids = selectedItemIds.includes(id) && selectedItemIds.length > 1
      ? selectedItemIds
      : [id];
    setDraggedIds(ids);
    try {
      e.dataTransfer.setData('text/plain', JSON.stringify(ids));
      e.dataTransfer.effectAllowed = 'move';
    } catch {
      // ignore
    }
  };

  const isSelected = (id: string) => selectedItemIds.includes(id);

  return (
    <div
      ref={containerRef}
      data-testid="request-sidebar"
      className="w-full h-full flex flex-col bg-surface-container-low border-r border-outline-variant/60 shrink-0 select-none relative"
      onContextMenu={(e) => handleContextMenu(e)}
    >
      {/* Project Switcher Header */}
      <div className="p-3 border-b border-outline-variant/60 flex items-center justify-between gap-2 bg-surface-container relative">
        <div className="relative flex-1 min-w-0">
          <button
            type="button"
            title="Switch project"
            onClick={(e) => {
              e.stopPropagation();
              setShowProjectDropdown(!showProjectDropdown);
            }}
            className="w-full flex items-center justify-between gap-1.5 px-2 py-1 rounded-lg hover:bg-surface-container-high transition-colors text-left cursor-pointer group"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="material-symbols-outlined text-primary text-[17px] shrink-0">inventory_2</span>
              <span className="font-headline-sm text-xs font-bold text-on-surface truncate">
                {currentProject?.name || 'Project API'}
              </span>
            </div>
            <span className="material-symbols-outlined text-[15px] text-on-surface-variant group-hover:text-on-surface">
              {showProjectDropdown ? 'expand_less' : 'expand_more'}
            </span>
          </button>

          {/* Project Switcher Dropdown */}
          {showProjectDropdown && (
            <div
              className="absolute left-0 top-full mt-1 w-56 bg-surface border border-outline-variant rounded-xl shadow-2xl py-1 z-40 animate-scale-up"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-3 py-1.5 text-[10px] uppercase font-bold tracking-wider text-on-surface-variant border-b border-outline-variant/50">
                Workspace Projects
              </div>
              <div className="max-h-48 overflow-y-auto py-1">
                {projects.map((proj) => (
                  <button
                    key={proj.id}
                    type="button"
                    onClick={() => {
                      onSelectProject(proj.id);
                      setShowProjectDropdown(false);
                    }}
                    className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between hover:bg-surface-container-high cursor-pointer transition-colors ${
                      proj.id === currentProject?.id ? 'bg-primary/10 text-primary font-semibold' : 'text-on-surface'
                    }`}
                  >
                    <span className="truncate">{proj.name}</span>
                    {proj.id === currentProject?.id && (
                      <span className="material-symbols-outlined text-[14px]">check</span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            data-testid="edit-project-btn"
            onClick={onOpenEditProjectModal}
            className="p-1 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
            title="Edit Project Name & Description"
          >
            <span className="material-symbols-outlined text-[16px]">edit</span>
          </button>
        </div>
      </div>

      {/* Environment Selector Bar */}
      <div className="px-3 py-2 border-b border-outline-variant/60 flex items-center justify-between gap-2 bg-surface-container-lowest">
        <div ref={envDropdownRef} className="relative flex-1 min-w-0">
          {(() => {
            const activeEnv = environments.find((env) => env.id === activeEnvironmentId);
            const activeColor = activeEnv?.color || '#3b82f6';
            return (
              <button
                type="button"
                onClick={() => setShowEnvDropdown((prev) => !prev)}
                aria-haspopup="listbox"
                aria-expanded={showEnvDropdown}
                style={
                  activeEnv
                    ? {
                        backgroundColor: `${activeColor}1f`,
                        borderColor: `${activeColor}66`,
                        color: activeColor,
                      }
                    : undefined
                }
                className={`w-full flex items-center justify-between gap-1.5 border rounded-lg pl-2.5 pr-1.5 py-1 text-xs font-semibold focus:outline-none transition-colors cursor-pointer ${
                  activeEnv
                    ? 'hover:brightness-110'
                    : 'bg-surface-container hover:bg-surface-container-high border-outline-variant focus:border-primary text-on-surface font-normal'
                }`}
              >
                <span className="truncate">
                  {activeEnv?.name || t('request.noEnvironment', 'No Environment')}
                </span>
                <span
                  className={`material-symbols-outlined text-[16px] shrink-0 transition-transform ${
                    activeEnv ? '' : 'text-on-surface-variant'
                  } ${showEnvDropdown ? 'rotate-180' : ''}`}
                >
                  expand_more
                </span>
              </button>
            );
          })()}

          {showEnvDropdown && (
            <div
              role="listbox"
              className="absolute left-0 right-0 top-full mt-1.5 bg-surface-container-high border border-outline-variant rounded-xl shadow-2xl z-50 py-1 max-h-60 overflow-y-auto animate-fade-in"
            >
              <button
                type="button"
                role="option"
                aria-selected={!activeEnvironmentId}
                onClick={() => {
                  onSelectEnvironment('');
                  setShowEnvDropdown(false);
                }}
                className={`w-full flex items-center justify-between gap-2 px-3 py-1.5 text-xs text-left transition-colors cursor-pointer ${
                  !activeEnvironmentId
                    ? 'bg-primary/15 text-primary font-semibold'
                    : 'text-on-surface hover:bg-surface-container-highest'
                }`}
              >
                <span className="truncate">{t('request.noEnvironment', 'No Environment')}</span>
                {!activeEnvironmentId && (
                  <span className="material-symbols-outlined text-[14px] text-primary shrink-0">check</span>
                )}
              </button>

              {environments.map((env) => {
                const isSelected = env.id === activeEnvironmentId;
                const itemColor = env.color || '#3b82f6';
                return (
                  <button
                    key={env.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      onSelectEnvironment(env.id);
                      setShowEnvDropdown(false);
                    }}
                    style={
                      isSelected
                        ? { backgroundColor: `${itemColor}26`, color: itemColor }
                        : { color: itemColor }
                    }
                    className={`w-full flex items-center justify-between gap-2 px-3 py-1.5 text-xs text-left transition-colors cursor-pointer ${
                      isSelected ? 'font-semibold' : 'hover:bg-surface-container-highest'
                    }`}
                  >
                    <span className="truncate">{env.name}</span>
                    {isSelected && (
                      <span className="material-symbols-outlined text-[14px] shrink-0">check</span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenEnvModal}
          className="p-1 rounded-lg text-on-surface-variant hover:text-primary hover:bg-surface-container transition-colors cursor-pointer shrink-0"
          title={t('request.manageEnvironments', 'Manage Environments')}
        >
          <span className="material-symbols-outlined text-[16px]">tune</span>
        </button>
      </div>

      {/* Search Bar & Action Buttons */}
      <div className="p-2 border-b border-outline-variant/60 flex items-center gap-1.5 relative">
        <div className="relative flex-1">
          <span className="material-symbols-outlined absolute left-2 top-1/2 -translate-y-1/2 text-on-surface-variant text-[14px]">
            search
          </span>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('request.searchCollection', 'Search folder, request, URL...')}
            className="w-full pl-6 pr-6 py-1 bg-surface-container border border-outline-variant rounded-lg text-xs text-on-surface placeholder:text-on-surface-variant/50 focus:outline-none focus:border-primary"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 text-on-surface-variant hover:text-on-surface rounded-full cursor-pointer flex items-center justify-center"
              title="Clear search"
            >
              <span className="material-symbols-outlined text-[13px]">close</span>
            </button>
          )}
        </div>

        {/* Expand / Collapse All Folders */}
        {(() => {
          const allFolderIds = sortedFolders.map((f) => f.id);
          const allExpanded = allFolderIds.length > 0 && allFolderIds.every((id) => expandedFolders[id]);
          return (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (allExpanded) {
                  // Collapse all
                  setExpandedFolders({});
                } else {
                  // Expand all
                  const next: Record<string, boolean> = {};
                  allFolderIds.forEach((id) => { next[id] = true; });
                  setExpandedFolders(next);
                }
              }}
              className="p-1 text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high rounded-lg transition-colors cursor-pointer shrink-0 flex items-center"
              title={allExpanded ? 'Collapse all folders' : 'Expand all folders'}
            >
              <span className="material-symbols-outlined text-[18px]">
                {allExpanded ? 'unfold_less' : 'unfold_more'}
              </span>
            </button>
          );
        })()}

        {/* Add Dropdown (+ Folder, + REST, + GraphQL, + gRPC, + WebSocket) */}
        <div className="relative">
          <button
            type="button"
            data-testid="add-request-dropdown-btn"
            onClick={(e) => {
              e.stopPropagation();
              setShowAddDropdown(!showAddDropdown);
            }}
            className="p-1 text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high rounded-lg transition-colors cursor-pointer shrink-0 flex items-center"
            title="Create New Item"
          >
            <span className="material-symbols-outlined text-[18px]">add</span>
          </button>

          {showAddDropdown && (
            <div
              className="absolute right-0 top-full mt-1 w-44 bg-surface border border-outline-variant rounded-xl shadow-2xl py-1 z-40 animate-scale-up"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-3 py-1.5 text-[10px] uppercase font-bold tracking-wider text-on-surface-variant border-b border-outline-variant/50">
                Create New
              </div>
              <button
                type="button"
                onClick={() => {
                  onNewFolder();
                  setShowAddDropdown(false);
                }}
                className="w-full px-3 py-1.5 text-left text-xs text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[16px] text-amber-400">create_new_folder</span>
                <span>Folder</span>
              </button>
              <div className="border-t border-outline-variant/50 my-0.5" />
              <button
                type="button"
                onClick={() => {
                  onNewRequest('rest');
                  setShowAddDropdown(false);
                }}
                className="w-full px-3 py-1.5 text-left text-xs text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[16px] text-primary">http</span>
                <span>HTTP / REST</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onNewRequest('graphql');
                  setShowAddDropdown(false);
                }}
                className="w-full px-3 py-1.5 text-left text-xs text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
              >
                <GraphqlIcon size={16} className="text-pink-400" />
                <span>GraphQL</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onNewRequest('grpc');
                  setShowAddDropdown(false);
                }}
                className="w-full px-3 py-1.5 text-left text-xs text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[16px] text-[var(--koda-accent)]">hub</span>
                <span>gRPC</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onNewRequest('websocket');
                  setShowAddDropdown(false);
                }}
                className="w-full px-3 py-1.5 text-left text-xs text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[16px] text-emerald-400">sync_alt</span>
                <span>WebSocket</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onNewRequest('sse');
                  setShowAddDropdown(false);
                }}
                className="w-full px-3 py-1.5 text-left text-xs text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[16px] text-teal-400">podcasts</span>
                <span>SSE (Event Stream)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onNewRequest('socketio');
                  setShowAddDropdown(false);
                }}
                className="w-full px-3 py-1.5 text-left text-xs text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[16px] text-cyan-400">hub</span>
                <span>Socket.IO</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onNewRequest('mqtt');
                  setShowAddDropdown(false);
                }}
                className="w-full px-3 py-1.5 text-left text-xs text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[16px] text-teal-300">sensors</span>
                <span>MQTT</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Multi-Select Batch Bar */}
      {/* Multi-Select Batch Bar */}
      {selectedItemIds.length > 1 && (
        <div className="px-3 py-1.5 bg-primary/10 border-b border-primary/30 flex items-center justify-between text-xs text-primary animate-fade-in">
          <span className="font-semibold">{selectedItemIds.length} selected</span>
          <div className="flex items-center gap-2">
            {/* Move to folder dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); setShowBatchMoveMenu((p) => !p); }}
                className="text-[11px] font-bold text-primary hover:underline cursor-pointer flex items-center gap-1"
                title="Move selected to folder"
              >
                <span className="material-symbols-outlined text-[14px]">drive_file_move</span>
                <span>Move</span>
              </button>
              {showBatchMoveMenu && (
                <div
                  className="absolute right-0 top-full mt-1 w-48 bg-surface border border-outline-variant rounded-xl shadow-2xl py-1 z-50 animate-scale-up max-h-56 overflow-y-auto"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="px-3 py-1 text-[10px] uppercase font-bold tracking-wider text-on-surface-variant border-b border-outline-variant/50">
                    Move to...
                  </div>
                  <button
                    type="button"
                    onClick={() => { onBatchMove(undefined); setShowBatchMoveMenu(false); }}
                    className="w-full px-3 py-1.5 text-left text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[14px] text-on-surface-variant">home</span>
                    <span>Root (No Folder)</span>
                  </button>
                  <div className="border-t border-outline-variant/50 my-0.5" />
                  {sortedFolders.map((folder) => (
                    <button
                      key={folder.id}
                      type="button"
                      onClick={() => { onBatchMove(folder.id); setShowBatchMoveMenu(false); }}
                      className="w-full px-3 py-1.5 text-left text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[14px] text-amber-400">folder</span>
                      <span className="truncate">{folder.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={onBatchDuplicate}
              className="text-[11px] font-bold text-primary hover:underline cursor-pointer flex items-center gap-1"
              title="Duplicate selected items"
            >
              <span className="material-symbols-outlined text-[14px]">content_copy</span>
              <span>Duplicate</span>
            </button>
            <button
              type="button"
              onClick={onBatchDelete}
              className="text-[11px] font-bold text-error hover:underline cursor-pointer flex items-center gap-1"
            >
              <span className="material-symbols-outlined text-[14px]">delete</span>
              <span>Delete All</span>
            </button>
          </div>
        </div>
      )}


      {/* Root Level Drop Zone Indicator */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setDragOverFolderId('__ROOT__');
        }}
        onDragLeave={() => {
          if (dragOverFolderId === '__ROOT__') setDragOverFolderId(null);
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (draggedIds.length > 0) {
            onMoveItem(draggedIds, undefined);
            setDraggedIds([]);
            setDragOverFolderId(null);
          }
        }}
        className={`transition-all rounded-lg text-center ${
          dragOverFolderId === '__ROOT__'
            ? 'py-3 mb-2 bg-primary/20 border-2 border-dashed border-primary text-primary font-semibold text-xs flex items-center justify-center gap-1.5'
            : 'h-0 opacity-0 overflow-hidden'
        }`}
      >
        <span className="material-symbols-outlined text-[16px]">drive_file_move</span>
        <span>
          {draggedIds.length > 1
            ? `Move ${draggedIds.length} Items to Root Level`
            : 'Move to Root Level (Unnest Folder / Request)'}
        </span>
      </div>

      {/* Explorer Tree Container */}
      <div
        data-testid="explorer-tree-container"
        className="flex-1 overflow-y-auto p-2 space-y-1"
        onContextMenu={(e) => handleContextMenu(e)}
        onDragOver={(e) => {
          e.preventDefault();
        }}
        onDrop={(e) => {
          // If dropped on the empty space of the tree container itself
          if (e.target === e.currentTarget && draggedIds.length > 0) {
            e.preventDefault();
            onMoveItem(draggedIds, undefined);
            setDraggedIds([]);
            setDragOverFolderId(null);
          }
        }}
      >
        {/* Folders & Subfolders */}
        {(() => {
          const renderFolderNode = (folder: ApiFolder, depth = 0) => {
            if (!visibleFolderIds.has(folder.id)) {
              return null;
            }
            const isExpanded = isSearching || Boolean(expandedFolders[folder.id]);
            const folderRequests = (folderRequestsMap.get(folder.id) || []).filter((r) => visibleRequestIds.has(r.id));
            const childFolders = (childFoldersMap.get(folder.id) || []).filter((f) => visibleFolderIds.has(f.id));
            const selected = isSelected(folder.id);
            const isDragOver = dragOverFolderId === folder.id;
            const folderHasUnsaved = dirtyFolderIds.has(folder.id);

            return (
              <div
                key={folder.id}
                className="space-y-0.5 relative"
              >
                {/* Insertion Indicator Before Folder */}
                {dragOverFolderId === `${folder.id}:before` && (
                  <div className="h-0.5 bg-primary rounded-full w-full my-0.5 shadow-sm shadow-primary/50 animate-pulse" />
                )}

                {/* Folder Row */}
                <div
                  draggable={editingItemId !== folder.id && !workspaceReadOnly}
                  onDragStart={(e) => handleDragStart(folder.id, e)}
                  onClick={(e) => {
                    handleItemClick(folder.id, 'folder', e);
                    if (editingItemId !== folder.id && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
                      setExpandedFolders((prev) => ({ ...prev, [folder.id]: !prev[folder.id] }));
                    }
                  }}
                  onContextMenu={(e) => handleContextMenu(e, folder.id, 'folder', folder)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    startInlineRename(folder.id, folder.name, 'folder');
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const rect = e.currentTarget.getBoundingClientRect();
                    const relY = e.clientY - rect.top;
                    const height = rect.height;
                    const threshold = Math.max(7, height * 0.25);
                    if (relY < threshold) {
                      setDragOverFolderId(`${folder.id}:before`);
                    } else if (relY > height - threshold) {
                      setDragOverFolderId(`${folder.id}:after`);
                    } else {
                      setDragOverFolderId(folder.id);
                    }
                  }}
                  onDragLeave={(e) => {
                    e.stopPropagation();
                    // Avoid clearing if moving to a child element inside the row
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      if (dragOverFolderId?.startsWith(folder.id)) setDragOverFolderId(null);
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (draggedIds.length > 0) {
                      const currentParentId = folder.parentId || (folder as any).parent_id || undefined;
                      const siblings = sortedFolders.filter(
                        (f) => (f.parentId || (f as any).parent_id || undefined) === currentParentId && !draggedIds.includes(f.id)
                      );
                      const targetIdx = siblings.findIndex((f) => f.id === folder.id);
                      const safeIdx = targetIdx >= 0 ? targetIdx : 0;

                      if (dragOverFolderId === `${folder.id}:before`) {
                        onMoveItem(draggedIds, currentParentId, safeIdx);
                      } else if (dragOverFolderId === `${folder.id}:after`) {
                        onMoveItem(draggedIds, currentParentId, safeIdx + 1);
                      } else {
                        onMoveItem(draggedIds, folder.id);
                        setExpandedFolders((prev) => ({ ...prev, [folder.id]: true }));
                      }
                      setDraggedIds([]);
                      setDragOverFolderId(null);
                    }
                  }}
                  id={`sidebar-item-${folder.id}`}
                  style={{ paddingLeft: `${Math.max(8, depth * 14 + 8)}px` }}
                  className={`group flex items-center justify-between pr-2 py-1.5 rounded-lg transition-all duration-500 cursor-pointer text-xs ${
                    activeFolderAddMenu === folder.id ? 'relative z-30' : 'relative'
                  } ${
                    highlightedEntityId === folder.id
                      ? 'ring-2 ring-amber-400 bg-amber-400/20 shadow-md shadow-amber-400/30 animate-pulse text-amber-300 font-bold'
                      : selected
                      ? 'bg-primary/15 text-primary font-semibold'
                      : isDragOver && dragOverFolderId === folder.id
                      ? 'bg-primary/20 border border-dashed border-primary'
                      : 'hover:bg-surface-container text-on-surface'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <span
                      onClick={(e) => toggleFolder(folder.id, e)}
                      className="material-symbols-outlined text-on-surface-variant text-[15px] shrink-0 hover:text-on-surface"
                    >
                      {isExpanded ? 'expand_more' : 'chevron_right'}
                    </span>
                    <span className="material-symbols-outlined text-primary text-[16px] shrink-0">
                      {isExpanded ? 'folder_open' : 'folder'}
                    </span>
                    {editingItemId === folder.id ? (
                      <input
                        type="text"
                        value={editingName}
                        autoFocus
                        data-testid="inline-rename-input"
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => setEditingName(e.target.value)}
                        onBlur={commitInlineRename}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            commitInlineRename();
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            cancelInlineRename();
                          }
                        }}
                        className="flex-1 bg-surface-container border border-primary rounded px-1.5 py-0.5 text-xs font-semibold text-on-surface outline-none"
                      />
                    ) : (
                      <span className="font-semibold truncate">{folder.name}</span>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    {folderHasUnsaved && (
                      <span
                        className="w-2 h-2 rounded-full bg-amber-400 shrink-0 shadow-xs"
                        title="Folder contains unsaved requests"
                      />
                    )}
                    <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity relative">
                      <div className="relative">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveFolderAddMenu((prev) => (prev === folder.id ? null : folder.id));
                          }}
                          className="p-0.5 rounded text-on-surface-variant hover:text-primary"
                          title="Add item to folder"
                        >
                          <span className="material-symbols-outlined text-[14px]">add</span>
                        </button>

                        {activeFolderAddMenu === folder.id && (
                          <div
                            className="absolute right-0 top-full mt-1 w-44 bg-surface border border-outline-variant rounded-xl shadow-2xl py-1 z-[9999] animate-scale-up"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="px-3 py-1 text-[10px] uppercase font-bold tracking-wider text-on-surface-variant border-b border-outline-variant/50">
                              Add inside folder
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                onNewFolder(folder.id);
                                setExpandedFolders((prev) => ({ ...prev, [folder.id]: true }));
                                setActiveFolderAddMenu(null);
                              }}
                              className="w-full px-3 py-1.5 text-left text-xs text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-[16px] text-amber-400">create_new_folder</span>
                              <span>Subfolder</span>
                            </button>
                            <div className="border-t border-outline-variant/50 my-0.5" />
                            <button
                              type="button"
                              onClick={() => {
                                onNewRequest('rest', folder.id);
                                setExpandedFolders((prev) => ({ ...prev, [folder.id]: true }));
                                setActiveFolderAddMenu(null);
                              }}
                              className="w-full px-3 py-1.5 text-left text-xs text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-[16px] text-primary">http</span>
                              <span>HTTP / REST</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onNewRequest('graphql', folder.id);
                                setExpandedFolders((prev) => ({ ...prev, [folder.id]: true }));
                                setActiveFolderAddMenu(null);
                              }}
                              className="w-full px-3 py-1.5 text-left text-xs text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
                            >
                              <GraphqlIcon size={16} className="text-pink-400" />
                              <span>GraphQL</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onNewRequest('grpc', folder.id);
                                setExpandedFolders((prev) => ({ ...prev, [folder.id]: true }));
                                setActiveFolderAddMenu(null);
                              }}
                              className="w-full px-3 py-1.5 text-left text-xs text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-[16px] text-[var(--koda-accent)]">hub</span>
                              <span>gRPC</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onNewRequest('websocket', folder.id);
                                setExpandedFolders((prev) => ({ ...prev, [folder.id]: true }));
                                setActiveFolderAddMenu(null);
                              }}
                              className="w-full px-3 py-1.5 text-left text-xs text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-[16px] text-emerald-400">sync_alt</span>
                              <span>WebSocket</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onNewRequest('sse', folder.id);
                                setExpandedFolders((prev) => ({ ...prev, [folder.id]: true }));
                                setActiveFolderAddMenu(null);
                              }}
                              className="w-full px-3 py-1.5 text-left text-xs text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-[16px] text-teal-400">podcasts</span>
                              <span>SSE (Event Stream)</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onNewRequest('socketio', folder.id);
                                setExpandedFolders((prev) => ({ ...prev, [folder.id]: true }));
                                setActiveFolderAddMenu(null);
                              }}
                              className="w-full px-3 py-1.5 text-left text-xs text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-[16px] text-cyan-400">hub</span>
                              <span>Socket.IO</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onNewRequest('mqtt', folder.id);
                                setExpandedFolders((prev) => ({ ...prev, [folder.id]: true }));
                                setActiveFolderAddMenu(null);
                              }}
                              className="w-full px-3 py-1.5 text-left text-xs text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-[16px] text-teal-300">sensors</span>
                              <span>MQTT</span>
                            </button>
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          startInlineRename(folder.id, folder.name, 'folder');
                        }}
                        className="p-0.5 rounded text-on-surface-variant hover:text-on-surface"
                        title="Rename"
                      >
                        <span className="material-symbols-outlined text-[14px]">edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteFolder(folder);
                        }}
                        className="p-0.5 rounded text-on-surface-variant hover:text-error"
                        title="Delete"
                      >
                        <span className="material-symbols-outlined text-[14px]">delete</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Subfolders and Requests */}
                {isExpanded && (
                  <div
                    className="space-y-0.5"
                    onContextMenu={(e) => {
                      // If right-clicked on whitespace inside folder container (not on a child request)
                      if (e.target === e.currentTarget) {
                        handleContextMenu(e, folder.id, 'folder', folder);
                      }
                    }}
                  >
                    {/* Render Child Subfolders */}
                    {childFolders.map((child) => renderFolderNode(child, depth + 1))}

                    {/* Render Requests inside this Folder */}
                    {folderRequests.map((req) => {
                      const isActive = req.id === activeRequestId;
                      const dirty = isRequestDirty ? isRequestDirty(req.id) : false;
                      const method = (req.method || 'GET') as HttpMethod;
                      const methodColor = getMethodColor(method).text;
                      const reqSelected = isSelected(req.id);

                      return (
                        <div
                          key={req.id}
                          className="relative"
                          onDragOver={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            const rect = e.currentTarget.getBoundingClientRect();
                            const relY = e.clientY - rect.top;
                            if (relY < rect.height / 2) {
                              setDragOverFolderId(`${req.id}:before`);
                            } else {
                              setDragOverFolderId(`${req.id}:after`);
                            }
                          }}
                          onDragLeave={(e) => {
                            e.stopPropagation();
                            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                              if (dragOverFolderId?.startsWith(req.id)) setDragOverFolderId(null);
                            }
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            if (draggedIds.length > 0) {
                              const siblings = filteredRequests.filter(
                                (r) => (r.folder_id || (r as any).folderId || undefined) === folder.id && !draggedIds.includes(r.id)
                              );
                              const targetIdx = siblings.findIndex((r) => r.id === req.id);
                              const safeIdx = targetIdx >= 0 ? targetIdx : 0;

                              if (dragOverFolderId === `${req.id}:before`) {
                                onMoveItem(draggedIds, folder.id, safeIdx);
                              } else {
                                onMoveItem(draggedIds, folder.id, safeIdx + 1);
                              }
                              setDraggedIds([]);
                              setDragOverFolderId(null);
                            }
                          }}
                        >
                          {dragOverFolderId === `${req.id}:before` && (
                            <div className="h-0.5 bg-primary rounded-full w-full my-0.5 shadow-sm shadow-primary/50 animate-pulse" />
                          )}
                          <div
                            draggable={editingItemId !== req.id && !workspaceReadOnly}
                            onDragStart={(e) => handleDragStart(req.id, e)}
                            onClick={(e) => handleItemClick(req.id, 'request', e)}
                            onContextMenu={(e) => handleContextMenu(e, req.id, 'request', req)}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              startInlineRename(req.id, req.name, 'request');
                            }}
                            id={`sidebar-item-${req.id}`}
                            style={{ paddingLeft: `${(depth + 1) * 14 + 12}px` }}
                            className={`group flex items-center justify-between pr-2 py-1.5 rounded-lg transition-all duration-500 cursor-pointer text-xs ${
                              highlightedEntityId === req.id
                                ? 'ring-2 ring-amber-400 bg-amber-400/20 shadow-md shadow-amber-400/30 animate-pulse text-amber-300 font-bold'
                                : reqSelected || isActive
                                ? 'bg-primary/10 text-primary font-medium'
                                : 'hover:bg-surface-container text-on-surface'
                            }`}
                          >
                            <div className="flex items-center gap-1.5 min-w-0 flex-1">
                              {req.protocol === 'graphql' ? (
                                <GraphqlIcon size={12} className="text-[#e535ab] shrink-0" />
                              ) : (
                                <span className={`text-[10px] font-mono font-bold shrink-0 ${methodColor}`}>
                                  {req.protocol === 'grpc' ? 'gRPC' : req.protocol === 'websocket' ? 'WS' : req.protocol === 'sse' ? 'SSE' : req.protocol === 'socketio' ? 'SIO' : req.protocol === 'mqtt' ? 'MQTT' : method}
                                </span>
                              )}
                              {editingItemId === req.id ? (
                                <input
                                  type="text"
                                  value={editingName}
                                  autoFocus
                                  data-testid="inline-rename-input"
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) => setEditingName(e.target.value)}
                                  onBlur={commitInlineRename}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      commitInlineRename();
                                    } else if (e.key === 'Escape') {
                                      e.preventDefault();
                                      cancelInlineRename();
                                    }
                                  }}
                                  className="flex-1 bg-surface-container border border-primary rounded px-1.5 py-0.5 text-xs text-on-surface outline-none"
                                />
                              ) : (
                                <span className="truncate">{req.name || 'Untitled'}</span>
                              )}
                            </div>

                            <div className="flex items-center gap-1">
                              {dirty && (
                                <span
                                  className="w-2 h-2 rounded-full bg-amber-400 shrink-0 shadow-xs"
                                  title="Unsaved changes"
                                />
                              )}
                              <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    startInlineRename(req.id, req.name, 'request');
                                  }}
                                  className="p-0.5 rounded text-on-surface-variant hover:text-on-surface"
                                  title="Rename"
                                >
                                  <span className="material-symbols-outlined text-[13px]">edit</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onDuplicateRequest(req);
                                  }}
                                  className="p-0.5 rounded text-on-surface-variant hover:text-on-surface"
                                  title="Duplicate"
                                >
                                  <span className="material-symbols-outlined text-[13px]">content_copy</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onDeleteRequest(req);
                                  }}
                                  className="p-0.5 rounded text-on-surface-variant hover:text-error"
                                  title="Delete"
                                >
                                  <span className="material-symbols-outlined text-[13px]">delete</span>
                                </button>
                              </div>
                            </div>
                          </div>
                          {dragOverFolderId === `${req.id}:after` && (
                            <div className="h-0.5 bg-primary rounded-full w-full my-0.5 shadow-sm shadow-primary/50 animate-pulse" />
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          };

          // Render precalculated root folders
          return rootFolders.map((f) => renderFolderNode(f, 0));
        })()}

        {/* Empty Search Result State */}
        {isSearching && rootFolders.length === 0 && rootRequests.length === 0 && (
          <div className="py-8 px-3 text-center text-on-surface-variant select-none animate-fade-in">
            <span className="material-symbols-outlined text-[28px] text-on-surface-variant/40 mb-1">
              search_off
            </span>
            <p className="text-xs font-semibold text-on-surface">No results found</p>
            <p className="text-[11px] text-on-surface-variant/70 mt-0.5">
              No folders, requests, or URLs match &ldquo;{searchQuery}&rdquo;
            </p>
          </div>
        )}

        {/* Root Requests */}
        {rootRequests.map((req) => {
            const isActive = req.id === activeRequestId;
            const dirty = isRequestDirty ? isRequestDirty(req.id) : false;
            const method = (req.method || 'GET') as HttpMethod;
            const methodColor = getMethodColor(method).text;
            const reqSelected = isSelected(req.id);

            return (
              <div
                key={req.id}
                className="relative"
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  const rect = e.currentTarget.getBoundingClientRect();
                  const relY = e.clientY - rect.top;
                  if (relY < rect.height / 2) {
                    setDragOverFolderId(`${req.id}:before`);
                  } else {
                    setDragOverFolderId(`${req.id}:after`);
                  }
                }}
                onDragLeave={(e) => {
                  e.stopPropagation();
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                    if (dragOverFolderId?.startsWith(req.id)) setDragOverFolderId(null);
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (draggedIds.length > 0) {
                    const siblings = filteredRequests.filter(
                      (r) => !r.folder_id && !(r as any).folderId && !draggedIds.includes(r.id)
                    );
                    const targetIdx = siblings.findIndex((r) => r.id === req.id);
                    const safeIdx = targetIdx >= 0 ? targetIdx : 0;

                    if (dragOverFolderId === `${req.id}:before`) {
                      onMoveItem(draggedIds, undefined, safeIdx);
                    } else {
                      onMoveItem(draggedIds, undefined, safeIdx + 1);
                    }
                    setDraggedIds([]);
                    setDragOverFolderId(null);
                  }
                }}
              >
                {dragOverFolderId === `${req.id}:before` && (
                  <div className="h-0.5 bg-primary rounded-full w-full my-0.5 shadow-sm shadow-primary/50 animate-pulse" />
                )}
                <div
                  id={`sidebar-item-${req.id}`}
                  draggable={editingItemId !== req.id && !workspaceReadOnly}
                  onDragStart={(e) => handleDragStart(req.id, e)}
                  onClick={(e) => handleItemClick(req.id, 'request', e)}
                  onContextMenu={(e) => handleContextMenu(e, req.id, 'request', req)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    startInlineRename(req.id, req.name, 'request');
                  }}
                  className={`group flex items-center justify-between px-2 py-1.5 rounded-lg transition-all duration-500 cursor-pointer text-xs ${
                    highlightedEntityId === req.id
                      ? 'ring-2 ring-amber-400 bg-amber-400/20 shadow-md shadow-amber-400/30 animate-pulse text-amber-300 font-bold'
                      : reqSelected || isActive
                      ? 'bg-primary/10 text-primary font-medium'
                      : 'hover:bg-surface-container text-on-surface'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    {req.protocol === 'graphql' ? (
                      <GraphqlIcon size={12} className="text-[#e535ab] shrink-0" />
                    ) : (
                      <span className={`text-[10px] font-mono font-bold shrink-0 ${methodColor}`}>
                        {req.protocol === 'grpc' ? 'gRPC' : req.protocol === 'websocket' ? 'WS' : req.protocol === 'sse' ? 'SSE' : req.protocol === 'socketio' ? 'SIO' : req.protocol === 'mqtt' ? 'MQTT' : method}
                      </span>
                    )}
                    {editingItemId === req.id ? (
                      <input
                        type="text"
                        value={editingName}
                        autoFocus
                        data-testid="inline-rename-input"
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => setEditingName(e.target.value)}
                        onBlur={commitInlineRename}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            commitInlineRename();
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            cancelInlineRename();
                          }
                        }}
                        className="flex-1 bg-surface-container border border-primary rounded px-1.5 py-0.5 text-xs text-on-surface outline-none"
                      />
                    ) : (
                      <span className="truncate">{req.name || 'Untitled'}</span>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    {dirty && (
                      <span
                        className="w-2 h-2 rounded-full bg-amber-400 shrink-0 shadow-xs"
                        title="Unsaved changes"
                      />
                    )}
                    <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          startInlineRename(req.id, req.name, 'request');
                        }}
                        className="p-0.5 rounded text-on-surface-variant hover:text-on-surface"
                        title="Rename"
                      >
                        <span className="material-symbols-outlined text-[13px]">edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDuplicateRequest(req);
                        }}
                        className="p-0.5 rounded text-on-surface-variant hover:text-on-surface"
                        title="Duplicate"
                      >
                        <span className="material-symbols-outlined text-[13px]">content_copy</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteRequest(req);
                        }}
                        className="p-0.5 rounded text-on-surface-variant hover:text-error"
                        title="Delete"
                      >
                        <span className="material-symbols-outlined text-[13px]">delete</span>
                      </button>
                    </div>
                  </div>
                </div>
                {dragOverFolderId === `${req.id}:after` && (
                  <div className="h-0.5 bg-primary rounded-full w-full my-0.5 shadow-sm shadow-primary/50 animate-pulse" />
                )}
              </div>
            );
          })}
      </div>

      {/* Right Click Context Menu */}
      {contextMenu && (() => {
        // Determine if right-click is on a selected item AND multiple items are selected
        const isMultiSelectContext =
          selectedItemIds.length > 1 &&
          contextMenu.targetId !== undefined &&
          selectedItemIds.includes(contextMenu.targetId);

        return (
          <div
            data-testid="item-context-menu"
            style={{
              position: 'fixed',
              left: `${contextMenu.x}px`,
              top: `${contextMenu.y}px`,
              zIndex: 9999,
            }}
            className="bg-surface border border-outline-variant rounded-xl shadow-2xl py-1 w-52 text-xs animate-scale-up"
            onClick={(e) => e.stopPropagation()}
          >
            {isMultiSelectContext ? (
              /* ── Multi-select batch actions ── */
              <>
                <div className="px-3 py-1.5 text-[10px] uppercase font-bold tracking-wider text-on-surface-variant border-b border-outline-variant/50">
                  {selectedItemIds.length} items selected
                </div>

                {/* Move Selected to Folder submenu */}
                <div
                  className="relative"
                  onMouseEnter={() => setShowMoveSubmenu(true)}
                  onMouseLeave={() => setShowMoveSubmenu(false)}
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowMoveSubmenu((prev) => !prev);
                    }}
                    className="w-full px-3 py-1.5 text-left text-on-surface hover:bg-surface-container-high flex items-center justify-between cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <span className="material-symbols-outlined text-[15px] text-primary">drive_file_move</span>
                      <span>Move to Folder</span>
                    </div>
                    <span className="material-symbols-outlined text-[14px]">chevron_right</span>
                  </button>

                  {showMoveSubmenu && (
                    <div
                      className="absolute left-full top-0 ml-1 w-48 bg-surface border border-outline-variant rounded-xl shadow-2xl py-1 z-50 animate-scale-up max-h-64 overflow-y-auto"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="px-3 py-1 text-[10px] uppercase font-bold tracking-wider text-on-surface-variant border-b border-outline-variant/50">
                        Move to...
                      </div>
                      {/* Root level option */}
                      <button
                        type="button"
                        onClick={() => {
                          onBatchMove(undefined);
                          setContextMenu(null);
                          setShowMoveSubmenu(false);
                        }}
                        className="w-full px-3 py-1.5 text-left text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[15px] text-on-surface-variant">home</span>
                        <span>Root (No Folder)</span>
                      </button>
                      <div className="border-t border-outline-variant/50 my-0.5" />
                      {sortedFolders.map((folder) => (
                        <button
                          key={folder.id}
                          type="button"
                          onClick={() => {
                            onBatchMove(folder.id);
                            setContextMenu(null);
                            setShowMoveSubmenu(false);
                          }}
                          className="w-full px-3 py-1.5 text-left text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-[15px] text-amber-400">folder</span>
                          <span className="truncate">{folder.name}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onBatchDuplicate();
                    setContextMenu(null);
                  }}
                  className="w-full px-3 py-1.5 text-left text-on-surface hover:bg-surface-container-high flex items-center justify-between cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-[15px] text-on-surface-variant">content_copy</span>
                    <span>Duplicate Selected ({selectedItemIds.length})</span>
                  </div>
                  <kbd className="text-[10px] font-mono text-on-surface-variant/70">
                    {typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/.test(navigator.platform || '') ? '⌘+D' : 'Ctrl+D'}
                  </kbd>
                </button>

                <div className="border-t border-outline-variant/50 my-1" />
                <button
                  type="button"
                  onClick={() => {
                    onBatchDelete();
                    setContextMenu(null);
                  }}
                  className="w-full px-3 py-1.5 text-left text-error hover:bg-error/10 flex items-center justify-between cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-[15px] text-error">delete_sweep</span>
                    <span>Delete Selected ({selectedItemIds.length})</span>
                  </div>
                  <kbd className="text-[10px] font-mono text-error/70">
                    {typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/.test(navigator.platform || '') ? '⌫' : 'Del'}
                  </kbd>
                </button>
              </>
            ) : (
              /* ── Single-item context menu ── */
              <>
                <button
                  type="button"
                  onClick={() => {
                    const targetFolderId = contextMenu.targetType === 'folder' ? contextMenu.targetId : undefined;
                    onNewFolder(targetFolderId);
                    if (targetFolderId) {
                      setExpandedFolders((prev) => ({ ...prev, [targetFolderId]: true }));
                    }
                    setContextMenu(null);
                  }}
                  className="w-full px-3 py-1.5 text-left text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[15px] text-amber-400">create_new_folder</span>
                  <span>{contextMenu.targetType === 'folder' ? 'Add Subfolder' : 'Add Folder'}</span>
                </button>

                {/* New Request Submenu Trigger */}
                <div
                  className="relative"
                  onMouseEnter={() => setShowSubmenu(true)}
                  onMouseLeave={() => setShowSubmenu(false)}
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowSubmenu((prev) => !prev);
                    }}
                    className="w-full px-3 py-1.5 text-left text-on-surface hover:bg-surface-container-high flex items-center justify-between cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <span className="material-symbols-outlined text-[15px] text-primary">add_circle</span>
                      <span>Request</span>
                    </div>
                    <span className="material-symbols-outlined text-[14px]">chevron_right</span>
                  </button>

                  {showSubmenu && (
                    <div
                      data-testid="request-submenu"
                      className="absolute left-full top-0 ml-1 w-40 bg-surface border border-outline-variant rounded-xl shadow-2xl py-1 z-50 animate-scale-up"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          const targetFolderId = contextMenu.targetType === 'folder' ? contextMenu.targetId : undefined;
                          onNewRequest('rest', targetFolderId);
                          if (targetFolderId) {
                            setExpandedFolders((prev) => ({ ...prev, [targetFolderId]: true }));
                          }
                          setContextMenu(null);
                        }}
                        className="w-full px-3 py-1.5 text-left text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[15px] text-primary">http</span>
                        <span>HTTP / REST</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const targetFolderId = contextMenu.targetType === 'folder' ? contextMenu.targetId : undefined;
                          onNewRequest('graphql', targetFolderId);
                          if (targetFolderId) {
                            setExpandedFolders((prev) => ({ ...prev, [targetFolderId]: true }));
                          }
                          setContextMenu(null);
                        }}
                        className="w-full px-3 py-1.5 text-left text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
                      >
                        <GraphqlIcon size={15} className="text-pink-400" />
                        <span>GraphQL</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const targetFolderId = contextMenu.targetType === 'folder' ? contextMenu.targetId : undefined;
                          onNewRequest('grpc', targetFolderId);
                          if (targetFolderId) {
                            setExpandedFolders((prev) => ({ ...prev, [targetFolderId]: true }));
                          }
                          setContextMenu(null);
                        }}
                        className="w-full px-3 py-1.5 text-left text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[15px] text-[var(--koda-accent)]">hub</span>
                        <span>gRPC</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const targetFolderId = contextMenu.targetType === 'folder' ? contextMenu.targetId : undefined;
                          onNewRequest('websocket', targetFolderId);
                          if (targetFolderId) {
                            setExpandedFolders((prev) => ({ ...prev, [targetFolderId]: true }));
                          }
                          setContextMenu(null);
                        }}
                        className="w-full px-3 py-1.5 text-left text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[15px] text-emerald-400">sync_alt</span>
                        <span>WebSocket</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const targetFolderId = contextMenu.targetType === 'folder' ? contextMenu.targetId : undefined;
                          onNewRequest('sse', targetFolderId);
                          if (targetFolderId) {
                            setExpandedFolders((prev) => ({ ...prev, [targetFolderId]: true }));
                          }
                          setContextMenu(null);
                        }}
                        className="w-full px-3 py-1.5 text-left text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[15px] text-teal-400">podcasts</span>
                        <span>SSE (Event Stream)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const targetFolderId = contextMenu.targetType === 'folder' ? contextMenu.targetId : undefined;
                          onNewRequest('socketio', targetFolderId);
                          if (targetFolderId) {
                            setExpandedFolders((prev) => ({ ...prev, [targetFolderId]: true }));
                          }
                          setContextMenu(null);
                        }}
                        className="w-full px-3 py-1.5 text-left text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[15px] text-cyan-400">hub</span>
                        <span>Socket.IO</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const targetFolderId = contextMenu.targetType === 'folder' ? contextMenu.targetId : undefined;
                          onNewRequest('mqtt', targetFolderId);
                          if (targetFolderId) {
                            setExpandedFolders((prev) => ({ ...prev, [targetFolderId]: true }));
                          }
                          setContextMenu(null);
                        }}
                        className="w-full px-3 py-1.5 text-left text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[15px] text-teal-300">sensors</span>
                        <span>MQTT</span>
                      </button>
                    </div>
                  )}
                </div>

                {contextMenu.targetId && (
                  <>
                    {contextMenu.targetType === 'folder' && onOpenRunner && (
                      <button
                        type="button"
                        onClick={() => {
                          onOpenRunner(contextMenu.targetId);
                          setContextMenu(null);
                        }}
                        className="w-full px-3 py-1.5 text-left text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[15px] text-primary">play_circle</span>
                        <span>Run Folder</span>
                      </button>
                    )}
                    {!isGuest && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            const targetItem = contextMenu.targetItem;
                            const targetType = contextMenu.targetType || 'request';
                            if (targetItem && currentProject?.id) {
                              const mentionName = targetItem.name || 'Untitled';
                              const prefix = '#';
                              openChatWithMention(currentProject.id, {
                                type: targetType,
                                target_id: targetItem.id,
                                target_name: mentionName,
                                display: `${prefix}${mentionName}`,
                              });
                            }
                            if (onAddToChat && targetItem) {
                              onAddToChat(targetType, targetItem);
                            }
                            setContextMenu(null);
                          }}
                          className="w-full px-3 py-1.5 text-left text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer text-primary font-medium"
                        >
                          <span className="material-symbols-outlined text-[15px] text-primary">forum</span>
                          <span>Add to Chat</span>
                        </button>
                        <div className="border-t border-outline-variant/50 my-1" />
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (contextMenu.targetType === 'folder') {
                          startInlineRename(contextMenu.targetItem.id, contextMenu.targetItem.name, 'folder');
                        } else {
                          startInlineRename(contextMenu.targetItem.id, contextMenu.targetItem.name, 'request');
                        }
                        setContextMenu(null);
                      }}
                      className="w-full px-3 py-1.5 text-left text-on-surface hover:bg-surface-container-high flex items-center justify-between cursor-pointer"
                    >
                      <div className="flex items-center gap-2">
                        <span className="material-symbols-outlined text-[15px] text-on-surface-variant">edit</span>
                        <span>Rename</span>
                      </div>
                      <kbd className="text-[10px] font-mono text-on-surface-variant/70">
                        {typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/.test(navigator.platform || '') ? '⌘+E' : 'Ctrl+E'}
                      </kbd>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (contextMenu.targetType === 'folder') onDuplicateFolder(contextMenu.targetItem);
                        else onDuplicateRequest(contextMenu.targetItem);
                        setContextMenu(null);
                      }}
                      className="w-full px-3 py-1.5 text-left text-on-surface hover:bg-surface-container-high flex items-center justify-between cursor-pointer"
                    >
                      <div className="flex items-center gap-2">
                        <span className="material-symbols-outlined text-[15px] text-on-surface-variant">content_copy</span>
                        <span>Duplicate</span>
                      </div>
                      <kbd className="text-[10px] font-mono text-on-surface-variant/70">
                        {typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/.test(navigator.platform || '') ? '⌘+D' : 'Ctrl+D'}
                      </kbd>
                    </button>
                    {contextMenu.targetType === 'request' &&
                      onSetupMock &&
                      !contextMenu.targetItem?.isDraft &&
                      isMockable(contextMenu.targetItem || {}) && (
                        <button
                          type="button"
                          data-testid="context-setup-mock"
                          onClick={() => {
                            onSetupMock(contextMenu.targetItem);
                            setContextMenu(null);
                          }}
                          className="w-full px-3 py-1.5 text-left text-on-surface hover:bg-surface-container-high flex items-center justify-between cursor-pointer"
                        >
                          <div className="flex items-center gap-2">
                            <span className="material-symbols-outlined text-[15px] text-on-surface-variant">dns</span>
                            <span>{t('mock.setupMenu', 'Setup Mock Response')}</span>
                          </div>
                          {(contextMenu.targetItem?.mockResponses?.length || 0) > 0 && (
                            <span className="text-[10px] font-mono text-primary">
                              {contextMenu.targetItem.mockResponses.length}
                            </span>
                          )}
                        </button>
                      )}
                    <button
                      type="button"
                      onClick={() => {
                        if (contextMenu.targetType === 'folder') onDeleteFolder(contextMenu.targetItem);
                        else onDeleteRequest(contextMenu.targetItem);
                        setContextMenu(null);
                      }}
                      className="w-full px-3 py-1.5 text-left text-error hover:bg-error/10 flex items-center justify-between cursor-pointer"
                    >
                      <div className="flex items-center gap-2">
                        <span className="material-symbols-outlined text-[15px] text-error">delete</span>
                        <span>Delete</span>
                      </div>
                      <kbd className="text-[10px] font-mono text-error/70">
                        {typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/.test(navigator.platform || '') ? '⌫' : 'Del'}
                      </kbd>
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        );
      })()}
    </div>
  );
};
