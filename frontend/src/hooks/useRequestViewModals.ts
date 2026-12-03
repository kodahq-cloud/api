import React, { useState } from 'react';
import { ApiFolder, ApiRequestItem, Environment, VariableHoverState } from '../types/request';
import { generateUUID } from '../utils/uuid';
import { DeleteFolder, DeleteRequest, SaveRequest } from '../../bindings/github.com/kodahq-cloud/api/app';
import { buildSaveRequestPayload } from '../pages/RequestView';
import { UnsavedClosingTabState } from '../components/request_view/RequestViewModals';

interface UseRequestViewModalsOptions {
  activeProjectId: string;
  folders: ApiFolder[];
  setFolders: React.Dispatch<React.SetStateAction<ApiFolder[]>>;
  requests: ApiRequestItem[];
  setRequests: React.Dispatch<React.SetStateAction<ApiRequestItem[]>>;
  draftRequests: Record<string, ApiRequestItem>;
  setDraftRequests: React.Dispatch<React.SetStateAction<Record<string, ApiRequestItem>>>;
  openTabs: string[];
  setOpenTabs: React.Dispatch<React.SetStateAction<string[]>>;
  activeRequestId: string;
  setActiveRequestId: (id: string) => void;
  setSelectedItemIds: React.Dispatch<React.SetStateAction<string[]>>;
  setPristineSnapshot: (id: string, req: any) => void;
  getPristineRequest: (id: string) => ApiRequestItem | undefined;
  closeTabsDirectly: (closingIds: string[], revertToPristine?: boolean, targetRemainingTabId?: string) => void;
  showToast: (msg: string, type: 'success' | 'error' | 'info') => void;
}

export function useRequestViewModals({
  activeProjectId,
  folders,
  setFolders,
  requests,
  setRequests,
  draftRequests,
  setDraftRequests,
  openTabs,
  setOpenTabs,
  activeRequestId,
  setActiveRequestId,
  setSelectedItemIds,
  setPristineSnapshot,
  getPristineRequest,
  closeTabsDirectly,
  showToast,
}: UseRequestViewModalsOptions) {
  // Modal visibility states
  const [showEnvModal, setShowEnvModal] = useState(false);
  const [showCookieJarModal, setShowCookieJarModal] = useState(false);
  const [showEditProjectModal, setShowEditProjectModal] = useState(false);
  const [inlineRenameTarget, setInlineRenameTarget] = useState<{ id: string; name: string; type: 'folder' | 'request' } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string; type: 'folder' | 'request'; ids?: string[] } | null>(null);
  const [saveTargetReq, setSaveTargetReq] = useState<ApiRequestItem | null>(null);
  const [unsavedClosingTab, setUnsavedClosingTab] = useState<UnsavedClosingTabState | null>(null);
  const [isImportPostmanOpen, setIsImportPostmanOpen] = useState(false);
  const [isImportCurlOpen, setIsImportCurlOpen] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);

  const collectDescendantFolderIds = (rootFolderIds: string[]): Set<string> => {
    const result = new Set<string>(rootFolderIds);
    let added = true;
    while (added) {
      added = false;
      for (const f of folders) {
        const pid = f.parentId || f.parent_id;
        if (pid && result.has(pid) && !result.has(f.id)) {
          result.add(f.id);
          added = true;
        }
      }
    }
    return result;
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;

    if (deleteTarget.ids && deleteTarget.ids.length > 0) {
      const idsToDelete = [...deleteTarget.ids];
      const selectedFolderIds = idsToDelete.filter((id) => folders.some((f) => f.id === id));
      const allFolderIdsToDelete = collectDescendantFolderIds(selectedFolderIds);
      const allRequestIdsToDelete = new Set<string>(
        requests
          .filter((r) => idsToDelete.includes(r.id) || allFolderIdsToDelete.has(r.folder_id || r.folderId || ''))
          .map((r) => r.id)
      );

      // Optimistic UI updates
      setFolders((prev) => prev.filter((f) => !allFolderIdsToDelete.has(f.id)));
      setRequests((prev) => prev.filter((r) => !allRequestIdsToDelete.has(r.id)));
      setOpenTabs((prev) => prev.filter((id) => !allRequestIdsToDelete.has(id)));
      if (allRequestIdsToDelete.has(activeRequestId)) setActiveRequestId('');
      setSelectedItemIds([]);
      setDeleteTarget(null);
      showToast('Deleted successfully', 'success');

      // Async background deletion
      Promise.all(
        idsToDelete.map((id) => {
          const isFolder = folders.some((f) => f.id === id);
          return isFolder ? DeleteFolder(activeProjectId, id) : DeleteRequest(activeProjectId, id);
        })
      ).catch((err: any) => {
        showToast(err?.message || 'Failed to complete deletion', 'error');
      });
    } else if (deleteTarget.type === 'folder') {
      const targetId = deleteTarget.id;
      const allFolderIdsToDelete = collectDescendantFolderIds([targetId]);
      const allRequestIdsToDelete = new Set<string>(
        requests
          .filter((r) => allFolderIdsToDelete.has(r.folder_id || r.folderId || ''))
          .map((r) => r.id)
      );

      // Optimistic UI updates
      setFolders((prev) => prev.filter((f) => !allFolderIdsToDelete.has(f.id)));
      setRequests((prev) => prev.filter((r) => !allRequestIdsToDelete.has(r.id)));
      setOpenTabs((prev) => prev.filter((id) => !allRequestIdsToDelete.has(id)));
      if (allRequestIdsToDelete.has(activeRequestId)) setActiveRequestId('');
      setDeleteTarget(null);
      showToast('Deleted successfully', 'success');

      DeleteFolder(activeProjectId, targetId).catch((err: any) => {
        showToast(err?.message || 'Failed to delete folder', 'error');
      });
    } else {
      const targetId = deleteTarget.id;
      // Optimistic UI updates
      setRequests((prev) => prev.filter((r) => r.id !== targetId));
      setOpenTabs((prev) => prev.filter((id) => id !== targetId));
      if (activeRequestId === targetId) setActiveRequestId('');
      setDeleteTarget(null);
      showToast('Deleted successfully', 'success');

      DeleteRequest(activeProjectId, targetId).catch((err: any) => {
        showToast(err?.message || 'Failed to delete request', 'error');
      });
    }
  };

  const handleSaveTargetConfirm = async (name: string, folderId?: string) => {
    if (!saveTargetReq) return;
    const permId = generateUUID();
    const permanentReq: ApiRequestItem = {
      ...saveTargetReq,
      id: permId,
      name,
      folder_id: folderId || undefined,
      folderId: folderId || undefined,
      project_id: activeProjectId,
      isDraft: false,
      protocol: saveTargetReq.protocol || 'rest',
      type: saveTargetReq.protocol || (saveTargetReq as any).type || 'rest',
    };
    const payload = buildSaveRequestPayload(permanentReq, activeProjectId);
    await SaveRequest(activeProjectId, payload as any);
    setPristineSnapshot(permId, permanentReq as any);

    const nextDrafts = { ...draftRequests };
    delete nextDrafts[saveTargetReq.id];
    setDraftRequests(nextDrafts);

    setRequests((prev) => [...prev, permanentReq]);
    setOpenTabs((prev) => prev.map((id) => (id === saveTargetReq.id ? permId : id)));
    setActiveRequestId(permId);

    setSaveTargetReq(null);
    showToast('Request saved to collection', 'success');
  };

  const handleUnsavedDiscard = () => {
    if (!unsavedClosingTab) return;
    const { closingTabIds, dirtyTabIds, targetTabId } = unsavedClosingTab;
    const currentTabId = dirtyTabIds[0];
    const pristine = getPristineRequest(currentTabId);
    if (pristine) {
      setRequests((prev) => prev.map((r) => (r.id === currentTabId ? pristine : r)));
    }

    const remainingDirty = dirtyTabIds.slice(1);
    if (remainingDirty.length > 0) {
      const nextReq = draftRequests[remainingDirty[0]] || requests.find((r) => r.id === remainingDirty[0]);
      setUnsavedClosingTab({
        ...unsavedClosingTab,
        dirtyTabIds: remainingDirty,
        name: nextReq?.name || 'Untitled Request',
      });
    } else {
      setUnsavedClosingTab(null);
      closeTabsDirectly(closingTabIds, false, targetTabId);
      showToast('Tabs closed', 'info');
    }
  };

  const handleUnsavedSave = async () => {
    if (!unsavedClosingTab) return;
    const { closingTabIds, dirtyTabIds, targetTabId, mode } = unsavedClosingTab;
    const currentTabId = dirtyTabIds[0];
    const targetReq = draftRequests[currentTabId] || requests.find((r) => r.id === currentTabId);

    if (targetReq) {
      if (targetReq.isDraft && mode === 'single') {
        setUnsavedClosingTab(null);
        setSaveTargetReq(targetReq);
        return;
      }
      try {
        if (!targetReq.isDraft) {
          const payload = buildSaveRequestPayload(targetReq, activeProjectId);
          await SaveRequest(activeProjectId, payload as any);
          setPristineSnapshot(targetReq.id, targetReq as any);
        }
      } catch (err: any) {
        showToast(err?.message || 'Failed to save request', 'error');
      }
    }

    const remainingDirty = dirtyTabIds.slice(1);
    if (remainingDirty.length > 0) {
      const nextReq = draftRequests[remainingDirty[0]] || requests.find((r) => r.id === remainingDirty[0]);
      setUnsavedClosingTab({
        ...unsavedClosingTab,
        dirtyTabIds: remainingDirty,
        name: nextReq?.name || 'Untitled Request',
      });
    } else {
      setUnsavedClosingTab(null);
      closeTabsDirectly(closingTabIds, false, targetTabId);
      showToast('Saved and closed', 'success');
    }
  };

  const handleUnsavedDiscardAll = () => {
    if (!unsavedClosingTab) return;
    const { closingTabIds, targetTabId } = unsavedClosingTab;
    setUnsavedClosingTab(null);
    closeTabsDirectly(closingTabIds, true, targetTabId);
    showToast('All changes discarded', 'info');
  };

  const handleUnsavedSaveAll = async () => {
    if (!unsavedClosingTab) return;
    const { closingTabIds, dirtyTabIds, targetTabId } = unsavedClosingTab;
    setUnsavedClosingTab(null);

    try {
      for (const id of dirtyTabIds) {
        const req = draftRequests[id] || requests.find((r) => r.id === id);
        if (req && !req.isDraft) {
          const payload = buildSaveRequestPayload(req, activeProjectId);
          await SaveRequest(activeProjectId, payload as any);
          setPristineSnapshot(req.id, req as any);
        }
      }
      closeTabsDirectly(closingTabIds, false, targetTabId);
      showToast('All requests saved and closed', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to save requests', 'error');
    }
  };

  return {
    showEnvModal,
    setShowEnvModal,
    showCookieJarModal,
    setShowCookieJarModal,
    showEditProjectModal,
    setShowEditProjectModal,
    inlineRenameTarget,
    setInlineRenameTarget,
    deleteTarget,
    setDeleteTarget,
    saveTargetReq,
    setSaveTargetReq,
    unsavedClosingTab,
    setUnsavedClosingTab,
    isImportPostmanOpen,
    setIsImportPostmanOpen,
    isImportCurlOpen,
    setIsImportCurlOpen,
    isExportModalOpen,
    setIsExportModalOpen,
    handleConfirmDelete,
    handleSaveTargetConfirm,
    handleUnsavedDiscard,
    handleUnsavedSave,
    handleUnsavedDiscardAll,
    handleUnsavedSaveAll,
  };
}
