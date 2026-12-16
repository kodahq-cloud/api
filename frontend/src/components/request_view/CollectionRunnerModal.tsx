import React, { useState, useRef, useMemo, useEffect } from 'react';
import { ApiFolder, ApiRequestItem, Environment, EnvironmentVariable, HttpMethod } from '../../types/request';
import { ExecuteHttpRequest, GetTestSuites, SaveTestSuite, DeleteTestSuite } from '../../../bindings/github.com/kodahq-cloud/api/app';
import { resolveTlsPayloadForUrl } from '../../utils/tlsSettings';
import { buildBackendAuthPayload } from '../../utils/authPayload';
import { stripJsonComments } from '../../utils/jsonComments';
import { computeLoadTestSummary, LoadTestSample, LoadTestSummary } from '../../utils/loadTestStats';
import { runPreRequestScript, runTestScript, TestResultItem } from '../../utils/testRunner';
import { downloadJsonFile } from '../../utils/postman';

type NodeStatus = 'pending' | 'running' | 'success' | 'error';

interface RunnerResultRow {
  key: string;
  queueId: string;
  iteration: number;
  requestId: string;
  requestName: string;
  method: string;
  url: string;
  status: number;
  timeMs: number;
  tests: TestResultItem[];
  error?: string;
}

interface QueueEntry {
  queueId: string;
  requestId: string;
}

interface RunnerTestSuite {
  id: string;
  name: string;
  requestIds: string[];
  iterations: number;
  delayMs: number;
  stopOnError: boolean;
}

interface DragPayload {
  kind: 'sidebar-request' | 'sidebar-folder' | 'queue-item';
  id: string;
}

interface CollectionRunnerModalProps {
  isOpen: boolean;
  projectId: string;
  projectName: string;
  folders: ApiFolder[];
  requests: ApiRequestItem[];
  initialFolderId?: string | null;
  environments?: Environment[];
  activeEnvironment: Environment | null;
  onSelectEnvironment?: (envId: string | null) => void;
  onUpdateEnvironment?: (env: Environment) => void;
  onSaveRequest?: (req: ApiRequestItem) => void;
  onClose: () => void;
}

const HTTP_METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

function collectDescendantFolderIds(rootId: string, folders: ApiFolder[]): Set<string> {
  const result = new Set<string>([rootId]);
  let added = true;
  while (added) {
    added = false;
    for (const f of folders) {
      if (f.parentId && result.has(f.parentId) && !result.has(f.id)) {
        result.add(f.id);
        added = true;
      }
    }
  }
  return result;
}

export const CollectionRunnerModal: React.FC<CollectionRunnerModalProps> = ({
  isOpen,
  projectId,
  projectName,
  folders,
  requests,
  initialFolderId,
  environments,
  activeEnvironment,
  onSelectEnvironment,
  onUpdateEnvironment,
  onSaveRequest,
  onClose,
}) => {
  const [requestOverrides, setRequestOverrides] = useState<Record<string, ApiRequestItem>>({});

  const runnableRequests = useMemo(() => {
    return requests
      .filter((r) => {
        if (r.protocol && r.protocol !== 'rest' && r.protocol !== 'graphql') return false;
        if (initialFolderId) {
          return (r.folderId || r.folder_id) === initialFolderId;
        }
        return true;
      })
      .map((r) => requestOverrides[r.id] || r);
  }, [requests, initialFolderId, requestOverrides]);

  const requestById = useMemo(
    () => new Map(runnableRequests.map((r) => [r.id, r])),
    [runnableRequests]
  );

  const [queue, setQueue] = useState<QueueEntry[]>([]);
  const [sidebarQuery, setSidebarQuery] = useState('');
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(new Set());
  const [dragPayload, setDragPayload] = useState<DragPayload | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const [iterations, setIterations] = useState(1);
  const [delayMs, setDelayMs] = useState(0);
  const [stopOnError, setStopOnError] = useState(true);
  const [runnerMode, setRunnerMode] = useState<'functional' | 'load'>('functional');
  const [virtualUsers, setVirtualUsers] = useState(5);
  const [durationSec, setDurationSec] = useState(10);
  const [runLoadScripts, setRunLoadScripts] = useState(false);
  const [loadSummary, setLoadSummary] = useState<LoadTestSummary | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [runningQueueId, setRunningQueueId] = useState<string | null>(null);
  const [results, setResults] = useState<RunnerResultRow[]>([]);
  const [expandedNodeKey, setExpandedNodeKey] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState<ApiRequestItem | null>(null);
  const [editTab, setEditTab] = useState<'general' | 'headers' | 'body' | 'scripts'>('general');
  const [envDraft, setEnvDraft] = useState<Environment | null>(null);
  const [selectedEnvId, setSelectedEnvId] = useState<string | null>(activeEnvironment?.id ?? null);
  const [showEnvDropdown, setShowEnvDropdown] = useState(false);
  const envDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSelectedEnvId(activeEnvironment?.id ?? null);
  }, [activeEnvironment?.id, isOpen]);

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

  const currentEnv = useMemo(() => {
    if (environments && environments.length > 0) {
      return selectedEnvId ? environments.find((e) => e.id === selectedEnvId) || null : null;
    }
    return activeEnvironment;
  }, [environments, selectedEnvId, activeEnvironment]);
  const [isShareOpen, setIsShareOpen] = useState(false);
  const [shareCopied, setShareCopied] = useState<string | null>(null);
  const [importFlowText, setImportFlowText] = useState('');
  const [importFlowError, setImportFlowError] = useState<string | null>(null);
  const [flowSavedNotice, setFlowSavedNotice] = useState(false);
  const [suites, setSuites] = useState<RunnerTestSuite[]>([
    { id: 'suite-1', name: 'Test 1', requestIds: [], iterations: 1, delayMs: 0, stopOnError: true },
  ]);
  const [activeSuiteId, setActiveSuiteId] = useState<string>('suite-1');
  const [isRenamingSuite, setIsRenamingSuite] = useState(false);
  const [renameSuiteText, setRenameSuiteText] = useState('');
  const stopRef = useRef(false);
  const queueSeqRef = useRef(1);

  const flowStorageKey = `koda_runner_flow_${projectId || 'default'}`;
  const suitesStorageKey = `koda_runner_suites_${projectId || 'default'}`;

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    const applyLoadedSuites = (loaded: RunnerTestSuite[], preferredActiveId?: string) => {
      if (cancelled || loaded.length === 0) return;
      setSuites(loaded);
      const targetId =
        preferredActiveId && loaded.some((s) => s.id === preferredActiveId)
          ? preferredActiveId
          : loaded[0].id;
      setActiveSuiteId(targetId);
      const active = loaded.find((s) => s.id === targetId) || loaded[0];
      const restored = (active.requestIds || [])
        .filter((id: string) => requestById.has(id))
        .map((id: string) => ({ queueId: `q-${queueSeqRef.current++}`, requestId: id }));
      setQueue(restored);
      setIterations(active.iterations ?? 1);
      setDelayMs(active.delayMs ?? 0);
      setStopOnError(active.stopOnError ?? true);
    };

    const loadSuites = async () => {
      let preferredActiveId: string | undefined;
      let localParsedSuites: RunnerTestSuite[] = [];

      try {
        const rawSuites = localStorage.getItem(suitesStorageKey);
        if (rawSuites) {
          const parsed = JSON.parse(rawSuites);
          preferredActiveId = parsed.activeSuiteId;
          if (Array.isArray(parsed.suites) && parsed.suites.length > 0) {
            localParsedSuites = parsed.suites;
          }
        }
      } catch {
        // Ignore malformed localStorage
      }

      if (projectId && typeof GetTestSuites === 'function') {
        try {
          const remoteSuites = await GetTestSuites(projectId);
          if (!cancelled && Array.isArray(remoteSuites) && remoteSuites.length > 0) {
            const validSuites = remoteSuites.filter((ts): ts is NonNullable<typeof ts> => Boolean(ts));
            const mapped: RunnerTestSuite[] = validSuites.map((ts, idx) => {
              let cfg: Partial<RunnerTestSuite> = {};
              try {
                if (ts.config) cfg = JSON.parse(ts.config);
              } catch {
                // Ignore malformed config
              }
              return {
                id: ts.id,
                name: ts.name || `Test ${idx + 1}`,
                requestIds: Array.isArray(cfg.requestIds) ? cfg.requestIds : [],
                iterations: typeof cfg.iterations === 'number' ? cfg.iterations : 1,
                delayMs: typeof cfg.delayMs === 'number' ? cfg.delayMs : 0,
                stopOnError: typeof cfg.stopOnError === 'boolean' ? cfg.stopOnError : true,
              };
            });
            applyLoadedSuites(mapped, preferredActiveId);
            return;
          }

          // Migrate existing localStorage suites to backend if backend is empty
          if (!cancelled && localParsedSuites.length > 0 && typeof SaveTestSuite === 'function') {
            const migrated: RunnerTestSuite[] = [];
            for (let i = 0; i < localParsedSuites.length; i++) {
              const s = localParsedSuites[i];
              try {
                const saved = await SaveTestSuite(projectId, {
                  id: s.id,
                  project_id: projectId,
                  name: s.name,
                  config: JSON.stringify({
                    requestIds: s.requestIds || [],
                    iterations: s.iterations ?? 1,
                    delayMs: s.delayMs ?? 0,
                    stopOnError: s.stopOnError ?? true,
                  }),
                  sort: i,
                } as any);
                migrated.push({ ...s, id: saved?.id || s.id });
              } catch {
                migrated.push(s);
              }
            }
            applyLoadedSuites(migrated, preferredActiveId);
            return;
          }
        } catch {
          // Fall back to localStorage below
        }
      }

      if (localParsedSuites.length > 0) {
        applyLoadedSuites(localParsedSuites, preferredActiveId);
        return;
      }

      try {
        const raw = localStorage.getItem(flowStorageKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          const ids = Array.isArray(parsed.requestIds)
            ? parsed.requestIds.filter((id: string) => requestById.has(id))
            : [];
          const migratedSuite: RunnerTestSuite = {
            id: 'suite-1',
            name: 'Test 1',
            requestIds: ids,
            iterations: typeof parsed.iterations === 'number' ? parsed.iterations : 1,
            delayMs: typeof parsed.delayMs === 'number' ? parsed.delayMs : 0,
            stopOnError: typeof parsed.stopOnError === 'boolean' ? parsed.stopOnError : true,
          };
          applyLoadedSuites([migratedSuite], 'suite-1');
        }
      } catch {
        // Ignore malformed stored flow
      }
    };

    loadSuites();
    return () => {
      cancelled = true;
    };
  }, [isOpen, projectId, suitesStorageKey, flowStorageKey]);

  const resolvedQueue = useMemo(() => {
    return queue
      .map((entry) => {
        const req = requestById.get(entry.requestId);
        return req ? { ...entry, request: req } : null;
      })
      .filter((item): item is QueueEntry & { request: ApiRequestItem } => Boolean(item));
  }, [queue, requestById]);

  const latestResultByQueueId = useMemo(() => {
    const map = new Map<string, RunnerResultRow>();
    for (const row of results) {
      map.set(row.queueId, row);
    }
    return map;
  }, [results]);

  const targetTitle = initialFolderId
    ? folders.find((f) => f.id === initialFolderId)?.name || 'Folder'
    : projectName || 'Collection';

  const makeEntry = (requestId: string): QueueEntry => ({
    queueId: `q-${queueSeqRef.current++}`,
    requestId,
  });

  const addRequestToQueue = (requestId: string, insertBeforeQueueId?: string) => {
    if (!requestById.has(requestId)) return;
    const entry = makeEntry(requestId);
    setQueue((prev) => {
      if (!insertBeforeQueueId) return [...prev, entry];
      const idx = prev.findIndex((q) => q.queueId === insertBeforeQueueId);
      if (idx === -1) return [...prev, entry];
      const next = [...prev];
      next.splice(idx, 0, entry);
      return next;
    });
  };

  const addFolderToQueue = (folderId: string, insertBeforeQueueId?: string) => {
    const folderIds = collectDescendantFolderIds(folderId, folders);
    const matching = runnableRequests.filter((r) => {
      const fId = r.folderId || r.folder_id;
      return fId && folderIds.has(fId);
    });
    if (matching.length === 0) return;
    const entries = matching.map((r) => makeEntry(r.id));
    setQueue((prev) => {
      if (!insertBeforeQueueId) return [...prev, ...entries];
      const idx = prev.findIndex((q) => q.queueId === insertBeforeQueueId);
      if (idx === -1) return [...prev, ...entries];
      const next = [...prev];
      next.splice(idx, 0, ...entries);
      return next;
    });
  };

  const addAllToQueue = () => {
    if (runnableRequests.length === 0) return;
    setQueue((prev) => [...prev, ...runnableRequests.map((r) => makeEntry(r.id))]);
  };

  const removeFromQueue = (queueId: string) => {
    setQueue((prev) => prev.filter((q) => q.queueId !== queueId));
  };

  const moveQueueItem = (queueId: string, direction: -1 | 1) => {
    setQueue((prev) => {
      const idx = prev.findIndex((q) => q.queueId === queueId);
      if (idx === -1) return prev;
      const targetIdx = idx + direction;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(targetIdx, 0, item);
      return next;
    });
  };

  const handleDropOnQueue = (e: React.DragEvent, insertBeforeQueueId?: string) => {
    e.preventDefault();
    e.stopPropagation();

    let payload = dragPayload;
    if (!payload) {
      try {
        const raw = e.dataTransfer.getData('application/json');
        if (raw) payload = JSON.parse(raw) as DragPayload;
      } catch {
        payload = null;
      }
    }

    setDragPayload(null);
    setDropTargetId(null);

    if (!payload || isRunning) return;

    if (payload.kind === 'sidebar-request') {
      addRequestToQueue(payload.id, insertBeforeQueueId);
    } else if (payload.kind === 'sidebar-folder') {
      addFolderToQueue(payload.id, insertBeforeQueueId);
    } else if (payload.kind === 'queue-item') {
      if (payload.id === insertBeforeQueueId) return;
      setQueue((prev) => {
        const fromIdx = prev.findIndex((q) => q.queueId === payload!.id);
        if (fromIdx === -1) return prev;
        const next = [...prev];
        const [item] = next.splice(fromIdx, 1);
        if (!insertBeforeQueueId) {
          next.push(item);
        } else {
          const toIdx = next.findIndex((q) => q.queueId === insertBeforeQueueId);
          if (toIdx === -1) next.push(item);
          else next.splice(toIdx, 0, item);
        }
        return next;
      });
    }
  };

  const startDrag = (e: React.DragEvent, payload: DragPayload) => {
    setDragPayload(payload);
    e.dataTransfer.effectAllowed = payload.kind === 'queue-item' ? 'move' : 'copy';
    e.dataTransfer.setData('application/json', JSON.stringify(payload));
  };

  const activeSuite = useMemo(
    () => suites.find((s) => s.id === activeSuiteId) || suites[0],
    [suites, activeSuiteId]
  );

  if (!isOpen) return null;

  const saveSuiteToBackend = async (suite: RunnerTestSuite, sortIndex: number): Promise<string> => {
    if (!projectId || typeof SaveTestSuite !== 'function') return suite.id;
    try {
      const saved = await SaveTestSuite(projectId, {
        id: suite.id,
        project_id: projectId,
        name: suite.name,
        config: JSON.stringify({
          requestIds: suite.requestIds || [],
          iterations: suite.iterations ?? 1,
          delayMs: suite.delayMs ?? 0,
          stopOnError: suite.stopOnError ?? true,
        }),
        sort: sortIndex,
      } as any);
      return saved?.id || suite.id;
    } catch {
      return suite.id;
    }
  };

  const persistSuites = (nextSuites: RunnerTestSuite[], nextActiveId: string) => {
    try {
      localStorage.setItem(
        suitesStorageKey,
        JSON.stringify({ activeSuiteId: nextActiveId, suites: nextSuites })
      );
    } catch {
      // Ignore storage quota errors
    }
  };

  const syncCurrentSuiteSnapshot = (list: RunnerTestSuite[]): RunnerTestSuite[] => {
    const currentIds = resolvedQueue.map((item) => item.requestId);
    return list.map((s) =>
      s.id === activeSuiteId
        ? { ...s, requestIds: currentIds, iterations, delayMs, stopOnError }
        : s
    );
  };

  const handleSelectSuite = (suiteId: string) => {
    if (suiteId === activeSuiteId || isRunning) return;
    const synced = syncCurrentSuiteSnapshot(suites);
    const target = synced.find((s) => s.id === suiteId);
    if (!target) return;
    setSuites(synced);
    setActiveSuiteId(suiteId);
    setQueue(
      (target.requestIds || [])
        .filter((id) => requestById.has(id))
        .map((id) => makeEntry(id))
    );
    setIterations(target.iterations ?? 1);
    setDelayMs(target.delayMs ?? 0);
    setStopOnError(target.stopOnError ?? true);
    setResults([]);
    setIsRenamingSuite(false);
    persistSuites(synced, suiteId);
  };

  const handleCreateSuite = async () => {
    if (isRunning) return;
    const synced = syncCurrentSuiteSnapshot(suites);
    let idx = synced.length + 1;
    while (synced.some((s) => s.name === `Test ${idx}`)) idx++;
    const tempId = `suite-${Date.now()}-${idx}`;
    const newSuite: RunnerTestSuite = {
      id: tempId,
      name: `Test ${idx}`,
      requestIds: [],
      iterations: 1,
      delayMs: 0,
      stopOnError: true,
    };
    const nextSuites = [...synced, newSuite];
    setSuites(nextSuites);
    setActiveSuiteId(newSuite.id);
    setQueue([]);
    setIterations(1);
    setDelayMs(0);
    setStopOnError(true);
    setResults([]);
    setIsRenamingSuite(false);
    persistSuites(nextSuites, newSuite.id);

    const savedId = await saveSuiteToBackend(newSuite, nextSuites.length - 1);
    if (savedId !== tempId) {
      setSuites((prev) => {
        const updated = prev.map((s) => (s.id === tempId ? { ...s, id: savedId } : s));
        persistSuites(updated, savedId);
        return updated;
      });
      setActiveSuiteId((prev) => (prev === tempId ? savedId : prev));
    }
  };

  const handleConfirmRenameSuite = async () => {
    const trimmed = renameSuiteText.trim();
    if (!trimmed) {
      setIsRenamingSuite(false);
      return;
    }
    const nextSuites = syncCurrentSuiteSnapshot(suites).map((s) =>
      s.id === activeSuiteId ? { ...s, name: trimmed } : s
    );
    setSuites(nextSuites);
    setIsRenamingSuite(false);
    persistSuites(nextSuites, activeSuiteId);

    const idx = nextSuites.findIndex((s) => s.id === activeSuiteId);
    if (idx >= 0) {
      const savedId = await saveSuiteToBackend(nextSuites[idx], idx);
      if (savedId !== activeSuiteId) {
        setSuites((prev) => {
          const updated = prev.map((s) => (s.id === activeSuiteId ? { ...s, id: savedId } : s));
          persistSuites(updated, savedId);
          return updated;
        });
        setActiveSuiteId(savedId);
      }
    }
  };

  const handleDeleteSuite = async () => {
    if (isRunning || suites.length <= 1) return;
    const deletedId = activeSuiteId;
    const remaining = suites.filter((s) => s.id !== deletedId);
    const nextActive = remaining[0];
    setSuites(remaining);
    setActiveSuiteId(nextActive.id);
    setQueue(
      (nextActive.requestIds || [])
        .filter((id) => requestById.has(id))
        .map((id) => makeEntry(id))
    );
    setIterations(nextActive.iterations ?? 1);
    setDelayMs(nextActive.delayMs ?? 0);
    setStopOnError(nextActive.stopOnError ?? true);
    setResults([]);
    setIsRenamingSuite(false);
    persistSuites(remaining, nextActive.id);

    if (projectId && typeof DeleteTestSuite === 'function') {
      try {
        await DeleteTestSuite(projectId, deletedId);
      } catch {
        // Ignore backend delete error if local-only
      }
    }
  };

  const saveFlowToStorage = async () => {
    const nextSuites = syncCurrentSuiteSnapshot(suites);
    setSuites(nextSuites);
    persistSuites(nextSuites, activeSuiteId);

    const idx = nextSuites.findIndex((s) => s.id === activeSuiteId);
    if (idx >= 0) {
      const savedId = await saveSuiteToBackend(nextSuites[idx], idx);
      if (savedId !== activeSuiteId) {
        setSuites((prev) => {
          const updated = prev.map((s) => (s.id === activeSuiteId ? { ...s, id: savedId } : s));
          persistSuites(updated, savedId);
          return updated;
        });
        setActiveSuiteId(savedId);
      }
    }

    setFlowSavedNotice(true);
    setTimeout(() => setFlowSavedNotice(false), 2000);
  };

  const buildShareFlowPayload = () => ({
    version: '1.0',
    exportedAt: new Date().toISOString(),
    projectName: targetTitle,
    suiteName: activeSuite?.name || 'Test 1',
    environmentName: currentEnv?.name || null,
    iterations,
    delayMs,
    stopOnError,
    steps: resolvedQueue.map((item, idx) => ({
      order: idx + 1,
      requestId: item.requestId,
      name: item.request.name,
      method: item.request.method,
      url: item.request.url,
    })),
    results: results.map((r) => ({
      iteration: r.iteration,
      requestId: r.requestId,
      name: r.requestName,
      method: r.method,
      status: r.status,
      timeMs: r.timeMs,
      error: r.error || null,
      tests: r.tests,
    })),
  });

  const buildMarkdownReport = () => {
    const lines = [
      `# Collection Runner Report — ${targetTitle}`,
      `- Environment: ${currentEnv?.name || 'None'}`,
      `- Summary: ${greenCount} 2xx OK, ${redCount} Error, ${orangeCount} Pending`,
      '',
      '| # | Method | Request | Status | Time |',
      '|---|--------|---------|--------|------|',
      ...graphNodes.map((n) => {
        const statusStr = n.res ? String(n.res.status || 'ERR') : 'PENDING';
        const timeStr = n.res ? `${n.res.timeMs} ms` : '-';
        return `| ${n.idx + 1} | ${n.entry.request.method} | ${n.entry.request.name} | ${statusStr} | ${timeStr} |`;
      }),
    ];
    return lines.join('\n');
  };

  const handleCopyShare = async (kind: 'json' | 'md') => {
    const text =
      kind === 'json' ? JSON.stringify(buildShareFlowPayload(), null, 2) : buildMarkdownReport();
    try {
      await navigator.clipboard.writeText(text);
      setShareCopied(kind);
      setTimeout(() => setShareCopied(null), 2000);
    } catch {
      // Clipboard may be unavailable
    }
  };

  const handleImportSharedFlow = () => {
    setImportFlowError(null);
    try {
      const parsed = JSON.parse(importFlowText);
      const ids: string[] = Array.isArray(parsed.steps)
        ? parsed.steps.map((s: any) => s.requestId).filter(Boolean)
        : Array.isArray(parsed.requestIds)
          ? parsed.requestIds
          : [];
      const validIds = ids.filter((id) => requestById.has(id));
      if (validIds.length === 0) {
        setImportFlowError('No matching requests found in this project.');
        return;
      }
      setQueue(validIds.map((id) => makeEntry(id)));
      if (typeof parsed.iterations === 'number') setIterations(parsed.iterations);
      if (typeof parsed.delayMs === 'number') setDelayMs(parsed.delayMs);
      if (typeof parsed.stopOnError === 'boolean') setStopOnError(parsed.stopOnError);
      setImportFlowText('');
      setIsShareOpen(false);
    } catch {
      setImportFlowError('Invalid JSON format.');
    }
  };

  const openEnvEditor = () => {
    if (!currentEnv) return;
    setEnvDraft(JSON.parse(JSON.stringify(currentEnv)));
  };

  const saveEnvEditor = () => {
    if (!envDraft) return;
    onUpdateEnvironment?.(envDraft);
    setEnvDraft(null);
  };

  const openEditor = (req: ApiRequestItem) => {
    setEditingDraft(JSON.parse(JSON.stringify(req)));
    setEditTab('general');
  };

  const saveEditor = () => {
    if (!editingDraft) return;
    setRequestOverrides((prev) => ({
      ...prev,
      [editingDraft.id]: editingDraft,
    }));
    onSaveRequest?.(editingDraft);
    setEditingDraft(null);
  };

  const resolveText = (raw: string, env: Environment | null): string => {
    if (!raw || !env?.variables) return raw;
    let out = raw;
    for (const v of env.variables) {
      if (v.enabled && v.key) {
        out = out.replace(new RegExp(`{{${v.key}}}`, 'g'), v.value || '');
      }
    }
    return out;
  };

  const handleRunLoadTest = async () => {
    if (resolvedQueue.length === 0 || isRunning) return;
    stopRef.current = false;
    setIsRunning(true);
    setLoadSummary(null);

    const samples: LoadTestSample[] = [];
    const startTime = Date.now();
    const endTime = startTime + Math.max(1, durationSec) * 1000;
    const queueSnapshot = [...resolvedQueue];
    const workingEnv = currentEnv ? (JSON.parse(JSON.stringify(currentEnv)) as Environment) : null;

    const ticker = setInterval(() => {
      setLoadSummary(computeLoadTestSummary(samples, Date.now() - startTime));
    }, 350);

    const runWorker = async () => {
      let idx = 0;
      while (!stopRef.current && Date.now() < endTime) {
        const entry = queueSnapshot[idx % queueSnapshot.length];
        idx++;
        const req = entry.request;
        let urlStr = resolveText(req.url || '', workingEnv);
        if (urlStr && !/^https?:\/\//i.test(urlStr)) urlStr = 'http://' + urlStr;

        let headers: Record<string, string> = {};
        if (Array.isArray(req.headers)) {
          req.headers.forEach((h) => {
            if (h.enabled && h.key) headers[resolveText(h.key, workingEnv)] = resolveText(h.value || '', workingEnv);
          });
        }
        const bodyType = req.body?.type || req.bodyType || 'none';
        const rawType = req.body?.rawType || 'json';
        let bodyStr = resolveText(req.body?.raw ?? req.body?.json ?? req.bodyContent ?? '', workingEnv);
        if (bodyType === 'json' || (bodyType === 'raw' && rawType === 'json')) {
          bodyStr = stripJsonComments(bodyStr);
        }

        const reqStart = Date.now();
        let status = 0;
        let resBody = '';
        let resHeaders: Record<string, string> = {};
        let errMsg: string | undefined;
        let testsPassed = true;
        try {
          if (runLoadScripts && req.preRequestScript?.trim()) {
            const preOut = await runPreRequestScript(
              req.preRequestScript,
              { url: urlStr, method: req.method || 'GET', headers, body: bodyStr },
              workingEnv
            );
            headers = preOut.mutatedHeaders;
            if (preOut.mutatedUrl) urlStr = preOut.mutatedUrl;
            if (preOut.mutatedBody !== undefined) bodyStr = preOut.mutatedBody;
          }

          if (typeof ExecuteHttpRequest === 'function') {
            const tlsFields = resolveTlsPayloadForUrl(urlStr);
            const backendAuth = buildBackendAuthPayload(req.auth, (t) => resolveText(t, workingEnv));
            const res = await ExecuteHttpRequest({
              request_id: `${req.id}-load-${idx}`,
              project_id: projectId,
              method: req.method || 'GET',
              url: urlStr,
              headers,
              body: bodyStr,
              ...tlsFields,
              ...(backendAuth ? { auth: backendAuth } : {}),
            });
            status = res?.status || 0;
            resBody = res?.body || '';
            resHeaders = (res?.headers || {}) as Record<string, string>;
          } else {
            const r = await fetch(urlStr, { method: req.method || 'GET', headers });
            status = r.status;
            resBody = await r.text();
          }

          if (runLoadScripts && req.testScript?.trim()) {
            const testOut = await runTestScript(
              req.testScript,
              { status, statusText: '', timeMs: Date.now() - reqStart, sizeBytes: resBody.length, headers: resHeaders, body: resBody },
              workingEnv
            );
            if (testOut.results?.some((r) => !r.passed)) {
              testsPassed = false;
            }
          }
        } catch (err: any) {
          errMsg = err?.message || 'Network error';
        }
        const elapsed = Math.max(1, Date.now() - reqStart);
        samples.push({
          requestId: req.id,
          requestName: req.name || req.url || 'Request',
          method: (req.method || 'GET').toUpperCase(),
          status,
          timeMs: elapsed,
          success: status >= 200 && status < 400 && !errMsg && testsPassed,
          error: errMsg || (!testsPassed ? 'Test assertion failed' : undefined),
        });
      }
    };

    try {
      const workers = Array.from({ length: Math.max(1, Math.min(100, virtualUsers)) }, () => runWorker());
      await Promise.all(workers);
    } finally {
      clearInterval(ticker);
      setLoadSummary(computeLoadTestSummary(samples, Date.now() - startTime));
      setIsRunning(false);
    }
  };

  const handleRun = async () => {
    if (runnerMode === 'load') {
      return handleRunLoadTest();
    }
    const runEntries = [...resolvedQueue];
    if (runEntries.length === 0) return;

    stopRef.current = false;
    setIsRunning(true);
    setResults([]);
    setRunningQueueId(null);

    let workingEnv: Environment | null = currentEnv
      ? JSON.parse(JSON.stringify(currentEnv))
      : null;

    const totalIter = Math.max(1, Math.min(50, iterations));

    for (let iter = 1; iter <= totalIter; iter++) {
      let idx = 0;
      let stepsInIter = 0;
      const maxSteps = runEntries.length * 5;

      while (idx < runEntries.length && stepsInIter < maxSteps) {
        if (stopRef.current) break;
        stepsInIter++;

        const entry = runEntries[idx];
        const req = entry.request;
        const rowKey = `${iter}-${stepsInIter}-${entry.queueId}`;
        setRunningQueueId(entry.queueId);

        let headers: Record<string, string> = {};
        for (const h of req.headers || []) {
          if (h.enabled && h.key.trim()) {
            headers[h.key.trim()] = resolveText(h.value || '', workingEnv);
          }
        }

        let urlStr = resolveText(req.url || '', workingEnv).trim();
        const enabledParams = (req.params || []).filter((p) => p.enabled && p.key.trim());
        if (enabledParams.length > 0 && !urlStr.includes('?')) {
          const qs = enabledParams
            .map((p) => `${encodeURIComponent(p.key.trim())}=${encodeURIComponent(resolveText(p.value || '', workingEnv))}`)
            .join('&');
          urlStr += (urlStr.includes('?') ? '&' : '?') + qs;
        }

        const authType = req.auth?.type || req.authType || 'none';
        if (authType === 'bearer') {
          const tok = resolveText(req.auth?.bearer?.token || req.auth?.token || req.authData?.bearerToken || '', workingEnv);
          if (tok) headers['Authorization'] = `Bearer ${tok}`;
        } else if (authType === 'basic') {
          const u = resolveText(req.auth?.basic?.username || req.auth?.username || req.authData?.username || '', workingEnv);
          const p = resolveText(req.auth?.basic?.password || req.auth?.password || req.authData?.password || '', workingEnv);
          if (u || p) headers['Authorization'] = `Basic ${btoa(`${u}:${p}`)}`;
        } else if (authType === 'apikey') {
          const k = resolveText(
            (typeof req.auth?.apiKey === 'string' ? req.auth.apiKey : req.auth?.apiKey?.key) || req.authData?.apiKeyName || '',
            workingEnv
          );
          const v = resolveText(req.auth?.apiValue || req.auth?.apiKey?.value || req.authData?.apiKeyValue || '', workingEnv);
          const addTo = req.auth?.addTo || req.auth?.apiKey?.addTo || req.authData?.apiKeyAddTo || 'header';
          if (k) {
            if (addTo === 'query') {
              urlStr += (urlStr.includes('?') ? '&' : '?') + `${encodeURIComponent(k)}=${encodeURIComponent(v)}`;
            } else {
              headers[k] = v;
            }
          }
        } else if (authType === 'oauth2') {
          const tok = resolveText(req.auth?.oauth2?.accessToken || req.auth?.token || '', workingEnv);
          const prefix = resolveText(req.auth?.oauth2?.headerPrefix || 'Bearer', workingEnv) || 'Bearer';
          if (tok) headers['Authorization'] = `${prefix} ${tok}`;
        }

        const bodyType = req.body?.type || req.bodyType || 'none';
        const rawType = req.body?.rawType || 'json';
        let bodyStr = resolveText(req.body?.raw ?? req.body?.json ?? req.bodyContent ?? '', workingEnv);
        if (bodyType === 'json' || (bodyType === 'raw' && rawType === 'json')) {
          bodyStr = stripJsonComments(bodyStr);
        }
        if (req.protocol === 'graphql' || req.body?.type === 'graphql') {
          const q = resolveText(req.body?.graphql?.query || req.body?.graphqlQuery || '', workingEnv);
          let vars: any = {};
          try {
            const rawVars = resolveText(req.body?.graphql?.variables || req.body?.graphqlVariables || '', workingEnv);
            if (rawVars.trim()) vars = JSON.parse(stripJsonComments(rawVars));
          } catch {}
          bodyStr = JSON.stringify({ query: q, variables: vars });
          if (!Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) {
            headers['Content-Type'] = 'application/json';
          }
        }

        let nextRequestTarget: string | null | undefined = undefined;
        let stepFailed = false;

        try {
          if (req.preRequestScript?.trim()) {
            const preOut = await runPreRequestScript(
              req.preRequestScript,
              { url: urlStr, method: req.method || 'GET', headers, body: bodyStr },
              workingEnv
            );
            headers = preOut.mutatedHeaders;
            if (preOut.mutatedUrl) urlStr = preOut.mutatedUrl;
            if (preOut.mutatedBody !== undefined) bodyStr = preOut.mutatedBody;
            if (preOut.updatedVariables && workingEnv) {
              workingEnv = { ...workingEnv, variables: preOut.updatedVariables };
              onUpdateEnvironment?.(workingEnv);
            }
          }

          const start = Date.now();
          let status = 0;
          let statusText = '';
          let resBody = '';
          let resHeaders: Record<string, string> = {};
          let timeMs = 0;
          let sizeBytes = 0;

          if (typeof ExecuteHttpRequest === 'function') {
            const tlsFields = resolveTlsPayloadForUrl(urlStr);
            const backendAuth = buildBackendAuthPayload(req.auth, (t) => resolveText(t, workingEnv));
            const res = await ExecuteHttpRequest({
              request_id: req.id,
              project_id: projectId,
              method: req.method || 'GET',
              url: urlStr,
              headers,
              body: bodyStr,
              ...tlsFields,
              ...(backendAuth ? { auth: backendAuth } : {}),
            });
            status = res?.status || 0;
            statusText = res?.status_text || '';
            resBody = res?.body || '';
            resHeaders = (res?.headers || {}) as Record<string, string>;
            timeMs = res?.time_ms || Date.now() - start;
            sizeBytes = res?.size_bytes || 0;
          } else {
            const fetchRes = await fetch(urlStr, {
              method: req.method || 'GET',
              headers,
              body: ['GET', 'HEAD'].includes((req.method || 'GET').toUpperCase()) ? undefined : bodyStr,
            });
            status = fetchRes.status;
            statusText = fetchRes.statusText;
            resBody = await fetchRes.text();
            timeMs = Date.now() - start;
            sizeBytes = new Blob([resBody]).size;
          }

          let tests: TestResultItem[] = [];
          if (req.testScript?.trim()) {
            const testOut = await runTestScript(
              req.testScript,
              { status, statusText, body: resBody, headers: resHeaders, timeMs, sizeBytes },
              workingEnv
            );
            tests = testOut.results;
            nextRequestTarget = testOut.nextRequest;
            if (testOut.updatedVariables && workingEnv) {
              workingEnv = { ...workingEnv, variables: testOut.updatedVariables };
              onUpdateEnvironment?.(workingEnv);
            }
          }

          const isNon2xx = status < 200 || status >= 300;
          if (isNon2xx) {
            stepFailed = true;
          }

          setResults((prev) => [
            ...prev,
            {
              key: rowKey,
              queueId: entry.queueId,
              iteration: iter,
              requestId: req.id,
              requestName: req.name,
              method: req.method || 'GET',
              url: urlStr,
              status,
              timeMs,
              tests,
              ...(isNon2xx ? { error: `HTTP ${status} (stopped on non-2xx)` } : {}),
            },
          ]);
        } catch (err: any) {
          stepFailed = true;
          setResults((prev) => [
            ...prev,
            {
              key: rowKey,
              queueId: entry.queueId,
              iteration: iter,
              requestId: req.id,
              requestName: req.name,
              method: req.method || 'GET',
              url: urlStr,
              status: 0,
              timeMs: 0,
              tests: [],
              error: err?.message || 'Request execution failed',
            },
          ]);
        }

        if (stopOnError && stepFailed) {
          stopRef.current = true;
          break;
        }

        if (nextRequestTarget === null) {
          break;
        } else if (typeof nextRequestTarget === 'string' && nextRequestTarget.trim()) {
          const jumpIdx = runEntries.findIndex(
            (e) =>
              e.request.id === nextRequestTarget ||
              e.request.name.toLowerCase() === nextRequestTarget!.toLowerCase()
          );
          if (jumpIdx !== -1) {
            idx = jumpIdx;
          } else {
            idx++;
          }
        } else {
          idx++;
        }

        if (delayMs > 0 && !stopRef.current) {
          await new Promise((r) => setTimeout(r, delayMs));
        }
      }

      if (stopRef.current) break;
    }

    setRunningQueueId(null);
    setIsRunning(false);
  };

  const toggleFolderCollapse = (folderId: string) => {
    setCollapsedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  };

  const normalizedQuery = sidebarQuery.trim().toLowerCase();
  const matchesQuery = (req: ApiRequestItem) => {
    if (!normalizedQuery) return true;
    return (
      (req.name || '').toLowerCase().includes(normalizedQuery) ||
      (req.method || '').toLowerCase().includes(normalizedQuery) ||
      (req.url || '').toLowerCase().includes(normalizedQuery)
    );
  };

  const folderIdSet = new Set(folders.map((f) => f.id));
  const rootRequests = runnableRequests.filter(
    (r) => !(r.folderId || r.folder_id) && matchesQuery(r)
  );

  const renderSidebarRequest = (r: ApiRequestItem, depth: number) => (
    <div
      key={r.id}
      data-testid={`runner-sidebar-req-${r.id}`}
      draggable={!isRunning}
      onDragStart={(e) => startDrag(e, { kind: 'sidebar-request', id: r.id })}
      onDragEnd={() => {
        setDragPayload(null);
        setDropTargetId(null);
      }}
      style={{ paddingLeft: `${depth * 12 + 8}px` }}
      className="group flex items-center gap-1.5 py-1.5 pr-1.5 rounded-lg hover:bg-surface-container cursor-grab active:cursor-grabbing transition-colors"
    >
      <span className="font-mono font-bold text-[10px] w-10 text-primary shrink-0">
        {r.method}
      </span>
      <span className="truncate text-on-surface flex-1 text-[11px]">{r.name}</span>
      <button
        type="button"
        data-testid={`runner-add-req-${r.id}`}
        disabled={isRunning}
        onClick={() => addRequestToQueue(r.id)}
        title="Add to Run Order"
        className="opacity-70 group-hover:opacity-100 p-0.5 rounded text-primary hover:bg-primary/15 cursor-pointer disabled:opacity-30"
      >
        <span className="material-symbols-outlined text-[15px]">add</span>
      </button>
    </div>
  );

  const renderSidebarTree = (parentId?: string, depth = 0): React.ReactNode => {
    if (initialFolderId && depth === 0) {
      return runnableRequests.filter(matchesQuery).map((r) => renderSidebarRequest(r, 0));
    }

    const childFolders = folders.filter((f) =>
      parentId ? f.parentId === parentId : !f.parentId || !folderIdSet.has(f.parentId)
    );

    return childFolders.map((folder) => {
      const descendantIds = collectDescendantFolderIds(folder.id, folders);
      const directReqs = runnableRequests.filter(
        (r) => (r.folderId || r.folder_id) === folder.id && matchesQuery(r)
      );
      const descendantReqs = runnableRequests.filter((r) => {
        const fId = r.folderId || r.folder_id;
        return fId && descendantIds.has(fId) && matchesQuery(r);
      });

      if (normalizedQuery && descendantReqs.length === 0) {
        return null;
      }

      const isCollapsed = !normalizedQuery && collapsedFolders.has(folder.id);

      return (
        <div key={folder.id} className="space-y-0.5">
          <div
            data-testid={`runner-sidebar-folder-${folder.id}`}
            draggable={!isRunning}
            onDragStart={(e) => startDrag(e, { kind: 'sidebar-folder', id: folder.id })}
            onDragEnd={() => {
              setDragPayload(null);
              setDropTargetId(null);
            }}
            style={{ paddingLeft: `${depth * 12 + 4}px` }}
            className="group flex items-center gap-1 py-1 pr-1.5 rounded-lg hover:bg-surface-container cursor-grab active:cursor-grabbing"
          >
            <button
              type="button"
              onClick={() => toggleFolderCollapse(folder.id)}
              className="p-0.5 text-on-surface-variant hover:text-on-surface cursor-pointer"
            >
              <span className="material-symbols-outlined text-[14px]">
                {isCollapsed ? 'chevron_right' : 'expand_more'}
              </span>
            </button>
            <span className="material-symbols-outlined text-[14px] text-amber-500 shrink-0">
              folder
            </span>
            <span className="truncate font-semibold text-on-surface text-[11px] flex-1">
              {folder.name}
            </span>
            <button
              type="button"
              data-testid={`runner-add-folder-${folder.id}`}
              disabled={isRunning || descendantReqs.length === 0}
              onClick={() => addFolderToQueue(folder.id)}
              title="Add folder requests to Run Order"
              className="opacity-70 group-hover:opacity-100 p-0.5 rounded text-primary hover:bg-primary/15 cursor-pointer disabled:opacity-30"
            >
              <span className="material-symbols-outlined text-[15px]">playlist_add</span>
            </button>
          </div>
          {!isCollapsed && (
            <>
              {directReqs.map((r) => renderSidebarRequest(r, depth + 1))}
              {renderSidebarTree(folder.id, depth + 1)}
            </>
          )}
        </div>
      );
    });
  };

  // Compute graph node statuses for every step in resolvedQueue
  const graphNodes = resolvedQueue.map((entry, idx) => {
    const res = latestResultByQueueId.get(entry.queueId);
    let nodeStatus: NodeStatus = 'pending';
    if (runningQueueId === entry.queueId) {
      nodeStatus = 'running';
    } else if (res) {
      const is2xx = !res.error && res.status >= 200 && res.status < 300;
      nodeStatus = is2xx ? 'success' : 'error';
    }
    return { entry, idx, res, nodeStatus };
  });

  const greenCount = graphNodes.filter((n) => n.nodeStatus === 'success').length;
  const redCount = graphNodes.filter((n) => n.nodeStatus === 'error').length;
  const orangeCount = graphNodes.filter(
    (n) => n.nodeStatus === 'pending' || n.nodeStatus === 'running'
  ).length;

  return (
    <div
      data-testid="collection-runner-modal"
      className="fixed top-12 inset-x-0 bottom-0 z-50 bg-surface-container-high flex flex-col overflow-hidden text-xs animate-fade-in"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-b border-outline-variant/60 bg-surface-container shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-primary/10 flex items-center justify-center text-primary">
            <span className="material-symbols-outlined text-[18px]">play_circle</span>
          </div>
          <div>
            <h2 className="text-sm font-bold text-on-surface">
              Collection Runner — {targetTitle}
            </h2>
            <p className="text-[11px] text-on-surface-variant">
              Drag requests from left to Run Order, edit any step, and monitor the live flow graph
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {environments && environments.length > 0 && (
            <div ref={envDropdownRef} className="relative min-w-[140px]">
              {(() => {
                const activeColor = currentEnv?.color || '#3b82f6';
                return (
                  <button
                    type="button"
                    data-testid="runner-env-select"
                    disabled={isRunning}
                    onClick={() => setShowEnvDropdown((prev) => !prev)}
                    aria-haspopup="listbox"
                    aria-expanded={showEnvDropdown}
                    style={
                      currentEnv
                        ? {
                            backgroundColor: `${activeColor}1f`,
                            borderColor: `${activeColor}66`,
                            color: activeColor,
                          }
                        : undefined
                    }
                    className={`w-full flex items-center justify-between gap-1.5 border rounded-lg pl-2.5 pr-1.5 py-1 text-[11px] font-semibold focus:outline-none transition-colors cursor-pointer disabled:opacity-40 ${
                      currentEnv
                        ? 'hover:brightness-110'
                        : 'bg-surface-container-lowest hover:bg-surface-container-high border-outline-variant text-on-surface font-normal'
                    }`}
                  >
                    <span className="truncate">{currentEnv?.name || 'No Environment'}</span>
                    <span
                      className={`material-symbols-outlined text-[16px] shrink-0 transition-transform ${
                        currentEnv ? '' : 'text-on-surface-variant'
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
                  className="absolute left-0 right-0 top-full mt-1.5 bg-surface-container-high border border-outline-variant rounded-xl shadow-2xl z-50 py-1 max-h-60 overflow-y-auto animate-fade-in min-w-[160px]"
                >
                  <button
                    type="button"
                    role="option"
                    aria-selected={!selectedEnvId}
                    onClick={() => {
                      setSelectedEnvId(null);
                      onSelectEnvironment?.(null);
                      setShowEnvDropdown(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-1.5 text-xs text-left transition-colors cursor-pointer ${
                      !selectedEnvId
                        ? 'bg-primary/15 text-primary font-semibold'
                        : 'text-on-surface hover:bg-surface-container-highest'
                    }`}
                  >
                    <span className="truncate">No Environment</span>
                    {!selectedEnvId && (
                      <span className="material-symbols-outlined text-[14px] text-primary shrink-0">check</span>
                    )}
                  </button>

                  {environments.map((env) => {
                    const isSelected = env.id === selectedEnvId;
                    const itemColor = env.color || '#3b82f6';
                    return (
                      <button
                        key={env.id}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => {
                          setSelectedEnvId(env.id);
                          onSelectEnvironment?.(env.id);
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
          )}
          <button
            type="button"
            data-testid="runner-save-flow-btn"
            disabled={isRunning || resolvedQueue.length === 0}
            onClick={saveFlowToStorage}
            className="px-2.5 py-1 rounded-lg border border-outline-variant bg-surface-container-lowest hover:border-primary text-[11px] font-semibold text-on-surface flex items-center gap-1 cursor-pointer disabled:opacity-40"
          >
            <span className="material-symbols-outlined text-[14px] text-emerald-400">
              {flowSavedNotice ? 'check' : 'save'}
            </span>
            <span>{flowSavedNotice ? 'Saved!' : 'Save Flow'}</span>
          </button>

          <button
            type="button"
            data-testid="runner-share-btn"
            disabled={isRunning}
            onClick={() => setIsShareOpen(true)}
            className="px-2.5 py-1 rounded-lg border border-outline-variant bg-surface-container-lowest hover:border-primary text-[11px] font-semibold text-on-surface flex items-center gap-1 cursor-pointer disabled:opacity-40"
          >
            <span className="material-symbols-outlined text-[14px] text-primary">share</span>
            <span>Share</span>
          </button>

          <div className="inline-flex rounded-lg bg-surface-container-lowest border border-outline-variant p-0.5 text-[11px]">
            <button
              type="button"
              disabled={isRunning}
              onClick={() => setRunnerMode('functional')}
              className={`px-2 py-0.5 rounded-md font-semibold cursor-pointer ${
                runnerMode === 'functional' ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              Functional
            </button>
            <button
              type="button"
              disabled={isRunning}
              onClick={() => setRunnerMode('load')}
              className={`px-2 py-0.5 rounded-md font-semibold cursor-pointer ${
                runnerMode === 'load' ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              Load Test
            </button>
          </div>

          {runnerMode === 'functional' ? (
            <>
              <label className="flex items-center gap-1.5 text-[11px] text-on-surface-variant cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="runner-stop-on-error-checkbox"
                  checked={stopOnError}
                  onChange={(e) => setStopOnError(e.target.checked)}
                  disabled={isRunning}
                  className="accent-primary cursor-pointer"
                />
                <span className="font-semibold">Stop on non-2xx</span>
              </label>

              <label className="flex items-center gap-1.5 text-[11px] text-on-surface-variant">
                <span className="font-semibold">Iterations</span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={iterations}
                  onChange={(e) => setIterations(Math.max(1, parseInt(e.target.value || '1', 10)))}
                  disabled={isRunning}
                  className="w-14 px-2 py-1 bg-surface-container-lowest border border-outline-variant rounded-lg text-on-surface outline-none"
                />
              </label>
              <label className="flex items-center gap-1.5 text-[11px] text-on-surface-variant">
                <span className="font-semibold">Delay (ms)</span>
                <input
                  type="number"
                  min={0}
                  step={50}
                  value={delayMs}
                  onChange={(e) => setDelayMs(Math.max(0, parseInt(e.target.value || '0', 10)))}
                  disabled={isRunning}
                  className="w-16 px-2 py-1 bg-surface-container-lowest border border-outline-variant rounded-lg text-on-surface outline-none"
                />
              </label>
            </>
          ) : (
            <>
              <label className="flex items-center gap-1.5 text-[11px] text-on-surface-variant">
                <span className="font-semibold">VUs</span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={virtualUsers}
                  onChange={(e) => setVirtualUsers(Math.max(1, Math.min(100, parseInt(e.target.value || '1', 10))))}
                  disabled={isRunning}
                  className="w-14 px-2 py-1 bg-surface-container-lowest border border-outline-variant rounded-lg text-on-surface outline-none"
                />
              </label>
              <label className="flex items-center gap-1.5 text-[11px] text-on-surface-variant">
                <span className="font-semibold">Duration (s)</span>
                <input
                  type="number"
                  min={1}
                  max={300}
                  value={durationSec}
                  onChange={(e) => setDurationSec(Math.max(1, Math.min(300, parseInt(e.target.value || '10', 10))))}
                  disabled={isRunning}
                  className="w-16 px-2 py-1 bg-surface-container-lowest border border-outline-variant rounded-lg text-on-surface outline-none"
                />
              </label>
              <label className="flex items-center gap-1.5 text-[11px] text-on-surface-variant cursor-pointer">
                <input
                  type="checkbox"
                  checked={runLoadScripts}
                  onChange={(e) => setRunLoadScripts(e.target.checked)}
                  disabled={isRunning}
                  className="accent-primary cursor-pointer"
                />
                <span className="font-semibold">Run Scripts</span>
              </label>
            </>
          )}

          {isRunning ? (
            <button
              type="button"
              onClick={() => {
                stopRef.current = true;
              }}
              className="px-4 py-1.5 rounded-xl text-xs font-bold bg-error text-on-error flex items-center gap-1.5 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[15px]">stop</span>
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="button"
              data-testid="runner-start-btn"
              disabled={resolvedQueue.length === 0}
              onClick={handleRun}
              className="px-4 py-1.5 rounded-xl text-xs font-bold bg-primary hover:bg-primary/90 text-on-primary flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <span className="material-symbols-outlined text-[15px]">play_arrow</span>
              <span>Run {resolvedQueue.length} Request(s)</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high cursor-pointer"
            title="Close"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>
      </div>

      {/* 3-Column Body */}
      <div className="flex-1 grid grid-cols-1 md:grid-cols-12 divide-y md:divide-y-0 md:divide-x divide-outline-variant/60 overflow-hidden">
        {/* Column 1 (Left): Request Sidebar */}
        <div className="md:col-span-3 flex flex-col p-3 space-y-2.5 overflow-hidden bg-surface-container-low">
          <div className="flex items-center justify-between">
            <span className="font-bold text-on-surface">
              Requests ({runnableRequests.length})
            </span>
            <button
              type="button"
              data-testid="runner-add-all-btn"
              disabled={isRunning || runnableRequests.length === 0}
              onClick={addAllToQueue}
              className="text-[11px] font-semibold text-primary hover:underline cursor-pointer disabled:opacity-40"
            >
              + Add All
            </button>
          </div>

          <input
            type="text"
            data-testid="runner-search-input"
            value={sidebarQuery}
            onChange={(e) => setSidebarQuery(e.target.value)}
            placeholder="Search requests..."
            className="w-full px-2.5 py-1.5 bg-surface-container-lowest border border-outline-variant rounded-lg text-on-surface text-[11px] outline-none focus:border-primary"
          />

          <div className="flex-1 overflow-y-auto space-y-0.5 pr-1">
            {renderSidebarTree()}
            {!initialFolderId && rootRequests.map((r) => renderSidebarRequest(r, 0))}
            {runnableRequests.length === 0 && (
              <p className="text-center text-on-surface-variant py-6">
                No HTTP/GraphQL requests available.
              </p>
            )}
          </div>
        </div>

        {/* Column 2 (Middle): Run Order Drop Zone */}
        <div
          data-testid="runner-queue-dropzone"
          onDragOver={(e) => {
            if (!dragPayload || isRunning) return;
            e.preventDefault();
          }}
          onDrop={(e) => handleDropOnQueue(e)}
          className="md:col-span-4 flex flex-col p-3 space-y-2.5 overflow-hidden bg-surface-container-lowest/40"
        >
          {/* Test Suites Switcher */}
          <div className="bg-surface-container-low border border-outline-variant/60 rounded-xl p-2 space-y-1.5">
            <div className="flex items-center justify-between gap-1.5">
              {isRenamingSuite ? (
                <div className="flex items-center gap-1 flex-1">
                  <input
                    type="text"
                    data-testid="runner-rename-suite-input"
                    value={renameSuiteText}
                    onChange={(e) => setRenameSuiteText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleConfirmRenameSuite();
                      if (e.key === 'Escape') setIsRenamingSuite(false);
                    }}
                    className="flex-1 px-2 py-1 rounded-lg bg-surface-container-lowest border border-primary text-on-surface text-[11px] outline-none"
                    autoFocus
                  />
                  <button
                    type="button"
                    data-testid="runner-rename-suite-save-btn"
                    onClick={handleConfirmRenameSuite}
                    className="p-1 rounded text-emerald-400 hover:bg-emerald-500/10 cursor-pointer"
                    title="Save name"
                  >
                    <span className="material-symbols-outlined text-[14px]">check</span>
                  </button>
                </div>
              ) : (
                <select
                  data-testid="runner-suite-select"
                  disabled={isRunning}
                  value={activeSuiteId}
                  onChange={(e) => handleSelectSuite(e.target.value)}
                  className="flex-1 px-2 py-1 rounded-lg bg-surface-container-lowest border border-outline-variant text-on-surface text-[11px] font-semibold outline-none focus:border-primary"
                >
                  {suites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.id === activeSuiteId ? resolvedQueue.length : s.requestIds.length})
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                data-testid="runner-new-suite-btn"
                disabled={isRunning}
                onClick={handleCreateSuite}
                title="Create new test suite"
                className="px-2 py-1 rounded-lg bg-primary/15 text-primary hover:bg-primary/25 font-semibold text-[11px] flex items-center gap-0.5 cursor-pointer disabled:opacity-40 shrink-0"
              >
                <span className="material-symbols-outlined text-[13px]">add</span>
                <span>New Test</span>
              </button>

              {!isRenamingSuite && (
                <button
                  type="button"
                  data-testid="runner-rename-suite-btn"
                  disabled={isRunning}
                  onClick={() => {
                    setRenameSuiteText(activeSuite?.name || 'Test 1');
                    setIsRenamingSuite(true);
                  }}
                  title="Rename test suite"
                  className="p-1 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container cursor-pointer disabled:opacity-40 shrink-0"
                >
                  <span className="material-symbols-outlined text-[14px]">edit</span>
                </button>
              )}

              <button
                type="button"
                data-testid="runner-delete-suite-btn"
                disabled={isRunning || suites.length <= 1}
                onClick={handleDeleteSuite}
                title="Delete test suite"
                className="p-1 rounded-lg text-on-surface-variant hover:text-error hover:bg-error/10 cursor-pointer disabled:opacity-30 shrink-0"
              >
                <span className="material-symbols-outlined text-[14px]">delete</span>
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between">
            <span className="font-bold text-on-surface">
              Run Order ({resolvedQueue.length})
            </span>
            <button
              type="button"
              data-testid="runner-clear-queue-btn"
              disabled={isRunning || resolvedQueue.length === 0}
              onClick={() => {
                setQueue([]);
                setResults([]);
              }}
              className="text-[11px] text-on-surface-variant hover:text-error hover:underline cursor-pointer disabled:opacity-40"
            >
              Clear
            </button>
          </div>

          <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
            {resolvedQueue.length === 0 ? (
              <div className="h-full border-2 border-dashed border-outline-variant/60 rounded-xl flex flex-col items-center justify-center text-center p-6 text-on-surface-variant/70">
                <span className="material-symbols-outlined text-[28px] mb-1.5">drag_pan</span>
                <p className="font-medium text-on-surface-variant">Run Order is empty</p>
                <p className="text-[11px] mt-1">
                  Drag requests or folders from the left sidebar, or click + to add steps.
                </p>
              </div>
            ) : (
              resolvedQueue.map((entry, idx) => {
                const isTarget = dropTargetId === entry.queueId;
                return (
                  <div
                    key={entry.queueId}
                    data-testid={`runner-queue-item-${idx}`}
                    data-request-id={entry.requestId}
                    draggable={!isRunning}
                    onDragStart={(e) => startDrag(e, { kind: 'queue-item', id: entry.queueId })}
                    onDragOver={(e) => {
                      if (!dragPayload || isRunning) return;
                      e.preventDefault();
                      e.stopPropagation();
                      if (dropTargetId !== entry.queueId) setDropTargetId(entry.queueId);
                    }}
                    onDrop={(e) => handleDropOnQueue(e, entry.queueId)}
                    onDragEnd={() => {
                      setDragPayload(null);
                      setDropTargetId(null);
                    }}
                    className={`flex items-center gap-1.5 p-2 rounded-xl border transition-colors ${
                      isTarget
                        ? 'border-primary bg-primary/10'
                        : 'border-outline-variant/50 bg-surface-container-lowest hover:border-outline'
                    }`}
                  >
                    <span
                      title="Drag to reorder"
                      className="material-symbols-outlined text-[14px] text-on-surface-variant/60 cursor-grab active:cursor-grabbing shrink-0"
                    >
                      drag_indicator
                    </span>
                    <span className="text-[10px] font-mono text-on-surface-variant w-6 text-center shrink-0">
                      #{idx + 1}
                    </span>
                    <span className="font-mono font-bold text-[10px] w-10 text-primary shrink-0">
                      {entry.request.method}
                    </span>
                    <span className="truncate text-on-surface flex-1 font-medium">
                      {entry.request.name}
                    </span>
                    <div className="flex items-center shrink-0">
                      <button
                        type="button"
                        data-testid={`runner-edit-${idx}`}
                        disabled={isRunning}
                        onClick={() => openEditor(entry.request)}
                        title="Edit request"
                        className="p-0.5 rounded text-on-surface-variant hover:text-primary hover:bg-primary/10 disabled:opacity-25 cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[14px]">edit</span>
                      </button>
                      <button
                        type="button"
                        data-testid={`runner-move-up-${idx}`}
                        disabled={isRunning || idx === 0}
                        onClick={() => moveQueueItem(entry.queueId, -1)}
                        title="Move up"
                        className="p-0.5 rounded text-on-surface-variant hover:text-on-surface hover:bg-surface-container disabled:opacity-25 cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[14px]">
                          keyboard_arrow_up
                        </span>
                      </button>
                      <button
                        type="button"
                        data-testid={`runner-move-down-${idx}`}
                        disabled={isRunning || idx === resolvedQueue.length - 1}
                        onClick={() => moveQueueItem(entry.queueId, 1)}
                        title="Move down"
                        className="p-0.5 rounded text-on-surface-variant hover:text-on-surface hover:bg-surface-container disabled:opacity-25 cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[14px]">
                          keyboard_arrow_down
                        </span>
                      </button>
                      <button
                        type="button"
                        data-testid={`runner-remove-${idx}`}
                        disabled={isRunning}
                        onClick={() => removeFromQueue(entry.queueId)}
                        title="Remove"
                        className="p-0.5 rounded text-on-surface-variant hover:text-error hover:bg-error/10 disabled:opacity-25 cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[14px]">close</span>
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Column 3 (Right): Execution Flow Graph */}
        <div className="md:col-span-5 flex flex-col p-3 space-y-2.5 overflow-hidden bg-surface">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-on-surface">
              Test Flow Graph ({resolvedQueue.length})
            </span>
            <div className="flex items-center gap-1.5 text-[10px] font-semibold">
              <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-400">
                {orangeCount} Pending
              </span>
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400">
                {greenCount} 2xx OK
              </span>
              <span className="px-2 py-0.5 rounded-full bg-error/15 text-error">
                {redCount} Error
              </span>
            </div>
          </div>

          {/* Segmented Color Graph Bar */}
          {resolvedQueue.length > 0 && (
            <div className="h-2 w-full rounded-full overflow-hidden bg-surface-container flex">
              {graphNodes.map((n) => (
                <div
                  key={n.entry.queueId}
                  style={{ width: `${100 / graphNodes.length}%` }}
                  className={`h-full transition-colors duration-300 border-r border-surface last:border-r-0 ${
                    n.nodeStatus === 'success'
                      ? 'bg-emerald-500'
                      : n.nodeStatus === 'error'
                        ? 'bg-error'
                        : n.nodeStatus === 'running'
                          ? 'bg-primary animate-pulse'
                          : 'bg-amber-500'
                  }`}
                />
              ))}
            </div>
          )}

          {/* Flow Graph Nodes or Load Test Dashboard */}
          <div className="flex-1 overflow-y-auto pr-1">
            {runnerMode === 'load' ? (
              !loadSummary ? (
                <div className="h-full flex flex-col items-center justify-center text-center text-on-surface-variant/60 p-4">
                  <span className="material-symbols-outlined text-[28px] mb-1">speed</span>
                  <p>Configure VUs &amp; Duration above, then click Run to start Load Test.</p>
                </div>
              ) : (
                <div className="space-y-3 py-1">
                  <div className="grid grid-cols-2 gap-2">
                    <div className="p-2.5 rounded-xl bg-surface-container-lowest border border-outline-variant/60">
                      <div className="text-[10px] text-on-surface-variant uppercase">Throughput</div>
                      <div className="text-base font-bold text-primary">{loadSummary.rps} req/s</div>
                      <div className="text-[10px] text-on-surface-variant">{loadSummary.totalRequests} total ({loadSummary.elapsedSec}s)</div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-surface-container-lowest border border-outline-variant/60">
                      <div className="text-[10px] text-on-surface-variant uppercase">Error Rate</div>
                      <div className={`text-base font-bold ${loadSummary.errorRatePct > 0 ? 'text-error' : 'text-emerald-400'}`}>
                        {loadSummary.errorRatePct}%
                      </div>
                      <div className="text-[10px] text-on-surface-variant">{loadSummary.errorCount} failed / {loadSummary.successCount} ok</div>
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-surface-container-lowest border border-outline-variant/60 space-y-1.5">
                    <div className="text-[10px] font-semibold text-on-surface-variant uppercase">Latency Percentiles (ms)</div>
                    <div className="grid grid-cols-5 gap-1 text-center font-mono text-[11px]">
                      <div><div className="text-[9px] text-on-surface-variant">Avg</div><div className="font-bold text-on-surface">{loadSummary.avgMs}</div></div>
                      <div><div className="text-[9px] text-on-surface-variant">p50</div><div className="font-bold text-on-surface">{loadSummary.p50Ms}</div></div>
                      <div><div className="text-[9px] text-on-surface-variant">p90</div><div className="font-bold text-amber-400">{loadSummary.p90Ms}</div></div>
                      <div><div className="text-[9px] text-on-surface-variant">p95</div><div className="font-bold text-orange-400">{loadSummary.p95Ms}</div></div>
                      <div><div className="text-[9px] text-on-surface-variant">p99</div><div className="font-bold text-error">{loadSummary.p99Ms}</div></div>
                    </div>
                  </div>
                  {loadSummary.perEndpoint.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[10px] font-semibold text-on-surface-variant uppercase">Per Endpoint</div>
                      {loadSummary.perEndpoint.map((ep) => (
                        <div key={ep.requestId} className="p-2 rounded-lg bg-surface-container-lowest border border-outline-variant/50 flex items-center justify-between text-[11px]">
                          <div className="truncate pr-2">
                            <span className="font-mono font-bold text-primary mr-1.5">{ep.method}</span>
                            <span className="text-on-surface">{ep.requestName}</span>
                          </div>
                          <div className="font-mono text-[10px] text-on-surface-variant shrink-0">
                            {ep.count}x · avg {ep.avgMs}ms · p95 {ep.p95Ms}ms {ep.errors > 0 ? `· ${ep.errors} err` : ''}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            ) : graphNodes.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center text-on-surface-variant/60">
                <span className="material-symbols-outlined text-[28px] mb-1">account_tree</span>
                <p>Add requests to Run Order to visualize the test flow graph.</p>
              </div>
            ) : (
              <div className="flex flex-col items-stretch py-1">
                {graphNodes.map(({ entry, idx, res, nodeStatus }) => {
                  const isExp = expandedNodeKey === entry.queueId;

                  const nodeColorClass =
                    nodeStatus === 'success'
                      ? 'border-emerald-500/60 bg-emerald-500/10'
                      : nodeStatus === 'error'
                        ? 'border-error/70 bg-error/10'
                        : nodeStatus === 'running'
                          ? 'border-primary bg-primary/15'
                          : 'border-amber-500/50 bg-amber-500/10';

                  const dotColorClass =
                    nodeStatus === 'success'
                      ? 'bg-emerald-500 text-white'
                      : nodeStatus === 'error'
                        ? 'bg-error text-white'
                        : nodeStatus === 'running'
                          ? 'bg-primary text-on-primary animate-pulse'
                          : 'bg-amber-500 text-black';

                  return (
                    <React.Fragment key={entry.queueId}>
                      <div
                        data-testid={`runner-graph-node-${idx}`}
                        data-status={nodeStatus}
                        onClick={() => res && setExpandedNodeKey(isExp ? null : entry.queueId)}
                        className={`rounded-xl border p-2.5 transition-all ${nodeColorClass} ${
                          res ? 'cursor-pointer' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 ${dotColorClass}`}
                            >
                              {idx + 1}
                            </span>
                            <span className="font-mono font-bold text-[10px] text-primary shrink-0">
                              {entry.request.method}
                            </span>
                            <span className="font-semibold text-on-surface truncate">
                              {entry.request.name}
                            </span>
                          </div>

                          <div className="flex items-center gap-2 shrink-0 font-mono text-[10px]">
                            {nodeStatus === 'pending' && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-400 font-bold">
                                PENDING
                              </span>
                            )}
                            {nodeStatus === 'running' && (
                              <span className="px-1.5 py-0.5 rounded bg-primary/20 text-primary font-bold">
                                RUNNING...
                              </span>
                            )}
                            {res && (
                              <>
                                <span
                                  className={`px-1.5 py-0.5 rounded font-bold ${
                                    nodeStatus === 'success'
                                      ? 'bg-emerald-500/20 text-emerald-400'
                                      : 'bg-error/20 text-error'
                                  }`}
                                >
                                  {res.status || 'ERR'}
                                </span>
                                <span className="text-on-surface-variant">{res.timeMs} ms</span>
                              </>
                            )}
                          </div>
                        </div>

                        {(isExp || nodeStatus === 'error') && res && (
                          <div className="mt-2 pt-2 border-t border-outline-variant/40 space-y-1 text-[11px]">
                            <div className="font-mono text-[10px] text-on-surface-variant truncate">
                              {res.url}
                            </div>
                            {res.error && <div className="text-error font-medium">{res.error}</div>}
                            {res.tests.map((t, ti) => (
                              <div key={ti} className="flex items-start gap-1.5">
                                <span
                                  className={`material-symbols-outlined text-[14px] ${
                                    t.passed ? 'text-emerald-400' : 'text-error'
                                  }`}
                                >
                                  {t.passed ? 'check_circle' : 'cancel'}
                                </span>
                                <div>
                                  <span className="text-on-surface">{t.name}</span>
                                  {t.error && (
                                    <div className="text-error text-[10px]">{t.error}</div>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {idx < graphNodes.length - 1 && (
                        <div className="flex justify-center py-0.5">
                          <span
                            className={`material-symbols-outlined text-[16px] ${
                              nodeStatus === 'success'
                                ? 'text-emerald-500'
                                : nodeStatus === 'error'
                                  ? 'text-error'
                                  : 'text-amber-500/60'
                            }`}
                          >
                            arrow_downward
                          </span>
                        </div>
                      )}
                    </React.Fragment>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Inline Request Editor Overlay */}
      {editingDraft && (
        <div
          data-testid="runner-edit-modal"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          onClick={() => setEditingDraft(null)}
        >
          <div
            className="bg-surface-container-high border border-outline-variant rounded-2xl w-full max-w-2xl shadow-2xl flex flex-col max-h-[85vh] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between p-4 border-b border-outline-variant/60">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[18px] text-primary">edit</span>
                <h3 className="text-sm font-bold text-on-surface">
                  Edit Request — {editingDraft.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingDraft(null)}
                className="p-1 rounded-lg text-on-surface-variant hover:text-on-surface cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            <div className="flex items-center gap-1 px-4 pt-2 border-b border-outline-variant/60">
              {(['general', 'headers', 'body', 'scripts'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setEditTab(tab)}
                  className={`px-3 py-1.5 text-xs font-semibold capitalize border-b-2 transition-colors cursor-pointer ${
                    editTab === tab
                      ? 'border-primary text-primary'
                      : 'border-transparent text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>

            <div className="p-4 space-y-3 overflow-y-auto flex-1 text-xs">
              {editTab === 'general' && (
                <>
                  <div className="space-y-1">
                    <label className="font-semibold text-on-surface">Request Name</label>
                    <input
                      type="text"
                      value={editingDraft.name}
                      onChange={(e) =>
                        setEditingDraft({ ...editingDraft, name: e.target.value })
                      }
                      className="w-full px-3 py-1.5 rounded-xl bg-surface-container-lowest border border-outline-variant text-on-surface outline-none focus:border-primary"
                    />
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    <div className="space-y-1">
                      <label className="font-semibold text-on-surface">Method</label>
                      <select
                        value={editingDraft.method}
                        onChange={(e) =>
                          setEditingDraft({
                            ...editingDraft,
                            method: e.target.value as HttpMethod,
                          })
                        }
                        className="w-full px-2.5 py-1.5 rounded-xl bg-surface-container-lowest border border-outline-variant text-on-surface outline-none focus:border-primary"
                      >
                        {HTTP_METHODS.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="col-span-3 space-y-1">
                      <label className="font-semibold text-on-surface">URL</label>
                      <input
                        type="text"
                        data-testid="runner-edit-url-input"
                        value={editingDraft.url}
                        onChange={(e) =>
                          setEditingDraft({ ...editingDraft, url: e.target.value })
                        }
                        className="w-full px-3 py-1.5 rounded-xl bg-surface-container-lowest border border-outline-variant text-on-surface font-mono outline-none focus:border-primary"
                      />
                    </div>
                  </div>
                </>
              )}

              {editTab === 'headers' && (
                <div className="space-y-2">
                  {(editingDraft.headers || []).map((h, hi) => (
                    <div key={h.id || hi} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={h.enabled}
                        onChange={(e) => {
                          const next = [...(editingDraft.headers || [])];
                          next[hi] = { ...next[hi], enabled: e.target.checked };
                          setEditingDraft({ ...editingDraft, headers: next });
                        }}
                        className="accent-primary"
                      />
                      <input
                        type="text"
                        placeholder="Header"
                        value={h.key}
                        onChange={(e) => {
                          const next = [...(editingDraft.headers || [])];
                          next[hi] = { ...next[hi], key: e.target.value };
                          setEditingDraft({ ...editingDraft, headers: next });
                        }}
                        className="flex-1 px-2.5 py-1 rounded-lg bg-surface-container-lowest border border-outline-variant text-on-surface font-mono"
                      />
                      <input
                        type="text"
                        placeholder="Value"
                        value={h.value}
                        onChange={(e) => {
                          const next = [...(editingDraft.headers || [])];
                          next[hi] = { ...next[hi], value: e.target.value };
                          setEditingDraft({ ...editingDraft, headers: next });
                        }}
                        className="flex-1 px-2.5 py-1 rounded-lg bg-surface-container-lowest border border-outline-variant text-on-surface font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const next = (editingDraft.headers || []).filter((_, i) => i !== hi);
                          setEditingDraft({ ...editingDraft, headers: next });
                        }}
                        className="p-1 text-on-surface-variant hover:text-error cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[15px]">delete</span>
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      setEditingDraft({
                        ...editingDraft,
                        headers: [
                          ...(editingDraft.headers || []),
                          { id: `h-${Date.now()}`, key: '', value: '', enabled: true },
                        ],
                      })
                    }
                    className="text-primary font-semibold hover:underline cursor-pointer"
                  >
                    + Add Header
                  </button>
                </div>
              )}

              {editTab === 'body' && (
                <div className="space-y-1">
                  <label className="font-semibold text-on-surface">Raw Body</label>
                  <textarea
                    rows={10}
                    data-testid="runner-edit-body-input"
                    value={
                      editingDraft.body?.raw ??
                      editingDraft.body?.json ??
                      editingDraft.bodyContent ??
                      ''
                    }
                    onChange={(e) =>
                      setEditingDraft({
                        ...editingDraft,
                        bodyContent: e.target.value,
                        body: {
                          ...(editingDraft.body || { type: 'json' }),
                          raw: e.target.value,
                          json: e.target.value,
                        },
                      })
                    }
                    className="w-full p-3 rounded-xl bg-surface-container-lowest border border-outline-variant text-on-surface font-mono outline-none focus:border-primary"
                  />
                </div>
              )}

              {editTab === 'scripts' && (
                <div className="space-y-3">
                  <div className="space-y-1">
                    <label className="font-semibold text-on-surface">Pre-request Script</label>
                    <textarea
                      rows={5}
                      value={editingDraft.preRequestScript || ''}
                      onChange={(e) =>
                        setEditingDraft({ ...editingDraft, preRequestScript: e.target.value })
                      }
                      className="w-full p-2.5 rounded-xl bg-surface-container-lowest border border-outline-variant text-on-surface font-mono outline-none focus:border-primary"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-semibold text-on-surface">Test Script</label>
                    <textarea
                      rows={5}
                      value={editingDraft.testScript || ''}
                      onChange={(e) =>
                        setEditingDraft({ ...editingDraft, testScript: e.target.value })
                      }
                      className="w-full p-2.5 rounded-xl bg-surface-container-lowest border border-outline-variant text-on-surface font-mono outline-none focus:border-primary"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="p-4 border-t border-outline-variant/60 flex justify-end gap-2 bg-surface-container">
              <button
                type="button"
                onClick={() => setEditingDraft(null)}
                className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-on-surface-variant hover:text-on-surface cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="runner-edit-save-btn"
                onClick={saveEditor}
                className="px-4 py-1.5 rounded-xl text-xs font-bold bg-primary text-on-primary cursor-pointer"
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Environment Variables Editor Overlay */}
      {envDraft && (
        <div
          data-testid="runner-env-modal"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          onClick={() => setEnvDraft(null)}
        >
          <div
            className="bg-surface-container-high border border-outline-variant rounded-2xl w-full max-w-xl shadow-2xl flex flex-col max-h-[82vh] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between p-4 border-b border-outline-variant/60">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[18px] text-amber-500">tune</span>
                <h3 className="text-sm font-bold text-on-surface">
                  Environment — {envDraft.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEnvDraft(null)}
                className="p-1 rounded-lg text-on-surface-variant hover:text-on-surface cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            <div className="p-4 space-y-2 overflow-y-auto flex-1 text-xs">
              {(envDraft.variables || []).map((v: EnvironmentVariable, vi: number) => (
                <div key={v.id || vi} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={v.enabled}
                    onChange={(e) => {
                      const next = [...(envDraft.variables || [])];
                      next[vi] = { ...next[vi], enabled: e.target.checked };
                      setEnvDraft({ ...envDraft, variables: next });
                    }}
                    className="accent-primary"
                  />
                  <input
                    type="text"
                    placeholder="Variable key"
                    value={v.key}
                    onChange={(e) => {
                      const next = [...(envDraft.variables || [])];
                      next[vi] = { ...next[vi], key: e.target.value };
                      setEnvDraft({ ...envDraft, variables: next });
                    }}
                    className="flex-1 px-2.5 py-1 rounded-lg bg-surface-container-lowest border border-outline-variant text-on-surface font-mono"
                  />
                  <input
                    type="text"
                    placeholder="Value"
                    data-testid={`runner-env-val-${vi}`}
                    value={v.value}
                    onChange={(e) => {
                      const next = [...(envDraft.variables || [])];
                      next[vi] = { ...next[vi], value: e.target.value };
                      setEnvDraft({ ...envDraft, variables: next });
                    }}
                    className="flex-1 px-2.5 py-1 rounded-lg bg-surface-container-lowest border border-outline-variant text-on-surface font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const next = (envDraft.variables || []).filter((_, i) => i !== vi);
                      setEnvDraft({ ...envDraft, variables: next });
                    }}
                    className="p-1 text-on-surface-variant hover:text-error cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[15px]">delete</span>
                  </button>
                </div>
              ))}
              <button
                type="button"
                data-testid="runner-env-add-var-btn"
                onClick={() =>
                  setEnvDraft({
                    ...envDraft,
                    variables: [
                      ...(envDraft.variables || []),
                      { id: `ev-${Date.now()}`, key: '', value: '', enabled: true },
                    ],
                  })
                }
                className="text-primary font-semibold hover:underline cursor-pointer"
              >
                + Add Variable
              </button>
            </div>

            <div className="p-4 border-t border-outline-variant/60 flex justify-end gap-2 bg-surface-container">
              <button
                type="button"
                onClick={() => setEnvDraft(null)}
                className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-on-surface-variant hover:text-on-surface cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="runner-env-save-btn"
                onClick={saveEnvEditor}
                className="px-4 py-1.5 rounded-xl text-xs font-bold bg-primary text-on-primary cursor-pointer"
              >
                Save Environment
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Share & Import Flow Modal */}
      {isShareOpen && (
        <div
          data-testid="runner-share-modal"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          onClick={() => setIsShareOpen(false)}
        >
          <div
            className="bg-surface-container-high border border-outline-variant rounded-2xl w-full max-w-lg shadow-2xl flex flex-col max-h-[85vh] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between p-4 border-b border-outline-variant/60">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[18px] text-primary">share</span>
                <h3 className="text-sm font-bold text-on-surface">
                  Share &amp; Import Test Flow
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsShareOpen(false)}
                className="p-1 rounded-lg text-on-surface-variant hover:text-on-surface cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            <div className="p-4 space-y-4 overflow-y-auto text-xs">
              <div className="space-y-2">
                <div className="font-semibold text-on-surface">Export / Share Current Flow &amp; Results</div>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    data-testid="runner-share-copy-json-btn"
                    onClick={() => handleCopyShare('json')}
                    className="px-3 py-2 rounded-xl border border-outline-variant bg-surface-container-lowest hover:border-primary text-on-surface font-semibold cursor-pointer"
                  >
                    {shareCopied === 'json' ? 'Copied JSON!' : 'Copy JSON'}
                  </button>
                  <button
                    type="button"
                    data-testid="runner-share-copy-md-btn"
                    onClick={() => handleCopyShare('md')}
                    className="px-3 py-2 rounded-xl border border-outline-variant bg-surface-container-lowest hover:border-primary text-on-surface font-semibold cursor-pointer"
                  >
                    {shareCopied === 'md' ? 'Copied MD!' : 'Copy Markdown'}
                  </button>
                  <button
                    type="button"
                    data-testid="runner-share-download-btn"
                    onClick={() =>
                      downloadJsonFile(
                        `${targetTitle.replace(/[^a-zA-Z0-9_-]+/g, '_')}.koda-runner.json`,
                        buildShareFlowPayload()
                      )
                    }
                    className="px-3 py-2 rounded-xl bg-primary text-on-primary font-bold cursor-pointer"
                  >
                    Download .json
                  </button>
                </div>
              </div>

              <div className="border-t border-outline-variant/60 pt-3 space-y-2">
                <div className="font-semibold text-on-surface">Import Shared Flow JSON</div>
                <textarea
                  rows={5}
                  data-testid="runner-import-flow-textarea"
                  value={importFlowText}
                  onChange={(e) => setImportFlowText(e.target.value)}
                  placeholder="Paste shared .koda-runner.json content here..."
                  className="w-full p-2.5 rounded-xl bg-surface-container-lowest border border-outline-variant text-on-surface font-mono outline-none focus:border-primary"
                />
                {importFlowError && <div className="text-error text-[11px]">{importFlowError}</div>}
                <div className="flex justify-end">
                  <button
                    type="button"
                    data-testid="runner-import-flow-btn"
                    disabled={!importFlowText.trim()}
                    onClick={handleImportSharedFlow}
                    className="px-4 py-1.5 rounded-xl text-xs font-bold bg-primary text-on-primary cursor-pointer disabled:opacity-40"
                  >
                    Load Flow
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
