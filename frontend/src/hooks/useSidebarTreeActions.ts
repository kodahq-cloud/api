import React, { useCallback } from 'react';
import { ApiFolder, ApiRequestItem, RequestProtocol } from '../types/request';
import { generateUUID } from '../utils/uuid';
import { SaveFolder, SaveRequest } from '../../bindings/github.com/kodahq-cloud/api/app';
import { buildSaveRequestPayload } from '../pages/RequestView';

interface UseSidebarTreeActionsOptions {
  activeProjectId: string;
  folders: ApiFolder[];
  setFolders: React.Dispatch<React.SetStateAction<ApiFolder[]>>;
  requests: ApiRequestItem[];
  setRequests: React.Dispatch<React.SetStateAction<ApiRequestItem[]>>;
  draftRequests: Record<string, ApiRequestItem>;
  setDraftRequests: React.Dispatch<React.SetStateAction<Record<string, ApiRequestItem>>>;
  selectedItemIds: string[];
  setSelectedItemIds: React.Dispatch<React.SetStateAction<string[]>>;
  openTabs: string[];
  setOpenTabs: React.Dispatch<React.SetStateAction<string[]>>;
  setActiveRequestId: (id: string) => void;
  setPristineSnapshot: (id: string, req: any) => void;
  showToast: (msg: string, type: 'success' | 'error' | 'info') => void;
}

export function useSidebarTreeActions({
  activeProjectId,
  folders,
  setFolders,
  requests,
  setRequests,
  draftRequests,
  setDraftRequests,
  selectedItemIds,
  setSelectedItemIds,
  openTabs,
  setOpenTabs,
  setActiveRequestId,
  setPristineSnapshot,
  showToast,
}: UseSidebarTreeActionsOptions) {
  const handleNewFolder = useCallback(async (parentFolderId?: string) => {
    const newFolder: ApiFolder = {
      id: generateUUID(),
      name: `Folder ${folders.length + 1}`,
      parentId: parentFolderId || undefined,
      parent_id: parentFolderId || '',
      project_id: activeProjectId,
      sort: folders.length,
    };
    // Optimistic UI update
    setFolders((prev) => [...prev, newFolder]);
    showToast('Folder created', 'success');

    SaveFolder(activeProjectId, newFolder as any).catch((err: any) => {
      showToast(err?.message || 'Failed to save folder', 'error');
    });
  }, [activeProjectId, folders.length, setFolders, showToast]);

  const handleCreateNewRequest = useCallback(async (protocol: RequestProtocol = 'rest', folderId?: string) => {
    const newReq: ApiRequestItem = {
      id: generateUUID(),
      name:
        protocol === 'websocket'
          ? 'New WebSocket Request'
          : protocol === 'grpc'
            ? 'New gRPC Request'
            : protocol === 'graphql'
              ? 'New GraphQL Request'
              : 'New HTTP Request',
      protocol,
      type: protocol,
      method: protocol === 'rest' ? 'GET' : protocol === 'graphql' ? 'POST' : (protocol as any),
      url: '',
      folder_id: folderId || undefined,
      folderId: folderId || undefined,
      project_id: activeProjectId,
      sort: requests.length,
      isDraft: false,
      params: [{ id: generateUUID(), key: '', value: '', enabled: true }],
      headers: [{ id: generateUUID(), key: '', value: '', enabled: true }],
      auth: { type: 'none' },
      body:
        protocol === 'graphql'
          ? { type: 'graphql', graphql: { query: '', variables: '' } }
          : { type: 'none' },
    };
    // Optimistic UI update
    setPristineSnapshot(newReq.id, newReq as any);
    setRequests((prev) => [...prev, newReq]);
    setOpenTabs((prev) => [...prev, newReq.id]);
    setActiveRequestId(newReq.id);
    showToast('Request created', 'success');

    const payload = buildSaveRequestPayload(newReq, activeProjectId);
    SaveRequest(activeProjectId, payload as any).catch((err: any) => {
      showToast(err?.message || 'Failed to save request', 'error');
    });
  }, [activeProjectId, requests.length, setRequests, setOpenTabs, setActiveRequestId, setPristineSnapshot, showToast]);

  const buildClonedRequest = useCallback((source: ApiRequestItem, name: string, folderIdOverride?: string): ApiRequestItem => {
    const newId = generateUUID();
    const protocol = source.protocol || (source as any).type || 'rest';
    return {
      ...JSON.parse(JSON.stringify(source)),
      id: newId,
      name,
      ...(folderIdOverride !== undefined ? { folderId: folderIdOverride, folder_id: folderIdOverride } : {}),
      project_id: activeProjectId,
      isDraft: false,
      protocol,
      type: protocol,
    };
  }, [activeProjectId]);

  const buildClonedFolderSubtree = useCallback((rootFolder: ApiFolder, sortOffset: number) => {
    const newFolders: ApiFolder[] = [];
    const newRequests: ApiRequestItem[] = [];

    const cloneSubtree = (srcFolder: ApiFolder, isRoot: boolean, newParentId?: string) => {
      const clonedFolderId = generateUUID();
      const parentRef = isRoot ? (srcFolder.parentId || srcFolder.parent_id) : newParentId;
      const clonedFolder: ApiFolder = {
        id: clonedFolderId,
        name: isRoot ? `${srcFolder.name} (Copy)` : srcFolder.name,
        parentId: parentRef || undefined,
        parent_id: parentRef || '',
        project_id: activeProjectId,
        sort: folders.length + sortOffset + newFolders.length,
      };
      newFolders.push(clonedFolder);

      // Clone requests directly inside srcFolder
      const childRequests = requests.filter((r) => (r.folderId || r.folder_id) === srcFolder.id);
      for (const req of childRequests) {
        const source = draftRequests[req.id] || req;
        newRequests.push(buildClonedRequest(source, req.name, clonedFolderId));
      }

      // Recursively clone subfolders
      const childFolders = folders.filter((f) => (f.parentId || f.parent_id) === srcFolder.id);
      for (const sub of childFolders) {
        cloneSubtree(sub, false, clonedFolderId);
      }
    };

    cloneSubtree(rootFolder, true);
    return { newFolders, newRequests };
  }, [activeProjectId, folders, requests, draftRequests, buildClonedRequest]);

  const handleDuplicateRequest = useCallback((reqId: string) => {
    const source = draftRequests[reqId] || requests.find((r) => r.id === reqId);
    if (!source) return;

    const copy = buildClonedRequest(source, `${source.name} (Copy)`);

    // Optimistic UI update
    setPristineSnapshot(copy.id, copy as any);
    setRequests((prev) => [...prev, copy]);
    setOpenTabs((prev) => [...prev, copy.id]);
    setActiveRequestId(copy.id);
    showToast('Request duplicated', 'success');

    const payload = buildSaveRequestPayload(copy, activeProjectId);
    SaveRequest(activeProjectId, payload as any).catch((err: any) => {
      showToast(err?.message || 'Failed to duplicate request', 'error');
    });
  }, [activeProjectId, draftRequests, requests, buildClonedRequest, setRequests, setOpenTabs, setActiveRequestId, setPristineSnapshot, showToast]);

  const handleDuplicateFolder = useCallback((folderId: string) => {
    const rootFolder = folders.find((f) => f.id === folderId);
    if (!rootFolder) return;

    const { newFolders, newRequests } = buildClonedFolderSubtree(rootFolder, 0);

    newRequests.forEach((r) => setPristineSnapshot(r.id, r as any));
    setFolders((prev) => [...prev, ...newFolders]);
    if (newRequests.length > 0) {
      setRequests((prev) => [...prev, ...newRequests]);
    }
    showToast('Folder duplicated', 'success');

    Promise.all([
      ...newFolders.map((f) => SaveFolder(activeProjectId, f as any)),
      ...newRequests.map((r) => SaveRequest(activeProjectId, buildSaveRequestPayload(r, activeProjectId) as any)),
    ]).catch((err: any) => {
      showToast(err?.message || 'Failed to duplicate folder', 'error');
    });
  }, [activeProjectId, folders, buildClonedFolderSubtree, setFolders, setRequests, setPristineSnapshot, showToast]);

  const handleBatchDuplicate = useCallback(() => {
    if (selectedItemIds.length === 0) return;

    const selectedSet = new Set(selectedItemIds);
    const hasSelectedAncestor = (parentId?: string): boolean => {
      let currentId = parentId;
      const visited = new Set<string>();
      while (currentId && !visited.has(currentId)) {
        if (selectedSet.has(currentId)) return true;
        visited.add(currentId);
        const parent = folders.find((f) => f.id === currentId);
        currentId = parent?.parentId || parent?.parent_id;
      }
      return false;
    };

    const allNewFolders: ApiFolder[] = [];
    const allNewRequests: ApiRequestItem[] = [];
    let duplicatedTopLevelCount = 0;

    for (const id of selectedItemIds) {
      const folder = folders.find((f) => f.id === id);
      if (folder) {
        if (hasSelectedAncestor(folder.parentId || folder.parent_id)) continue;
        const { newFolders, newRequests } = buildClonedFolderSubtree(folder, allNewFolders.length);
        allNewFolders.push(...newFolders);
        allNewRequests.push(...newRequests);
        duplicatedTopLevelCount += 1;
        continue;
      }

      const req = requests.find((r) => r.id === id);
      if (req) {
        if (hasSelectedAncestor(req.folderId || req.folder_id)) continue;
        const source = draftRequests[req.id] || req;
        allNewRequests.push(buildClonedRequest(source, `${source.name} (Copy)`));
        duplicatedTopLevelCount += 1;
      }
    }

    if (allNewFolders.length === 0 && allNewRequests.length === 0) return;

    allNewRequests.forEach((r) => setPristineSnapshot(r.id, r as any));
    if (allNewFolders.length > 0) {
      setFolders((prev) => [...prev, ...allNewFolders]);
    }
    if (allNewRequests.length > 0) {
      setRequests((prev) => [...prev, ...allNewRequests]);
    }
    setSelectedItemIds([]);
    showToast(`${duplicatedTopLevelCount} ${duplicatedTopLevelCount === 1 ? 'item' : 'items'} duplicated`, 'success');

    Promise.all([
      ...allNewFolders.map((f) => SaveFolder(activeProjectId, f as any)),
      ...allNewRequests.map((r) => SaveRequest(activeProjectId, buildSaveRequestPayload(r, activeProjectId) as any)),
    ]).catch((err: any) => {
      showToast(err?.message || 'Failed to duplicate items', 'error');
    });
  }, [selectedItemIds, folders, requests, draftRequests, activeProjectId, buildClonedFolderSubtree, buildClonedRequest, setFolders, setRequests, setPristineSnapshot, setSelectedItemIds, showToast]);

  const handleBatchMove = useCallback(async (targetFolderId?: string) => {
    const effectiveFolderId = targetFolderId ? targetFolderId : '';
    const movePromises: Promise<any>[] = [];

    // Optimistically update folders & requests in memory
    setFolders((prev) =>
      prev.map((f) => {
        if (selectedItemIds.includes(f.id)) {
          const updated: ApiFolder = {
            ...f,
            parentId: targetFolderId || undefined,
            parent_id: effectiveFolderId,
            project_id: activeProjectId,
          };
          movePromises.push(SaveFolder(activeProjectId, updated as any));
          return updated;
        }
        return f;
      })
    );

    setRequests((prev) =>
      prev.map((r) => {
        if (selectedItemIds.includes(r.id)) {
          const updated: ApiRequestItem = {
            ...r,
            folderId: targetFolderId || undefined,
            folder_id: effectiveFolderId,
          };
          setPristineSnapshot(r.id, updated as any);
          const payload = buildSaveRequestPayload(updated, activeProjectId);
          movePromises.push(SaveRequest(activeProjectId, payload as any));
          return updated;
        }
        return r;
      })
    );

    setDraftRequests((prev) => {
      const next = { ...prev };
      for (const id of selectedItemIds) {
        if (next[id]) {
          next[id] = {
            ...next[id],
            folder_id: targetFolderId || undefined,
            folderId: targetFolderId || undefined,
          };
        }
      }
      return next;
    });

    const dest = targetFolderId
      ? folders.find((f) => f.id === targetFolderId)?.name || 'folder'
      : 'root';
    showToast(`${selectedItemIds.length} items moved to ${dest}`, 'success');
    setSelectedItemIds([]);

    Promise.all(movePromises).catch((err: any) => {
      showToast(err?.message || 'Failed to persist moved items', 'error');
    });
  }, [selectedItemIds, folders, activeProjectId, setFolders, setRequests, setDraftRequests, setPristineSnapshot, showToast, setSelectedItemIds]);

  const handleMoveItem = useCallback(async (sourceIds: string | string[], targetFolderId?: string, targetIndex?: number) => {
    const ids = Array.isArray(sourceIds) ? sourceIds : [sourceIds];
    if (ids.length === 0) return;
    const effectiveTargetParentId = targetFolderId ? targetFolderId : '';

    const isDescendant = (parentCheckId: string, searchId: string): boolean => {
      const directChildren = folders.filter((f) => (f.parentId === parentCheckId || (f as any).parent_id === parentCheckId));
      for (const child of directChildren) {
        if (child.id === searchId) return true;
        if (isDescendant(child.id, searchId)) return true;
      }
      return false;
    };

    const validFolderIds: string[] = [];
    const validRequestIds: string[] = [];
    let hasCycleError = false;

    for (const id of ids) {
      if (id === targetFolderId) {
        hasCycleError = true;
        continue;
      }
      const folderItem = folders.find((f) => f.id === id);
      if (folderItem) {
        if (targetFolderId && isDescendant(folderItem.id, targetFolderId)) {
          hasCycleError = true;
          continue;
        }
        validFolderIds.push(id);
      } else {
        const reqItem = requests.find((r) => r.id === id);
        if (reqItem) {
          validRequestIds.push(id);
        }
      }
    }

    if (hasCycleError) {
      showToast('Cannot move a folder into itself or its subfolders', 'error');
    }

    if (validFolderIds.length === 0 && validRequestIds.length === 0) return;

    if (targetIndex === undefined) {
      const folderSavePromises: Promise<any>[] = [];
      if (validFolderIds.length > 0) {
        const nextFolders = folders.map((f) => {
          if (validFolderIds.includes(f.id)) {
            const updated: ApiFolder = {
              ...f,
              parentId: targetFolderId || undefined,
              parent_id: effectiveTargetParentId,
              project_id: activeProjectId,
            };
            folderSavePromises.push(SaveFolder(activeProjectId, updated as any));
            return updated;
          }
          return f;
        });
        setFolders(nextFolders);
      }

      const requestSavePromises: Promise<any>[] = [];
      if (validRequestIds.length > 0) {
        const nextRequests = requests.map((r) => {
          if (validRequestIds.includes(r.id)) {
            const updated: ApiRequestItem = {
              ...r,
              folderId: targetFolderId || undefined,
              folder_id: effectiveTargetParentId,
              project_id: activeProjectId,
              protocol: r.protocol || (r as any).type || 'rest',
              type: r.protocol || (r as any).type || 'rest',
            };
            if (draftRequests[r.id]) {
              setDraftRequests((prev) => ({
                ...prev,
                [r.id]: {
                  ...prev[r.id],
                  folder_id: targetFolderId || undefined,
                  folderId: targetFolderId || undefined,
                },
              }));
            }
            setPristineSnapshot(r.id, updated as any);
            const payload = buildSaveRequestPayload(updated, activeProjectId);
            requestSavePromises.push(SaveRequest(activeProjectId, payload as any));
            return updated;
          }
          return r;
        });
        setRequests(nextRequests);
      }

      const totalMoved = validFolderIds.length + validRequestIds.length;
      const dest = targetFolderId ? folders.find((f) => f.id === targetFolderId)?.name || 'folder' : 'root';
      showToast(`${totalMoved} ${totalMoved === 1 ? 'item' : 'items'} moved to ${dest}`, 'success');
      Promise.all([...folderSavePromises, ...requestSavePromises]).catch((err: any) => {
        showToast(err?.message || 'Failed to save moved items', 'error');
      });
      return;
    }

    // Case B: Reordering with targetIndex
    if (validFolderIds.length > 0) {
      const siblings = folders
        .filter((f) => (f.parentId || (f as any).parent_id || undefined) === (targetFolderId || undefined) && !validFolderIds.includes(f.id))
        .sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));

      const insertIdx = Math.max(0, Math.min(targetIndex, siblings.length));
      const movedFolders = validFolderIds
        .map((id) => folders.find((f) => f.id === id)!)
        .filter(Boolean)
        .map((f) => ({
          ...f,
          parentId: targetFolderId || undefined,
          parent_id: effectiveTargetParentId,
          project_id: activeProjectId,
        }));

      siblings.splice(insertIdx, 0, ...movedFolders);
      siblings.forEach((f, idx) => {
        f.sort = idx;
        f.parentId = targetFolderId || undefined;
        f.parent_id = effectiveTargetParentId;
      });

      const unaffected = folders.filter((f) => !siblings.some((s) => s.id === f.id));
      const nextFolders = [...unaffected, ...siblings];
      setFolders(nextFolders);

      const savePromises = siblings.map((sib) => SaveFolder(activeProjectId, sib as any));
      await Promise.all(savePromises);
    }

    if (validRequestIds.length > 0) {
      const siblings = requests
        .filter((r) => (r.folderId || (r as any).folder_id || undefined) === (targetFolderId || undefined) && !validRequestIds.includes(r.id))
        .sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));

      const insertIdx = Math.max(0, Math.min(targetIndex, siblings.length));
      const movedRequests = validRequestIds
        .map((id) => requests.find((r) => r.id === id)!)
        .filter(Boolean)
        .map((r) => ({
          ...r,
          folderId: targetFolderId || undefined,
          folder_id: effectiveTargetParentId,
          project_id: activeProjectId,
          protocol: r.protocol || (r as any).type || 'rest',
          type: r.protocol || (r as any).type || 'rest',
        }));

      siblings.splice(insertIdx, 0, ...movedRequests);
      siblings.forEach((r, idx) => {
        r.sort = idx;
        r.folderId = targetFolderId || undefined;
        r.folder_id = effectiveTargetParentId;
      });

      const unaffected = requests.filter((r) => !siblings.some((s) => s.id === r.id));
      const nextRequests = [...unaffected, ...siblings];
      setRequests(nextRequests);

      const savePromises = siblings.map((sib) => {
        const updated = {
          ...sib,
          protocol: sib.protocol || (sib as any).type || 'rest',
          type: sib.protocol || (sib as any).type || 'rest',
        };
        if (draftRequests[sib.id]) {
          setDraftRequests((prev) => ({
            ...prev,
            [sib.id]: {
              ...prev[sib.id],
              folder_id: targetFolderId || undefined,
              folderId: targetFolderId || undefined,
            },
          }));
        }
        setPristineSnapshot(sib.id, updated as any);
        const payload = buildSaveRequestPayload(updated, activeProjectId);
        return SaveRequest(activeProjectId, payload as any);
      });
      const totalMoved = validFolderIds.length + validRequestIds.length;
      showToast(totalMoved === 1 ? 'Item reordered' : `${totalMoved} items moved & reordered`, 'success');
      Promise.all(savePromises).catch((err: any) => {
        showToast(err?.message || 'Failed to save reordered items', 'error');
      });
    } else {
      const totalMoved = validFolderIds.length + validRequestIds.length;
      showToast(totalMoved === 1 ? 'Item reordered' : `${totalMoved} items moved & reordered`, 'success');
    }
  }, [folders, requests, activeProjectId, draftRequests, setFolders, setRequests, setDraftRequests, setPristineSnapshot, showToast]);

  return {
    handleNewFolder,
    handleCreateNewRequest,
    handleDuplicateRequest,
    handleDuplicateFolder,
    handleBatchDuplicate,
    handleBatchMove,
    handleMoveItem,
  };
}
