import { createPortal } from 'react-dom';
import { toKaScript } from '../utils/scriptPrefix';
import { normalizeMockResponses, isMockable } from '../utils/mockResponses';
import { MockResponsesModal } from '../components/request_view/MockResponsesModal';
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useUserStore } from '../stores/userStore';
import {
  GetFolders,
  SaveFolder,
  GetRequests,
  SaveRequest,
  BatchImportCollection,
  GetEnvironments,
  SaveEnvironment,
  GetRequestHistories,
  ClearRequestHistories,
  DeleteRequestHistory,
} from '../../bindings/github.com/kodahq-cloud/api/app';
import { EventsOn } from '../lib/wails';
import { LocalWorkspace, LocalProject } from '../types/workspace';
import {
  ApiFolder,
  ApiRequestItem,
  Environment,
  CookieItem,
  ApiResponseState,
  VariableHoverState,
  HttpMethod,
  RailTabType,
  RequestProtocol,
  HistoryItem, MockResponse } from '../types/request';
import { generateUUID } from '../utils/uuid';
import { mergeImportedEnvironments } from '../utils/importConflict';
import { getProjectCookiesStorageKey } from '../utils/cookies';
import { useToast } from '../components/Toast';
import { useI18n } from '../utils/i18n';
import { useWorkspaceAccess } from '../contexts/WorkspaceAccess';
import { useRequestStore } from '../stores/requestStore';
import { TestExecutionOutput } from '../utils/testRunner';

// Modular Subcomponents & Modals
import { ActivityRail } from '../components/request_view/ActivityRail';
import { RequestSidebar } from '../components/request_view/RequestSidebar';
import { HistoryRailPanel } from '../components/request_view/HistoryRailPanel';
import { ActivityRailPanel } from '../components/request_view/ActivityRailPanel';
import { ImportExportRailPanel } from '../components/request_view/ImportExportRailPanel';
import { RequestTabBar } from '../components/request_view/RequestTabBar';
import { RequestBuilderPane, RequestSubtabType } from '../components/request_view/RequestBuilderPane';
import { FindReplaceBar } from '../components/request_view/FindReplaceBar';
import {
  FindMatch,
  isPrimaryShortcutModifier,
  replaceSelectedMatchesInRequest,
} from '../utils/findReplace';
import { ResponsePane } from '../components/request_view/ResponsePane';
import { PaneSplitter } from '../components/request_view/PaneSplitter';
import { WebSocketPane } from '../components/request_view/WebSocketPane';
import { GrpcPane } from '../components/request_view/GrpcPane';
import { SsePane } from '../components/request_view/SsePane';
import { SocketIOPane } from '../components/request_view/SocketIOPane';
import { MqttPane } from '../components/request_view/MqttPane';
import { CollectionRunnerModal } from '../components/request_view/CollectionRunnerModal';
import { MonitorsModal } from '../components/request_view/MonitorsModal';
import { RequestViewModals } from '../components/request_view/RequestViewModals';
import { ImportTargetOption } from '../components/request_view/FolderPickerModal';

// Custom Hooks
import { useRequestExecution } from '../hooks/useRequestExecution';
import { useSidebarTreeActions } from '../hooks/useSidebarTreeActions';
import { useRequestViewModals } from '../hooks/useRequestViewModals';

export interface RequestViewProps {
  currentWorkspace?: LocalWorkspace;
  projects?: LocalProject[];
  activeProjectId?: string;
  onSelectProject?: (projectId: string) => void;
  onBack?: () => void;
  onOpenSettings?: () => void;
  onOpenScriptHelp?: () => void;
  onRenameProject?: (projectId: string, newName: string, newDescription?: string) => Promise<void>;
}

const getUserKeyPrefix = () => {
  const userId = useUserStore.getState().user?.id;
  return userId ? `${userId}_` : '';
};

const getRequestTabsStorageKey = (projId?: string) => `koda_api_open_tabs_${getUserKeyPrefix()}${projId || 'default'}`;
const getActiveRequestStorageKey = (projId?: string) => `koda_api_active_req_${getUserKeyPrefix()}${projId || 'default'}`;
const getDraftRequestsStorageKey = (projId?: string) => `koda_api_draft_requests_${getUserKeyPrefix()}${projId || 'default'}`;

export const buildSaveRequestPayload = (req: ApiRequestItem, projectId?: string): any => {
  const configObj = {
    protocol: req.protocol || (req as any).type || 'rest',
    method: req.method || 'GET',
    url: req.url || '',
    params: req.params || [],
    pathParams: req.pathParams || [],
    headers: req.headers || [],
    authType: req.authType || req.auth?.type || 'none',
    authData: req.authData || {},
    auth: req.auth || { type: req.authType || 'none' },
    bodyType: req.body?.type || req.bodyType || 'none',
    bodyContent: req.body?.json || req.body?.raw || req.bodyContent || '',
    body: req.body || {
      type: req.bodyType || 'none',
      raw: req.bodyContent || '',
      json: req.bodyType === 'json' ? (req.bodyContent || '') : undefined,
    },
    preRequestScript: toKaScript(req.preRequestScript),
    testScript: toKaScript(req.testScript),
    ...(req.mockResponses && req.mockResponses.length > 0
      ? { mockResponses: normalizeMockResponses(req.mockResponses) }
      : {}),
    ...(req.socketioConfig ? { socketioConfig: req.socketioConfig } : {}),
    ...(req.mqttConfig ? { mqttConfig: req.mqttConfig } : {}),
  };

  return {
    id: req.id,
    folder_id: req.folder_id || req.folderId || '',
    project_id: projectId || req.project_id || '',
    name: req.name || 'Untitled Request',
    type: req.protocol || (req as any).type || 'rest',
    config: JSON.stringify(configObj),
    sort: req.sort || 0,
  };
};

export const RequestView: React.FC<RequestViewProps> = ({
  currentWorkspace,
  projects = [],
  activeProjectId = '',
  onSelectProject,
  onBack,
  onOpenSettings,
  onOpenScriptHelp,
  onRenameProject,
}) => {
  const { t } = useI18n();
  const { showToast } = useToast();
  const { readOnly } = useWorkspaceAccess();
  // Returns true (and tells the user) when the workspace is read-only because its subscription ended.
  const blockIfReadOnly = (): boolean => {
    if (!readOnly) return false;
    showToast(t('workspace.readOnlyToast', 'This workspace is read-only because its subscription has ended.'), 'error');
    return true;
  };
  const guardWrite = <A extends unknown[], R>(fn: (...args: A) => R) => (...args: A): R | undefined => {
    if (blockIfReadOnly()) return undefined;
    return fn(...args);
  };
  const currentProject = projects.find((p) => p.id === activeProjectId);

  // Activity Rail State (request, history, import)
  const [activeRailTab, setActiveRailTab] = useState<RailTabType>('request');
  const [topbarSlot, setTopbarSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setTopbarSlot(document.getElementById('topbar-request-tools'));
  }, []);

  // Collections & Environments State
  const [folders, setFolders] = useState<ApiFolder[]>([]);
  const [requests, setRequests] = useState<ApiRequestItem[]>([]);
  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [runnerState, setRunnerState] = useState<{ isOpen: boolean; folderId?: string | null }>({ isOpen: false });
  const [activeEnvironmentId, setActiveEnvironmentId] = useState<string>('');
  const [historyList, setHistoryList] = useState<HistoryItem[]>([]);

  // Layout Splitter State (Default to vertical: Request on top, Response at bottom)
  const [layout, setLayout] = useState<'horizontal' | 'vertical'>(() => {
    const key = `koda_api_request_layout_${getUserKeyPrefix()}`.replace(/_$/, '');
    return (localStorage.getItem(key) as 'horizontal' | 'vertical') || 'vertical';
  });
  const [splitRatio, setSplitRatio] = useState<number>(() => {
    const layoutKey = `koda_api_request_layout_${getUserKeyPrefix()}`.replace(/_$/, '');
    const currentLayout = (localStorage.getItem(layoutKey) as 'horizontal' | 'vertical') || 'vertical';
    const ratioKey =
      (currentLayout === 'horizontal' ? 'koda_api_split_ratio_h' : 'koda_api_split_ratio_v') +
      (getUserKeyPrefix() ? `_${getUserKeyPrefix().slice(0, -1)}` : '');
    return Number(localStorage.getItem(ratioKey)) || 50;
  });
  const [isDraggingSplitter, setIsDraggingSplitter] = useState(false);

  // Sidebar Resizing & Collapse State
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    const key = `koda_api_sidebar_width_${getUserKeyPrefix()}`.replace(/_$/, '');
    const saved = Number(localStorage.getItem(key));
    if (saved && saved >= 10 && saved <= 60) return saved;
    return 22;
  });
  const [isDraggingSidebar, setIsDraggingSidebar] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    const key = `koda_api_sidebar_collapsed_${getUserKeyPrefix()}`.replace(/_$/, '');
    return localStorage.getItem(key) === 'true';
  });

  const handleToggleSidebar = () => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      const key = `koda_api_sidebar_collapsed_${getUserKeyPrefix()}`.replace(/_$/, '');
      localStorage.setItem(key, String(next));
      return next;
    });
  };

  // Tabs & Active Selection State
  const [openTabs, setOpenTabs] = useState<string[]>([]);
  const [activeRequestId, setActiveRequestId] = useState<string>('');
  const [draftRequests, setDraftRequests] = useState<Record<string, ApiRequestItem>>({});
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const loadedProjectIdRef = useRef<string | null>(null);
  const [activeBuilderSubtab, setActiveBuilderSubtab] = useState<RequestSubtabType>('params');
  const [findReplaceOpen, setFindReplaceOpen] = useState(false);
  const [findReplaceShowReplace, setFindReplaceShowReplace] = useState(false);

  // Variable Hover Popup State
  const [hoverVar, setHoverVar] = useState<VariableHoverState | null>(null);
  const hoverTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelHoverClose = useCallback(() => {
    if (hoverTimeoutRef.current) {
      clearTimeout(hoverTimeoutRef.current);
      hoverTimeoutRef.current = null;
    }
  }, []);

  const scheduleHoverClose = useCallback((delay = 250) => {
    cancelHoverClose();
    hoverTimeoutRef.current = setTimeout(() => setHoverVar(null), delay);
  }, [cancelHoverClose]);

  const handleHoverVar = useCallback((val: VariableHoverState | null) => {
    if (val) {
      cancelHoverClose();
      setHoverVar(val);
    } else {
      scheduleHoverClose(250);
    }
  }, [cancelHoverClose, scheduleHoverClose]);

  useEffect(() => {
    return () => {
      if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
    };
  }, []);

  // Cookie Jar State
  const [projectCookies, setProjectCookies] = useState<CookieItem[]>([]);

  // Pristine snapshot tracking from Zustand store
  const {
    setPristineSnapshot,
    isRequestDirty,
    getPristineRequest,
    untouchedTabId,
    setUntouchedTab,
    clearUntouchedTab,
  } = useRequestStore();

  const checkIsRequestDirty = useCallback(
    (id: string): boolean => {
      const current = draftRequests[id] || requests.find((r) => r.id === id);
      if (!current) return false;
      if (current.isDraft) return true;
      if (typeof isRequestDirty === 'function') {
        return isRequestDirty(current as any);
      }
      return false;
    },
    [draftRequests, requests, isRequestDirty]
  );

  // Load project cookies
  useEffect(() => {
    try {
      const primaryKey = getProjectCookiesStorageKey(activeProjectId);
      const defaultKey = getProjectCookiesStorageKey('default');
      let stored = localStorage.getItem(primaryKey);
      if (!stored || stored === '[]') stored = localStorage.getItem(defaultKey);
      if (stored) setProjectCookies(JSON.parse(stored));
    } catch (e) {
      console.warn('Failed to load cookies from storage:', e);
    }
  }, [activeProjectId]);

  const saveCookies = useCallback((updated: CookieItem[]) => {
    setProjectCookies(updated);
    try {
      const primaryKey = getProjectCookiesStorageKey(activeProjectId);
      localStorage.setItem(primaryKey, JSON.stringify(updated));
    } catch (e) {
      console.warn('Failed to save cookies to storage:', e);
    }
  }, [activeProjectId]);

  // Load project data from SQLite
  useEffect(() => {
    if (!activeProjectId) return;

    let isMounted = true;
    const loadData = async (isSilent = false) => {
      try {
        if (!isSilent) {
          loadedProjectIdRef.current = null;
        }
        const [fRes, rRes, eRes] = await Promise.all([
          GetFolders(activeProjectId),
          GetRequests(activeProjectId),
          GetEnvironments(activeProjectId),
        ]);

        if (!isMounted) return;

        const loadedFolders: ApiFolder[] = Array.isArray(fRes)
          ? fRes.map((f: any) => ({
            id: f.id,
            name: f.name,
            project_id: f.project_id || activeProjectId,
            parentId: f.parentId || f.parent_id,
            sort: f.sort || 0,
          }))
          : [];

        const loadedRequests: ApiRequestItem[] = Array.isArray(rRes)
          ? rRes.map((r: any) => {
            let configObj: any = {};
            if (r.config) {
              try { configObj = JSON.parse(r.config); } catch { }
            }
            return {
              id: r.id,
              name: r.name,
              protocol: r.type || configObj.protocol || 'rest',
              type: r.type || configObj.protocol || 'rest',
              method: configObj.method || 'GET',
              url: configObj.url || '',
              folder_id: r.folder_id || r.folderId,
              folderId: r.folder_id || r.folderId,
              project_id: r.project_id || activeProjectId,
              params: configObj.params || [],
              pathParams: configObj.pathParams || [],
              headers: configObj.headers || [],
              authType: configObj.authType || configObj.auth?.type || 'none',
              authData: configObj.authData || {},
              auth: configObj.auth || { type: configObj.authType || 'none' },
              bodyType: configObj.body?.type || configObj.bodyType || 'none',
              bodyContent: configObj.body?.json || configObj.body?.raw || configObj.bodyContent || '',
              body: configObj.body || {
                type: configObj.bodyType || 'none',
                raw: configObj.bodyContent || '',
                json: configObj.bodyType === 'json' ? (configObj.bodyContent || '') : undefined,
              },
              preRequestScript: toKaScript(configObj.preRequestScript),
              testScript: toKaScript(configObj.testScript),
              mockResponses: normalizeMockResponses(configObj.mockResponses),
              sort: r.sort || 0,
              isDraft: false,
            };
          })
          : [];

        const loadedEnvs: Environment[] = Array.isArray(eRes)
          ? eRes.map((env: any) => ({
            id: env.id,
            name: env.name,
            color: env.color || '#3b82f6',
            variables: (env.variables || env.values || []).map((v: any) => ({
              id: v.id || generateUUID(),
              key: v.key || v.name || '',
              value: v.value || '',
              enabled: v.enabled !== false,
            })),
          }))
          : [];

        setFolders(loadedFolders);
        setRequests(loadedRequests);
        setEnvironments(loadedEnvs);
        if (loadedEnvs.length > 0) {
          setActiveEnvironmentId((prev) => prev || loadedEnvs[0].id);
        }

        // Load local request histories from SQLite
        if (typeof GetRequestHistories === 'function' && activeProjectId) {
          try {
            const hist = await GetRequestHistories(activeProjectId, 50);
            if (Array.isArray(hist)) {
              setHistoryList(
                hist.map((h: any) => ({
                  id: h.id,
                  projectId: h.project_id,
                  workspaceId: h.workspace_id,
                  requestId: h.request_id,
                  name: h.name || 'Request',
                  method: h.method || 'GET',
                  url: h.url || '',
                  status: h.status || 0,
                  statusText: h.status_text || '',
                  timeMs: h.time_ms || 0,
                  sizeBytes: h.size_bytes || 0,
                  requestData: h.request_data || '',
                  responseData: h.response_data || '',
                  timestamp: h.created_at ? new Date(h.created_at).toLocaleTimeString() : new Date().toLocaleTimeString(),
                  createdAt: h.created_at,
                }))
              );
            }
          } catch (histErr) {
            console.warn('Could not load request histories from SQLite:', histErr);
          }
        }

        loadedRequests.forEach((req) => {
          setPristineSnapshot(req.id, req as any);
        });

        if (!isSilent) {
          const savedTabs = localStorage.getItem(getRequestTabsStorageKey(activeProjectId));
          const savedActive = localStorage.getItem(getActiveRequestStorageKey(activeProjectId));
          const savedDrafts = localStorage.getItem(getDraftRequestsStorageKey(activeProjectId));

          let parsedDrafts: Record<string, ApiRequestItem> = {};
          if (savedDrafts) {
            try { parsedDrafts = JSON.parse(savedDrafts); } catch { }
            setDraftRequests(parsedDrafts);
          }

          let tabs: string[] = [];
          if (savedTabs) {
            try { tabs = JSON.parse(savedTabs); } catch { }
          }

          const validTabs = tabs.filter((id) => loadedRequests.some((r) => r.id === id) || parsedDrafts[id]);
          if (validTabs.length === 0 && loadedRequests.length > 0) {
            validTabs.push(loadedRequests[0].id);
          }

          setOpenTabs(validTabs);
          if (savedActive && validTabs.includes(savedActive)) {
            setActiveRequestId(savedActive);
          } else {
            setActiveRequestId(validTabs[0] || '');
          }
          loadedProjectIdRef.current = activeProjectId;
        }
      } catch (err) {
        console.error('Failed to load project request data:', err);
        if (!isSilent) {
          showToast('Failed to load project data', 'error');
        }
      }
    };

    loadData();

    // Listen for background updates for this project
    let unsubscribe: (() => void) | undefined;
    try {
      if (typeof EventsOn === 'function') {
        unsubscribe = EventsOn(`project:updated:${activeProjectId}`, () => {
          if (isMounted) {
            loadData(true);
          }
        });
      }
    } catch { }

    return () => {
      isMounted = false;
      if (unsubscribe) {
        unsubscribe();
      }
    };
  }, [activeProjectId]);

  useEffect(() => {
    if (!activeProjectId || loadedProjectIdRef.current !== activeProjectId) return;
    localStorage.setItem(getRequestTabsStorageKey(activeProjectId), JSON.stringify(openTabs));
  }, [openTabs, activeProjectId]);

  useEffect(() => {
    if (!activeProjectId || !activeRequestId || loadedProjectIdRef.current !== activeProjectId) return;
    localStorage.setItem(getActiveRequestStorageKey(activeProjectId), activeRequestId);
  }, [activeRequestId, activeProjectId]);

  useEffect(() => {
    if (!activeProjectId || loadedProjectIdRef.current !== activeProjectId) return;
    localStorage.setItem(getDraftRequestsStorageKey(activeProjectId), JSON.stringify(draftRequests));
  }, [draftRequests, activeProjectId]);

  // Active request entity
  const currentRequest = useMemo(() => {
    if (!activeRequestId) return null;
    if (draftRequests[activeRequestId]) return draftRequests[activeRequestId];
    return requests.find((r) => r.id === activeRequestId) || null;
  }, [activeRequestId, draftRequests, requests]);

  // Active Environment object
  const activeEnvironment = useMemo(() => {
    if (activeEnvironmentId) {
      return environments.find((e) => e.id === activeEnvironmentId) || null;
    }
    return environments.length > 0 ? environments[0] : null;
  }, [environments, activeEnvironmentId]);

  // HTTP Request Execution Hook
  const {
    response,
    setResponse,
    isLoading,
    testExecution,
    setTestExecution,
    substituteVariables,
    handleSend: rawHandleSend,
    handleCancel,
  } = useRequestExecution({
    currentRequest,
    activeEnvironment,
    activeProjectId,
    currentWorkspaceId: currentWorkspace?.id,
    projectCookies,
    saveCookies,
    setEnvironments,
    setHistoryList,
    showToast,
  });
  const handleSend = guardWrite(rawHandleSend);

  // Sidebar Tree & Drag Actions Hook
  const {
    handleNewFolder: rawHandleNewFolder,
    handleCreateNewRequest: rawHandleCreateNewRequest,
    handleDuplicateRequest: rawHandleDuplicateRequest,
    handleDuplicateFolder: rawHandleDuplicateFolder,
    handleBatchDuplicate: rawHandleBatchDuplicate,
    handleBatchMove: rawHandleBatchMove,
    handleMoveItem: rawHandleMoveItem,
  } = useSidebarTreeActions({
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
  });
  const handleNewFolder = guardWrite(rawHandleNewFolder);
  const handleCreateNewRequest = guardWrite(rawHandleCreateNewRequest);
  const handleDuplicateRequest = guardWrite(rawHandleDuplicateRequest);
  const handleDuplicateFolder = guardWrite(rawHandleDuplicateFolder);
  const handleBatchDuplicate = guardWrite(rawHandleBatchDuplicate);
  const handleBatchMove = guardWrite(rawHandleBatchMove);
  const handleMoveItem = guardWrite(rawHandleMoveItem);

  // Close tabs directly
  const closeTabsDirectly = useCallback(
    (closingIds: string[], revertToPristine = false, targetRemainingTabId?: string) => {
      if (revertToPristine) {
        closingIds.forEach((tabId) => {
          const pristine = getPristineRequest(tabId);
          if (pristine) {
            setRequests((prev) => prev.map((r) => (r.id === tabId ? pristine : r)));
          }
        });
      }

      closingIds.forEach((id) => clearUntouchedTab(id));

      const nextDrafts = { ...draftRequests };
      closingIds.forEach((tabId) => {
        delete nextDrafts[tabId];
      });
      setDraftRequests(nextDrafts);

      let newTabs: string[];
      if (targetRemainingTabId !== undefined) {
        newTabs = [targetRemainingTabId];
      } else {
        newTabs = openTabs.filter((id) => !closingIds.includes(id));
      }
      setOpenTabs(newTabs);

      if (targetRemainingTabId) {
        setActiveRequestId(targetRemainingTabId);
      } else if (closingIds.includes(activeRequestId)) {
        if (newTabs.length > 0) {
          setActiveRequestId(newTabs[newTabs.length - 1]);
        } else {
          setActiveRequestId('');
        }
      }
    },
    [openTabs, draftRequests, activeRequestId, getPristineRequest, clearUntouchedTab]
  );

  // Modals & Dialog State Hook
  const {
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
  } = useRequestViewModals({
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
  });

  const [isApiDocsOpen, setIsApiDocsOpen] = useState(false);
  const [isMockServerOpen, setIsMockServerOpen] = useState(false);
  const [isMonitorsOpen, setIsMonitorsOpen] = useState(false);
  const [mockEditRequestId, setMockEditRequestId] = useState<string | null>(null);
  const mockEditRequest = useMemo(
    () => (mockEditRequestId ? requests.find((r) => r.id === mockEditRequestId) || null : null),
    [mockEditRequestId, requests]
  );
  // Saves only the mock responses: the stored (pristine) request is the base so unsaved
  // edits in an open tab are not written, and the tab copy gets the new mocks too.
  const handleSaveMocks = useCallback(
    async (requestId: string, mocks: MockResponse[]) => {
      if (blockIfReadOnly()) throw new Error(t('workspace.readOnlyToast', 'This workspace is read-only.'));
      const inMemory = requests.find((r) => r.id === requestId);
      const base = getPristineRequest(requestId) || inMemory;
      if (!base) throw new Error('Request not found');
      const savedReq: ApiRequestItem = { ...base, mockResponses: mocks };
      await SaveRequest(activeProjectId, buildSaveRequestPayload(savedReq, activeProjectId) as any);
      setPristineSnapshot(requestId, savedReq as any);
      setRequests((prev) => prev.map((r) => (r.id === requestId ? { ...r, mockResponses: mocks } : r)));
      setDraftRequests((prev) =>
        prev[requestId] ? { ...prev, [requestId]: { ...prev[requestId], mockResponses: mocks } } : prev
      );
      showToast(
        mocks.length === 0
          ? t('mock.deleted', 'Mock responses deleted')
          : t('mock.saved', 'Mock responses saved'),
        'success'
      );
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [requests, activeProjectId, getPristineRequest, setPristineSnapshot, showToast, t, readOnly]
  );

  // Parse historical execution response snapshot
  const parseHistoryResponse = useCallback((histItem: HistoryItem): { resp: ApiResponseState; testExec: TestExecutionOutput | null } | null => {
    if (!histItem.responseData) return null;
    try {
      const resSnap = JSON.parse(histItem.responseData);
      let isJson = false;
      try {
        JSON.parse(resSnap.body || '');
        isJson = true;
      } catch {
        isJson = false;
      }
      const resp: ApiResponseState = {
        status: resSnap.status || histItem.status || 200,
        statusText: resSnap.status_text || histItem.statusText || 'OK',
        timeMs: resSnap.time_ms || histItem.timeMs || 0,
        sizeBytes: resSnap.size_bytes || histItem.sizeBytes || 0,
        headers: resSnap.headers || {},
        cookies: resSnap.cookies || {},
        body: resSnap.body || '',
        isJson,
      };
      return { resp, testExec: null };
    } catch {
      return null;
    }
  }, []);

  // Sync response dynamically based on latest history of active request (empty if no history)
  useEffect(() => {
    if (!activeRequestId) {
      setResponse(null);
      setTestExecution(null);
      return;
    }
    const latestHist = historyList.find(
      (h) => h.requestId === activeRequestId || (currentRequest && !h.requestId && h.url === currentRequest.url && h.method === currentRequest.method)
    );
    if (latestHist) {
      const parsed = parseHistoryResponse(latestHist);
      if (parsed) {
        setResponse(parsed.resp);
        setTestExecution(parsed.testExec);
        return;
      }
    }
    setResponse(null);
    setTestExecution(null);
  }, [activeRequestId, historyList, currentRequest?.url, currentRequest?.method, parseHistoryResponse, setResponse, setTestExecution]);

  const activeRequestHistory = useMemo(() => {
    if (!activeRequestId) return [];
    return historyList.filter(
      (h) => h.requestId === activeRequestId || (currentRequest && !h.requestId && h.url === currentRequest.url && h.method === currentRequest.method)
    );
  }, [historyList, activeRequestId, currentRequest]);

  const handleClearHistoryForRequest = async (targetRequestId: string) => {
    if (!targetRequestId) return;
    const itemsToDelete = historyList.filter(
      (h) => h.requestId === targetRequestId || (currentRequest && !h.requestId && h.url === currentRequest.url && h.method === currentRequest.method)
    );
    for (const item of itemsToDelete) {
      if (typeof DeleteRequestHistory === 'function') {
        try { await DeleteRequestHistory(item.id); } catch { }
      }
    }
    setHistoryList((prev) => prev.filter((item) => !itemsToDelete.some((del) => del.id === item.id)));
    setResponse(null);
    setTestExecution(null);
    showToast(t('request.historyCleared', 'Request history cleared'), 'success');
  };

  // Update current request
  const handleUpdateRequest = useCallback(
    (updates: Partial<ApiRequestItem>) => {
      if (!activeRequestId || !currentRequest) return;
      const updated: ApiRequestItem = { ...currentRequest, ...updates };

      clearUntouchedTab(activeRequestId);

      if (currentRequest.isDraft || draftRequests[activeRequestId]) {
        setDraftRequests((prev) => ({ ...prev, [activeRequestId]: updated }));
      } else {
        setRequests((prev) => prev.map((r) => (r.id === activeRequestId ? updated : r)));
      }
    },
    [activeRequestId, currentRequest, draftRequests, clearUntouchedTab]
  );

  const handleCloseTab = (tabId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const isDirty = checkIsRequestDirty(tabId);
    if (isDirty) {
      const req = draftRequests[tabId] || requests.find((r) => r.id === tabId);
      setUnsavedClosingTab({
        mode: 'single',
        closingTabIds: [tabId],
        dirtyTabIds: [tabId],
        name: req?.name || 'Untitled Request',
      });
      return;
    }
    closeTabsDirectly([tabId], false);
  };

  const handleCloseOtherTabs = (currentTabId: string) => {
    const otherIds = openTabs.filter((id) => id !== currentTabId);
    const dirtyIds = otherIds.filter((id) => checkIsRequestDirty(id));

    if (dirtyIds.length > 0) {
      const firstDirty = draftRequests[dirtyIds[0]] || requests.find((r) => r.id === dirtyIds[0]);
      setUnsavedClosingTab({
        mode: 'other',
        targetTabId: currentTabId,
        closingTabIds: otherIds,
        dirtyTabIds: dirtyIds,
        name: firstDirty?.name || 'Untitled Request',
      });
      return;
    }
    closeTabsDirectly(otherIds, false, currentTabId);
  };

  const handleCloseAllTabs = () => {
    const dirtyIds = openTabs.filter((id) => checkIsRequestDirty(id));
    if (dirtyIds.length > 0) {
      const firstDirty = draftRequests[dirtyIds[0]] || requests.find((r) => r.id === dirtyIds[0]);
      setUnsavedClosingTab({
        mode: 'all',
        closingTabIds: openTabs,
        dirtyTabIds: dirtyIds,
        name: firstDirty?.name || 'Untitled Request',
      });
      return;
    }
    closeTabsDirectly(openTabs, false);
  };

  const handleNewTab = (protocol: RequestProtocol = 'rest') => {
    if (blockIfReadOnly()) return;
    const draftId = `draft-${generateUUID()}`;
    const newDraft: ApiRequestItem = {
      id: draftId,
      name:
        protocol === 'websocket'
          ? 'New WebSocket Request'
          : protocol === 'sse'
            ? 'New SSE Request'
            : protocol === 'socketio'
              ? 'New Socket.IO Request'
              : protocol === 'mqtt'
                ? 'New MQTT Request'
                : protocol === 'grpc'
              ? 'New gRPC Request'
              : protocol === 'graphql'
                ? 'New GraphQL Request'
                : 'New HTTP Request',
      protocol,
      type: protocol,
      method: protocol === 'rest' || protocol === 'sse' ? 'GET' : protocol === 'graphql' ? 'POST' : (protocol as any),
      url: '',
      project_id: activeProjectId,
      isDraft: true,
      params: [{ id: generateUUID(), key: '', value: '', enabled: true }],
      headers: [{ id: generateUUID(), key: '', value: '', enabled: true }],
      auth: { type: 'none' },
      body:
        protocol === 'graphql'
          ? { type: 'graphql', graphql: { query: '', variables: '' } }
          : { type: 'none' },
    };
    setDraftRequests((prev) => ({ ...prev, [draftId]: newDraft }));
    setOpenTabs((prev) => [...prev, draftId]);
    setActiveRequestId(draftId);
    setUntouchedTab(draftId);
  };

  const handleSaveRequest = async () => {
    if (!currentRequest) return;
    if (blockIfReadOnly()) return;
    if (currentRequest.isDraft) {
      setSaveTargetReq(currentRequest);
      return;
    }
    try {
      const payload = buildSaveRequestPayload(currentRequest, activeProjectId);
      await SaveRequest(activeProjectId, payload as any);
      setPristineSnapshot(currentRequest.id, currentRequest as any);
      setRequests((prev) => prev.map((r) => (r.id === currentRequest.id ? currentRequest : r)));
      showToast('Request saved', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to save request', 'error');
    }
  };

  // Import Postman Handler
  const handleImportPostman = async (
    importedFolders: ApiFolder[],
    importedRequests: ApiRequestItem[],
    collectionName?: string,
    targetOption?: ImportTargetOption,
    importedEnvironments?: Environment[]
  ) => {
    if (!activeProjectId) return;
    try {
      let finalFolders = [...importedFolders];
      let finalRequests = [...importedRequests];

      if (targetOption?.type === 'new_folder') {
        const folderName = targetOption.newFolderName?.trim() || collectionName || 'Imported Collection';
        const newFolderId = generateUUID();
        const wrapperFolder: ApiFolder = {
          id: newFolderId,
          name: folderName,
          project_id: activeProjectId,
          sort: folders.length,
        };

        finalFolders = [
          wrapperFolder,
          ...importedFolders.map((f) => {
            const pid = f.parentId || (f as any).parent_id;
            if (!pid) {
              return { ...f, parentId: newFolderId, parent_id: newFolderId };
            }
            return f;
          }),
        ];

        finalRequests = importedRequests.map((r) => {
          const fid = r.folderId || (r as any).folder_id;
          if (!fid) {
            return { ...r, folderId: newFolderId, folder_id: newFolderId };
          }
          return r;
        });
      } else if (targetOption?.type === 'existing_folder' && targetOption.folderId) {
        const destFolderId = targetOption.folderId;

        finalFolders = importedFolders.map((f) => {
          const pid = f.parentId || (f as any).parent_id;
          if (!pid) {
            return { ...f, parentId: destFolderId, parent_id: destFolderId };
          }
          return f;
        });

        finalRequests = importedRequests.map((r) => {
          const fid = r.folderId || (r as any).folder_id;
          if (!fid) {
            return { ...r, folderId: destFolderId, folder_id: destFolderId };
          }
          return r;
        });
      }

      // 1. Optimistic UI update immediately
      for (const r of finalRequests) {
        setPristineSnapshot(r.id, r as any);
      }
      if (finalFolders.length > 0) {
        setFolders((prev) => {
          const map = new Map(prev.map((f) => [f.id, f]));
          for (const f of finalFolders) {
            map.set(f.id, f);
          }
          return Array.from(map.values());
        });
      }
      if (finalRequests.length > 0) {
        setRequests((prev) => {
          const map = new Map(prev.map((r) => [r.id, r]));
          for (const r of finalRequests) {
            map.set(r.id, r);
          }
          return Array.from(map.values());
        });
      }

      const validImportedEnvs = mergeImportedEnvironments(
        environments,
        (importedEnvironments || []).filter(Boolean),
        activeProjectId
      );
      if (validImportedEnvs.length > 0) {
        setEnvironments((prev) => {
          const map = new Map(prev.map((e) => [e.id, e]));
          for (const e of validImportedEnvs) {
            map.set(e.id, e);
          }
          return Array.from(map.values());
        });
        setActiveEnvironmentId((prev) => prev || validImportedEnvs[0].id);
      }

      if (finalRequests.length > 0) {
        const first = finalRequests[0];
        setOpenTabs((prev) => (prev.includes(first.id) ? prev : [...prev, first.id]));
        setActiveRequestId(first.id);
      }
      const envToastSuffix =
        validImportedEnvs.length > 0 ? ` and ${validImportedEnvs.length} environment(s)` : '';
      if (finalRequests.length === 0 && finalFolders.length === 0 && validImportedEnvs.length === 0) {
        showToast('Import completed (all conflicting requests skipped)', 'info');
      } else {
        showToast(`Imported ${finalRequests.length} requests${envToastSuffix} successfully`, 'success');
      }
      setActiveRailTab('request');

      // 2. Batch persist
      const folderPayloads = finalFolders.map((f) => ({
        id: f.id,
        parent_id: f.parentId || (f as any).parent_id || '',
        name: f.name,
        sort: f.sort ?? 0,
      }));
      const requestPayloads = finalRequests.map((r) => buildSaveRequestPayload(r, activeProjectId));

      if (folderPayloads.length > 0 || requestPayloads.length > 0) {
        if (typeof BatchImportCollection === 'function') {
          await BatchImportCollection(activeProjectId, folderPayloads as any, requestPayloads as any);
        } else {
          // Fallback for test environment without Wails runtime
          await Promise.all([
            ...folderPayloads.map((f) => SaveFolder(activeProjectId, f as any)),
            ...requestPayloads.map((r) => SaveRequest(activeProjectId, r as any)),
          ]);
        }
      }

      if (validImportedEnvs.length > 0 && typeof SaveEnvironment === 'function') {
        await Promise.all(
          validImportedEnvs.map((env) =>
            SaveEnvironment(activeProjectId, {
              id: env.id,
              project_id: activeProjectId,
              name: env.name,
              color: env.color || '#3b82f6',
              values: (env.variables || []).map((v) => ({
                id: v.id,
                env_id: env.id,
                name: v.key,
                value: v.value,
              })),
            } as any)
          )
        );
      }
    } catch (err: any) {
      showToast(err?.message || 'Failed to import collection', 'error');
    }
  };

  // Import cURL Handler
  const handleImportCurlAsNew = async (
    curlReq: ApiRequestItem,
    targetOption?: { type: 'root' | 'existing_folder' | 'new_folder'; folderId?: string; newFolderName?: string }
  ) => {
    if (!activeProjectId) return;
    try {
      let finalFolderId: string | undefined = undefined;

      if (targetOption?.type === 'new_folder') {
        const folderName = targetOption.newFolderName?.trim() || 'Imported cURL';
        const newFolderId = generateUUID();
        const newFolder: ApiFolder = {
          id: newFolderId,
          name: folderName,
          project_id: activeProjectId,
          sort: folders.length,
        };
        await SaveFolder(activeProjectId, newFolder as any);
        setFolders((prev) => [...prev, newFolder]);
        finalFolderId = newFolderId;
      } else if (targetOption?.type === 'existing_folder' && targetOption.folderId) {
        finalFolderId = targetOption.folderId;
      }

      const reqToSave: ApiRequestItem = {
        ...curlReq,
        folder_id: finalFolderId,
        folderId: finalFolderId,
      };

      const payload = buildSaveRequestPayload(reqToSave, activeProjectId);
      await SaveRequest(activeProjectId, payload as any);
      setPristineSnapshot(reqToSave.id, reqToSave as any);
      setRequests((prev) => [...prev, reqToSave]);
      setOpenTabs((prev) => [...prev, reqToSave.id]);
      setActiveRequestId(reqToSave.id);
      showToast('cURL request imported successfully', 'success');
      setActiveRailTab('request');
    } catch (err: any) {
      showToast(err?.message || 'Failed to save cURL request', 'error');
    }
  };

  const handleApplyCurlToCurrent = (curlReq: ApiRequestItem) => {
    if (!currentRequest) return;
    const updated: ApiRequestItem = {
      ...currentRequest,
      method: curlReq.method,
      url: curlReq.url,
      params: curlReq.params,
      pathParams: curlReq.pathParams,
      headers: curlReq.headers,
      authType: curlReq.authType,
      authData: curlReq.authData,
      auth: curlReq.auth,
      bodyType: curlReq.bodyType,
      bodyContent: curlReq.bodyContent,
      body: curlReq.body,
    };
    if (draftRequests[currentRequest.id]) {
      setDraftRequests((prev) => ({ ...prev, [currentRequest.id]: updated }));
    } else {
      setRequests((prev) => prev.map((r) => (r.id === currentRequest.id ? updated : r)));
    }
    showToast('Applied cURL to active request tab', 'success');
    setActiveRailTab('request');
  };

  // Find & Replace Handlers
  const allCombinedRequests = useMemo(() => {
    const map = new Map<string, ApiRequestItem>();
    for (const r of requests) map.set(r.id, r);
    for (const [id, d] of Object.entries(draftRequests)) map.set(id, d);
    return Array.from(map.values());
  }, [requests, draftRequests]);

  const handleSelectFindMatch = useCallback(
    (match: FindMatch) => {
      if (match.requestId !== activeRequestId) {
        setOpenTabs((prev) => (prev.includes(match.requestId) ? prev : [...prev, match.requestId]));
        setActiveRequestId(match.requestId);
      }
      if (match.subTab) {
        setActiveBuilderSubtab(match.subTab);
      }
    },
    [activeRequestId]
  );

  const handleReplaceSelected = useCallback(
    (selectedMatches: FindMatch[], replacementText: string) => {
      if (selectedMatches.length === 0) return;

      const byRequest = new Map<string, FindMatch[]>();
      for (const m of selectedMatches) {
        const list = byRequest.get(m.requestId) || [];
        list.push(m);
        byRequest.set(m.requestId, list);
      }

      let totalCount = 0;

      setDraftRequests((prev) => {
        const next = { ...prev };
        for (const [reqId, reqMatches] of byRequest.entries()) {
          const draft = prev[reqId];
          if (!draft) continue;
          const { updated, count } = replaceSelectedMatchesInRequest(draft, reqMatches, replacementText);
          if (count > 0) {
            next[reqId] = updated;
            totalCount += count;
          }
        }
        return next;
      });

      setRequests((prev) =>
        prev.map((req) => {
          if (draftRequests[req.id]) return req;
          const reqMatches = byRequest.get(req.id);
          if (!reqMatches) return req;
          const { updated, count } = replaceSelectedMatchesInRequest(req, reqMatches, replacementText);
          if (count > 0) {
            clearUntouchedTab(req.id);
            totalCount += count;
            return updated;
          }
          return req;
        })
      );

      if (totalCount > 0) {
        showToast(`Replaced ${totalCount} occurrence${totalCount > 1 ? 's' : ''}`, 'success');
      } else {
        showToast('No matches to replace', 'info');
      }
    },
    [draftRequests, clearUntouchedTab, showToast]
  );

  // Keyboard Shortcuts (Ctrl+Enter, Ctrl+S, Ctrl+D, Ctrl+E, Ctrl/Cmd+F, Ctrl/Cmd+R, Delete)
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      const lowerKey = e.key.toLowerCase();
      if (isPrimaryShortcutModifier(e) && (lowerKey === 'f' || lowerKey === 'r')) {
        e.preventDefault();
        e.stopPropagation();
        setFindReplaceOpen(true);
        setFindReplaceShowReplace(lowerKey === 'r');
        return;
      }

      const isCmdOrCtrl = e.metaKey || e.ctrlKey;

      if (isCmdOrCtrl && e.key === 'Enter') {
        e.preventDefault();
        handleSend();
      } else if (isCmdOrCtrl && lowerKey === 's') {
        e.preventDefault();
        handleSaveRequest();
      } else if (isCmdOrCtrl && lowerKey === 'd') {
        e.preventDefault();
        if (selectedItemIds.length > 1) {
          handleBatchDuplicate();
        } else if (selectedItemIds.length === 1) {
          const targetId = selectedItemIds[0];
          const folder = folders.find((f) => f.id === targetId);
          if (folder) {
            handleDuplicateFolder(folder.id);
          } else {
            handleDuplicateRequest(targetId);
          }
        }
      } else if (isCmdOrCtrl && lowerKey === 'e') {
        e.preventDefault();
        if (selectedItemIds.length === 1) {
          const targetId = selectedItemIds[0];
          const folder = folders.find((f) => f.id === targetId);
          if (folder) setInlineRenameTarget({ id: folder.id, name: folder.name, type: 'folder' });
          else {
            const req = requests.find((r) => r.id === targetId);
            if (req) setInlineRenameTarget({ id: req.id, name: req.name, type: 'request' });
          }
        }
      } else if (e.key === 'Delete' || (e.key === 'Backspace' && isCmdOrCtrl)) {
        const activeTag = (document.activeElement?.tagName || '').toLowerCase();
        if (activeTag === 'input' || activeTag === 'textarea' || (document.activeElement as HTMLElement)?.isContentEditable) {
          return;
        }
        if (selectedItemIds.length > 1) {
          setDeleteTarget({ id: '', name: `${selectedItemIds.length} Items`, type: 'folder', ids: selectedItemIds });
        } else if (selectedItemIds.length === 1) {
          const targetId = selectedItemIds[0];
          const folder = folders.find((f) => f.id === targetId);
          if (folder) setDeleteTarget({ id: folder.id, name: folder.name, type: 'folder' });
          else {
            const req = requests.find((r) => r.id === targetId);
            if (req) setDeleteTarget({ id: req.id, name: req.name, type: 'request' });
          }
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown, true);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown, true);
  }, [
    handleSend,
    handleSaveRequest,
    handleDuplicateFolder,
    handleDuplicateRequest,
    handleBatchDuplicate,
    selectedItemIds,
    folders,
    requests,
    setInlineRenameTarget,
    setDeleteTarget,
  ]);

  // Toggle Layout (Horizontal / Vertical)
  const handleToggleLayout = () => {
    const nextLayout = layout === 'horizontal' ? 'vertical' : 'horizontal';
    setLayout(nextLayout);
    const suffix = getUserKeyPrefix() ? `_${getUserKeyPrefix().slice(0, -1)}` : '';
    localStorage.setItem(`koda_api_request_layout${suffix}`, nextLayout);
    const ratioKey = (nextLayout === 'horizontal' ? 'koda_api_split_ratio_h' : 'koda_api_split_ratio_v') + suffix;
    setSplitRatio(Number(localStorage.getItem(ratioKey)) || 50);
  };

  // Sidebar Drag Resizing (Min 10%, Max 60%)
  const handleStartSidebarDrag = (e: React.MouseEvent) => {
    e.preventDefault();
    setIsDraggingSidebar(true);

    const onMouseMove = (moveEvt: MouseEvent) => {
      const ratio = Math.max(10, Math.min(60, (moveEvt.clientX / window.innerWidth) * 100));
      setSidebarWidth(ratio);
      const suffix = getUserKeyPrefix() ? `_${getUserKeyPrefix().slice(0, -1)}` : '';
      localStorage.setItem(`koda_api_sidebar_width${suffix}`, ratio.toString());
    };

    const onMouseUp = () => {
      setIsDraggingSidebar(false);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  const handleResetSidebarWidth = () => {
    setSidebarWidth(22);
    const suffix = getUserKeyPrefix() ? `_${getUserKeyPrefix().slice(0, -1)}` : '';
    localStorage.setItem(`koda_api_sidebar_width${suffix}`, '22');
  };

  // Splitter Drag Resizing (Horizontal / Vertical)
  const handleStartSplitterDrag = (e: React.MouseEvent) => {
    e.preventDefault();
    setIsDraggingSplitter(true);

    const isH = layout === 'horizontal';
    const startDim = isH ? window.innerWidth : window.innerHeight;

    const onMouseMove = (moveEvt: MouseEvent) => {
      const currentPos = isH ? moveEvt.clientX : moveEvt.clientY;
      const ratio = Math.max(20, Math.min(80, (currentPos / startDim) * 100));
      setSplitRatio(ratio);
      const suffix = getUserKeyPrefix() ? `_${getUserKeyPrefix().slice(0, -1)}` : '';
      localStorage.setItem((isH ? 'koda_api_split_ratio_h' : 'koda_api_split_ratio_v') + suffix, ratio.toString());
    };

    const onMouseUp = () => {
      setIsDraggingSplitter(false);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  const handleResetSplitRatio = () => {
    setSplitRatio(50);
    const suffix = getUserKeyPrefix() ? `_${getUserKeyPrefix().slice(0, -1)}` : '';
    localStorage.setItem((layout === 'horizontal' ? 'koda_api_split_ratio_h' : 'koda_api_split_ratio_v') + suffix, '50');
  };

  // Clear All History
  const handleClearHistory = async () => {
    if (!activeProjectId) return;
    try {
      if (typeof ClearRequestHistories === 'function') {
        await ClearRequestHistories(activeProjectId);
      }
      setHistoryList([]);
      showToast(t('request.historyCleared', 'Request history cleared'), 'success');
    } catch (err) {
      console.error('Failed to clear history:', err);
      showToast('Failed to clear history', 'error');
    }
  };

  // Delete Individual History Item
  const handleDeleteHistoryItem = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    try {
      if (typeof DeleteRequestHistory === 'function') {
        await DeleteRequestHistory(id);
      }
      setHistoryList((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      console.error('Failed to delete history item:', err);
    }
  };

  // Select Historical Snapshot to preview/load
  const handleSelectHistoryItem = (item: HistoryItem) => {
    if (item.requestData) {
      try {
        const snap = JSON.parse(item.requestData);
        const tabId = item.requestId && requests.some((r) => r.id === item.requestId)
          ? item.requestId
          : `hist-${item.id}`;

        const restoredItem: ApiRequestItem = {
          id: tabId,
          name: snap.name || item.name || 'Historical Request',
          protocol: snap.protocol || (snap.bodyType === 'graphql' ? 'graphql' : 'rest'),
          type: snap.protocol || (snap.bodyType === 'graphql' ? 'graphql' : 'rest'),
          method: (snap.method || item.method || 'GET') as HttpMethod,
          url: snap.url || item.url || '',
          project_id: activeProjectId,
          isDraft: true,
          params: snap.params || [{ id: generateUUID(), key: '', value: '', enabled: true }],
          pathParams: snap.pathParams || [],
          headers: snap.headers || [{ id: generateUUID(), key: '', value: '', enabled: true }],
          auth: snap.auth || snap.authData || { type: snap.authType || 'none' },
          authType: snap.authType || snap.auth?.type || 'none',
          authData: snap.authData || snap.auth,
          body: snap.body || {
            type: snap.bodyType || 'none',
            raw: snap.bodyContent || '',
            ...(snap.bodyType === 'graphql' ? { graphql: { query: snap.bodyContent || '', variables: '' } } : {}),
          },
          bodyType: snap.bodyType || snap.body?.type || 'none',
          bodyContent: snap.bodyContent || snap.body?.json || snap.body?.raw || '',
          testScript: toKaScript(snap.testScript),
        };

        setDraftRequests((prev) => ({ ...prev, [tabId]: restoredItem }));
        if (!openTabs.includes(tabId)) {
          setOpenTabs((prev) => [...prev, tabId]);
        }
        setActiveRequestId(tabId);
        showToast(`Loaded ${restoredItem.name} from history`, 'success');
      } catch (e) {
        console.warn('Failed to parse requestData from history:', e);
      }
    }

    if (item.responseData) {
      try {
        const resSnap = JSON.parse(item.responseData);
        let isJson = false;
        try {
          JSON.parse(resSnap.body || '');
          isJson = true;
        } catch {
          isJson = false;
        }
        setResponse({
          status: resSnap.status || item.status || 200,
          statusText: resSnap.status_text || item.statusText || 'OK',
          timeMs: resSnap.time_ms || item.timeMs || 0,
          sizeBytes: resSnap.size_bytes || item.sizeBytes || 0,
          headers: resSnap.headers || {},
          cookies: resSnap.cookies || {},
          body: resSnap.body || '',
          isJson,
        });
      } catch (e) {
        console.warn('Failed to parse responseData from history:', e);
      }
    }
  };

  return (
    <div className="flex-1 flex h-full bg-background overflow-hidden relative">
      {/* Request tools rendered into the TopBar slot */}
      {topbarSlot &&
        createPortal(
          <>
            {([
              ['activity', 'Project Activity', 'manage_history', 'activity-rail-btn'],
              ['import', 'Import & Export', 'import_export', undefined],
            ] as const).map(([tab, label, icon, testId]) => (
              <button
                key={tab}
                type="button"
                data-testid={testId}
                aria-label={label}
                title={label}
                onClick={() => {
                  setActiveRailTab(tab);
                  if (isSidebarCollapsed) {
                    setIsSidebarCollapsed(false);
                    localStorage.setItem('koda_api_sidebar_collapsed', 'false');
                  }
                }}
                className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                  activeRailTab === tab
                    ? 'bg-primary/10 text-primary'
                    : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest'
                }`}
              >
                <span className="material-symbols-outlined text-[20px]">{icon}</span>
              </button>
            ))}
            <button
              type="button"
              data-testid="run-collection-btn"
              aria-label="Test Runner"
              title="Test Runner"
              onClick={() => setRunnerState({ isOpen: true, folderId: null })}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[20px]">play_circle</span>
            </button>
            <button
              type="button"
              data-testid="scheduled-monitors-btn"
              aria-label="Scheduled Monitors"
              title="Scheduled Monitors"
              onClick={() => setIsMonitorsOpen(true)}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[20px]">schedule</span>
            </button>
            <button
              type="button"
              data-testid="mock-server-btn"
              aria-label={t('mock.serverTitle', 'Mock Server')}
              title={t('mock.serverTitle', 'Mock Server')}
              onClick={() => { if (!blockIfReadOnly()) setIsMockServerOpen(true); }}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[20px]">dns</span>
            </button>
            <button
              type="button"
              data-testid="manage-cookies-btn"
              aria-label="Cookies Management"
              title="Cookies Management"
              onClick={() => setShowCookieJarModal(true)}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[20px]">cookie</span>
            </button>
          </>,
          topbarSlot,
        )}
      {/* Activity Icon Rail */}
      <ActivityRail
        activeTab={activeRailTab}
        layout={layout}
        isSidebarCollapsed={isSidebarCollapsed}
        onSelectTab={(tab) => {
          setActiveRailTab(tab);
          if (isSidebarCollapsed) {
            setIsSidebarCollapsed(false);
            localStorage.setItem('koda_api_sidebar_collapsed', 'false');
          }
        }}
        onBackHome={onBack || (() => { })}
        onToggleLayout={handleToggleLayout}
        onToggleSidebar={handleToggleSidebar}
      />

      {/* Rail Panel: History / Import or Collection Explorer Sidebar */}
      {!isSidebarCollapsed && (
        <>
          <div
            style={{ width: `${sidebarWidth}%`, minWidth: '10%', maxWidth: '60%' }}
            className="h-full shrink-0 flex flex-col relative overflow-hidden"
          >
            {activeRailTab === 'history' ? (
              <HistoryRailPanel
                historyList={historyList}
                onSelectHistoryItem={handleSelectHistoryItem}
                onDeleteHistoryItem={handleDeleteHistoryItem}
                onClearHistory={handleClearHistory}
              />
            ) : activeRailTab === 'activity' ? (
              <ActivityRailPanel
                projectId={activeProjectId}
                retentionDays={(currentWorkspace?.type || '').toLowerCase() === 'pro' ? 60 : 7}
                currentUserId={useUserStore.getState().user?.id}
                canOpenEntity={(a) => {
                  if (a.entity_type === 'request') return requests.some((r) => r.id === a.entity_id);
                  if (a.entity_type === 'folder') return folders.some((f) => f.id === a.entity_id);
                  if (a.entity_type === 'environment') return environments.some((e) => e.id === a.entity_id);
                  return false;
                }}
                onOpenEntity={(a) => {
                  if (a.entity_type === 'environment') {
                    setShowEnvModal(true);
                    return;
                  }
                  if (a.entity_type !== 'request' && a.entity_type !== 'folder') return;
                  // The explorer shows and highlights the entity; switch to it first so it can pick up the request.
                  setActiveRailTab('request');
                  useRequestStore.getState().requestEntityFocus(a.entity_id || '', a.entity_type);
                }}
              />
            ) : activeRailTab === 'import' ? (
              <ImportExportRailPanel
                currentProject={currentProject}
                onOpenImportPostman={() => { if (!blockIfReadOnly()) setIsImportPostmanOpen(true); }}
                onOpenImportCurl={() => { if (!blockIfReadOnly()) setIsImportCurlOpen(true); }}
                onOpenExportCollection={() => setIsExportModalOpen(true)}
                onOpenApiDocs={() => setIsApiDocsOpen(true)}
              />
            ) : (
              /* Standard Collection Explorer Sidebar */
              <RequestSidebar
                currentProject={currentProject}
                activeProjectId={activeProjectId}
                projects={projects}
                folders={folders}
                requests={requests}
                draftRequests={draftRequests}
                environments={environments}
                activeEnvironmentId={activeEnvironmentId}
                activeRequestId={activeRequestId}
                layout={layout}
                isRequestDirty={checkIsRequestDirty}
                selectedItemIds={selectedItemIds}
                onToggleLayout={handleToggleLayout}
                onBack={onBack || (() => { })}
                onSelectProject={onSelectProject || (() => { })}
                onSelectRequest={(id, e, rangeIds) => {
                  if (rangeIds && rangeIds.length > 0) {
                    setSelectedItemIds(rangeIds);
                  } else if (e && (e.ctrlKey || e.metaKey)) {
                    setSelectedItemIds((prev) =>
                      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
                    );
                  } else {
                    setSelectedItemIds([id]);
                  }

                  if (!e || !(e.ctrlKey || e.metaKey)) {
                    if (openTabs.includes(id)) {
                      setActiveRequestId(id);
                    } else {
                      const targetUntouchedTabId = untouchedTabId && openTabs.includes(untouchedTabId) ? untouchedTabId : null;

                      if (targetUntouchedTabId) {
                        if (draftRequests[targetUntouchedTabId]) {
                          setDraftRequests((prev) => {
                            const next = { ...prev };
                            delete next[targetUntouchedTabId];
                            return next;
                          });
                        }
                        setOpenTabs((prev) => prev.map((t) => (t === targetUntouchedTabId ? id : t)));
                        setActiveRequestId(id);
                        setUntouchedTab(id);
                      } else {
                        setOpenTabs((prev) => [...prev, id]);
                        setActiveRequestId(id);
                        setUntouchedTab(id);
                      }
                    }
                  }
                }}
                onSelectFolder={(id, e, rangeIds) => {
                  if (rangeIds && rangeIds.length > 0) {
                    setSelectedItemIds(rangeIds);
                  } else if (e && (e.ctrlKey || e.metaKey)) {
                    setSelectedItemIds((prev) =>
                      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
                    );
                  } else {
                    setSelectedItemIds([id]);
                  }
                }}
                onClearSelection={() => setSelectedItemIds([])}
                inlineRenameTarget={inlineRenameTarget}
                onClearInlineRenameTarget={() => setInlineRenameTarget(null)}
                onOpenEnvModal={() => setShowEnvModal(true)}
                onOpenCookieJarModal={() => setShowCookieJarModal(true)}
                onSelectEnvironment={(id) => setActiveEnvironmentId(id || '')}
                onOpenEditProjectModal={() => { if (!blockIfReadOnly()) setShowEditProjectModal(true); }}
                onNewFolder={handleNewFolder}
                onNewRequest={handleCreateNewRequest}
                onRenameFolder={async (folder) => {
                  if (blockIfReadOnly()) return;
                  const updated = { ...folder };
                  // Optimistic UI update
                  setFolders((prev) => prev.map((f) => (f.id === folder.id ? updated : f)));
                  showToast('Folder renamed', 'success');
                  SaveFolder(activeProjectId, updated as any).catch((err: any) => {
                    showToast(err?.message || 'Failed to rename folder', 'error');
                  });
                }}
                onDuplicateFolder={(folder) => handleDuplicateFolder(folder.id)}
                onDeleteFolder={(folder) => { if (!blockIfReadOnly()) setDeleteTarget({ id: folder.id, name: folder.name, type: 'folder' }); }}
                onRenameRequest={async (req) => {
                  if (blockIfReadOnly()) return;
                  const updated = { ...req, type: req.protocol || (req as any).type || 'rest' };
                  // Optimistic UI update
                  setRequests((prev) => prev.map((r) => (r.id === req.id ? updated : r)));
                  setDraftRequests((prev) => {
                    if (prev[req.id]) {
                      return { ...prev, [req.id]: { ...prev[req.id], name: req.name } };
                    }
                    return prev;
                  });
                  setPristineSnapshot(req.id, updated as any);
                  showToast('Request renamed', 'success');

                  const payload = buildSaveRequestPayload(updated, activeProjectId);
                  SaveRequest(activeProjectId, payload as any).catch((err: any) => {
                    showToast(err?.message || 'Failed to rename request', 'error');
                  });
                }}
                onDuplicateRequest={(req) => handleDuplicateRequest(req.id)}
                onDeleteRequest={(req) => { if (!blockIfReadOnly()) setDeleteTarget({ id: req.id, name: req.name, type: 'request' }); }}
                onSetupMock={(req) => {
                  if (req.isDraft || !isMockable(req)) return;
                  setMockEditRequestId(req.id);
                }}
                onOpenRunner={(folderId) => setRunnerState({ isOpen: true, folderId: folderId ?? null })}
                onBatchDelete={() => {
                  if (blockIfReadOnly()) return;
                  setDeleteTarget({
                    id: '',
                    name: `${selectedItemIds.length} Items`,
                    type: 'folder',
                    ids: selectedItemIds,
                  });
                }}
                onBatchDuplicate={handleBatchDuplicate}
                onBatchMove={handleBatchMove}
                onMoveItem={handleMoveItem}
              />
            )}
          </div>

          {/* Sidebar Resizer Splitter Divider */}
          <div
            data-testid="sidebar-splitter"
            onMouseDown={handleStartSidebarDrag}
            onDoubleClick={handleResetSidebarWidth}
            className={`group relative flex items-center justify-center select-none z-10 transition-colors w-1.5 h-full cursor-col-resize hover:bg-primary/20 bg-outline-variant/30 shrink-0 ${isDraggingSidebar ? 'bg-primary/30' : ''
              }`}
            title="Drag to resize sidebar (10% - 60%), double-click to reset"
          >
            <div className="w-0.5 h-8 rounded-full bg-outline-variant group-hover:bg-primary transition-colors" />
          </div>
        </>
      )}

      {/* Main Request & Response Center */}
      <div className="flex-1 flex flex-col h-full overflow-hidden">
        {/* Open Request Tabs Bar */}
        <RequestTabBar
          openTabs={openTabs}
          activeRequestId={activeRequestId}
          requests={requests}
          draftRequests={draftRequests}
          isRequestDirty={checkIsRequestDirty}
          onSelectTab={(tabId) => setActiveRequestId(tabId)}
          onCloseTab={handleCloseTab}
          onCloseOtherTabs={handleCloseOtherTabs}
          onCloseAllTabs={handleCloseAllTabs}
          onDuplicateTab={handleDuplicateRequest}
          onNewTab={(protocol) => handleNewTab(protocol || 'rest')}
          onReorderTabs={setOpenTabs}
        />

        {currentRequest ? (
          currentRequest.protocol === 'websocket' ? (
            <fieldset disabled={readOnly} className="contents" data-testid="request-editor-lock">
              <WebSocketPane
                request={currentRequest}
                activeEnvironment={activeEnvironment}
                onUpdateRequest={handleUpdateRequest}
                onHoverVar={handleHoverVar}
              />
            </fieldset>
          ) : currentRequest.protocol === 'grpc' ? (
            <fieldset disabled={readOnly} className="contents" data-testid="request-editor-lock">
              <GrpcPane
                request={currentRequest}
                activeEnvironment={activeEnvironment}
                onUpdateRequest={handleUpdateRequest}
                onHoverVar={handleHoverVar}
              />
            </fieldset>
          ) : currentRequest.protocol === 'sse' ? (
            <fieldset disabled={readOnly} className="contents" data-testid="request-editor-lock">
              <SsePane
                request={currentRequest}
                activeEnvironment={activeEnvironment}
                onUpdateRequest={handleUpdateRequest}
                onHoverVar={handleHoverVar}
              />
            </fieldset>
          ) : currentRequest.protocol === 'socketio' ? (
            <fieldset disabled={readOnly} className="contents" data-testid="request-editor-lock">
              <SocketIOPane
                request={currentRequest}
                activeEnvironment={activeEnvironment}
                onUpdateRequest={handleUpdateRequest}
                showToast={showToast}
              />
            </fieldset>
          ) : currentRequest.protocol === 'mqtt' ? (
            <fieldset disabled={readOnly} className="contents" data-testid="request-editor-lock">
              <MqttPane
                request={currentRequest}
                activeEnvironment={activeEnvironment}
                onUpdateRequest={handleUpdateRequest}
                showToast={showToast}
              />
            </fieldset>
          ) : (
            <div className={`flex-1 flex ${layout === 'horizontal' ? 'flex-row' : 'flex-col'} h-full overflow-hidden`}>
              {/* Request Builder Pane */}
              <div
                style={{
                  [layout === 'horizontal' ? 'width' : 'height']: `${splitRatio}%`,
                }}
                className="flex flex-col h-full overflow-hidden bg-surface"
              >
                <fieldset disabled={readOnly} className="contents" data-testid="request-editor-lock">
                  <RequestBuilderPane
                    currentRequest={currentRequest}
                    activeEnvironment={activeEnvironment}
                    projectCookies={projectCookies}
                    isLoading={isLoading}
                    onUpdateRequest={handleUpdateRequest}
                    onSend={handleSend}
                    onCancel={handleCancel}
                    onSave={handleSaveRequest}
                    onOpenScriptHelp={onOpenScriptHelp}
                    onOpenHistory={() => {
                      setActiveRailTab('history');
                      if (isSidebarCollapsed) {
                        setIsSidebarCollapsed(false);
                        localStorage.setItem('koda_api_sidebar_collapsed', 'false');
                      }
                    }}
                    onHoverVar={handleHoverVar}
                    substituteVariables={substituteVariables}
                    activeSubtab={activeBuilderSubtab}
                    onSubtabChange={setActiveBuilderSubtab}
                  />
                </fieldset>
              </div>

              {/* Splitter Resizer Divider */}
              <PaneSplitter
                layout={layout}
                onStartDrag={handleStartSplitterDrag}
                onResetRatio={handleResetSplitRatio}
              />

              {/* Response Pane */}
              <div
                style={{
                  [layout === 'horizontal' ? 'width' : 'height']: `${100 - splitRatio}%`,
                }}
                className="flex flex-col h-full overflow-hidden bg-surface"
              >
                <ResponsePane
                  response={response}
                  isLoading={isLoading}
                  testExecution={testExecution}
                  requestHistory={activeRequestHistory}
                  onSelectHistoryItem={(item) => {
                    const parsed = parseHistoryResponse(item);
                    if (parsed) {
                      setResponse(parsed.resp);
                      setTestExecution(parsed.testExec);
                    }
                  }}
                  onDeleteHistoryItem={handleDeleteHistoryItem}
                  onClearRequestHistory={() => handleClearHistoryForRequest(activeRequestId)}
                />
              </div>
            </div>
          )
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-surface text-on-surface-variant">
            <div className="w-14 h-14 rounded-2xl bg-surface-container-high flex items-center justify-center text-primary mb-3 border border-outline-variant shadow-sm">
              <span className="material-symbols-outlined text-[32px]">
                {requests.length === 0 ? 'folder_open' : 'post_add'}
              </span>
            </div>
            <h3 className="font-headline-sm text-sm font-bold text-on-surface">
              {requests.length === 0 ? 'Project is Empty' : 'No Request Selected'}
            </h3>
            <p className="font-body-sm text-xs text-on-surface-variant mt-1 max-w-sm">
              {requests.length === 0
                ? 'Get started by creating your first API request or importing an existing collection.'
                : 'Select a request from the sidebar or click "New Tab" to build an API call.'}
            </p>
            <div className="mt-4 flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleNewTab('rest')}
                className="px-4 py-2 bg-primary hover:bg-primary/90 text-on-primary rounded-xl font-label-xs text-xs font-bold shadow-sm transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[16px]">add</span>
                <span>{requests.length === 0 ? 'Create Request' : 'New Request'}</span>
              </button>
              {requests.length === 0 && (
                <button
                  type="button"
                  onClick={() => { if (!blockIfReadOnly()) setIsImportPostmanOpen(true); }}
                  className="px-4 py-2 bg-surface-container hover:bg-surface-container-high border border-outline-variant text-on-surface rounded-xl font-label-xs text-xs font-bold shadow-sm transition-all flex items-center gap-1.5 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[16px]">upload_file</span>
                  <span>Import Collection</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* All Modal Dialogs and Variable Hover Popup */}
      <MockResponsesModal
        isOpen={Boolean(mockEditRequest)}
        request={mockEditRequest}
        readOnly={readOnly}
        onClose={() => setMockEditRequestId(null)}
        onSave={handleSaveMocks}
      />
      <RequestViewModals
        activeProjectId={activeProjectId}
        currentProject={currentProject}
        folders={folders}
        requests={requests}
        environments={environments}
        setEnvironments={setEnvironments}
        activeEnvironmentId={activeEnvironmentId}
        setActiveEnvironmentId={(id) => setActiveEnvironmentId(id || '')}
        activeEnvironment={activeEnvironment}
        currentRequest={currentRequest}
        projectCookies={projectCookies}
        saveCookies={saveCookies}
        showEnvModal={showEnvModal}
        setShowEnvModal={setShowEnvModal}
        showCookieJarModal={showCookieJarModal}
        setShowCookieJarModal={setShowCookieJarModal}
        showEditProjectModal={showEditProjectModal}
        setShowEditProjectModal={setShowEditProjectModal}
        deleteTarget={deleteTarget}
        setDeleteTarget={setDeleteTarget}
        saveTargetReq={saveTargetReq}
        setSaveTargetReq={setSaveTargetReq}
        unsavedClosingTab={unsavedClosingTab}
        setUnsavedClosingTab={setUnsavedClosingTab}
        isImportPostmanOpen={isImportPostmanOpen}
        setIsImportPostmanOpen={setIsImportPostmanOpen}
        isImportCurlOpen={isImportCurlOpen}
        setIsImportCurlOpen={setIsImportCurlOpen}
        isExportModalOpen={isExportModalOpen}
        setIsExportModalOpen={setIsExportModalOpen}
        isApiDocsOpen={isApiDocsOpen}
        setIsApiDocsOpen={setIsApiDocsOpen}
        isMockServerOpen={isMockServerOpen}
        setIsMockServerOpen={setIsMockServerOpen}
        onEditMock={(req: ApiRequestItem) => setMockEditRequestId(req.id)}
        onDeleteMock={(req: ApiRequestItem) => handleSaveMocks(req.id, [])}
        hoverVar={hoverVar}
        setHoverVar={setHoverVar}
        cancelHoverClose={cancelHoverClose}
        scheduleHoverClose={scheduleHoverClose}
        onRenameProject={onRenameProject}
        handleImportPostman={handleImportPostman}
        handleImportCurlAsNew={handleImportCurlAsNew}
        handleApplyCurlToCurrent={handleApplyCurlToCurrent}
        handleUpdateRequest={handleUpdateRequest}
        onConfirmDelete={handleConfirmDelete}
        onSaveTargetConfirm={handleSaveTargetConfirm}
        onUnsavedDiscard={handleUnsavedDiscard}
        onUnsavedSave={handleUnsavedSave}
        onUnsavedDiscardAll={handleUnsavedDiscardAll}
        onUnsavedSaveAll={handleUnsavedSaveAll}
      />

      <FindReplaceBar
        isOpen={findReplaceOpen}
        showReplace={findReplaceShowReplace}
        onToggleReplace={setFindReplaceShowReplace}
        onClose={() => setFindReplaceOpen(false)}
        currentRequest={currentRequest}
        openTabIds={openTabs}
        allRequests={allCombinedRequests}
        onSelectMatch={handleSelectFindMatch}
        onReplaceSelected={handleReplaceSelected}
        onSwitchSubtab={setActiveBuilderSubtab}
      />

      <CollectionRunnerModal
        isOpen={runnerState.isOpen}
        projectId={activeProjectId}
        projectName={currentProject?.name || 'Collection'}
        folders={folders}
        requests={requests}
        initialFolderId={runnerState.folderId}
        environments={environments}
        activeEnvironment={activeEnvironment}
        onSelectEnvironment={(id) => setActiveEnvironmentId(id || '')}
        onUpdateEnvironment={(updatedEnv) => {
          setEnvironments((prev) => prev.map((e) => (e.id === updatedEnv.id ? updatedEnv : e)));
          if (activeProjectId && typeof SaveEnvironment === 'function') {
            SaveEnvironment(activeProjectId, {
              id: updatedEnv.id,
              project_id: activeProjectId,
              name: updatedEnv.name,
              color: updatedEnv.color || '#3b82f6',
              values: (updatedEnv.variables || []).map((v) => ({
                id: v.id,
                env_id: updatedEnv.id,
                name: v.key,
                value: v.value,
              })),
            } as any).catch((err: any) => {
              console.error('Failed to persist runner environment update:', err);
            });
          }
        }}
        onSaveRequest={(updatedReq) => {
          setRequests((prev) => prev.map((r) => (r.id === updatedReq.id ? updatedReq : r)));
          if (activeProjectId && typeof SaveRequest === 'function') {
            const payload = buildSaveRequestPayload(updatedReq, activeProjectId);
            SaveRequest(activeProjectId, payload as any).catch((err: any) => {
              console.error('Failed to persist runner request edit:', err);
            });
          }
        }}
        onClose={() => setRunnerState({ isOpen: false })}
      />

      <MonitorsModal
        isOpen={isMonitorsOpen}
        projectId={activeProjectId}
        requests={requests}
        activeEnvironment={activeEnvironment}
        onClose={() => setIsMonitorsOpen(false)}
        showToast={showToast}
      />
    </div>
  );
};

export default RequestView;
