import React, { useState, useEffect } from 'react';
import { ApiRequestItem, Environment } from '../../types/request';
import {
  ListMonitors,
  SaveMonitor,
  DeleteMonitor,
  GetMonitorRuns,
  RunMonitorNow,
} from '../../../bindings/github.com/kodahq-cloud/api/app';
import { Events } from '@wailsio/runtime';
import { buildBackendAuthPayload } from '../../utils/authPayload';
import { stripJsonComments } from '../../utils/jsonComments';
import { loadTlsSettings } from '../../utils/tlsSettings';

interface MonitorsModalProps {
  isOpen: boolean;
  projectId: string;
  requests: ApiRequestItem[];
  activeEnvironment: Environment | null;
  onClose: () => void;
  showToast: (msg: string, type: 'success' | 'error' | 'info') => void;
}

interface MonitorItem {
  id: string;
  project_id: string;
  name: string;
  interval_sec: number;
  enabled: boolean;
  webhook_url?: string;
  last_run_at: number;
  last_status: string;
  last_summary: string;
  requests: { id: string; name: string; method: string; url: string; headers?: Record<string, string>; body?: string }[];
}

interface MonitorRunItem {
  id: string;
  monitor_id: string;
  status: string;
  total_requests: number;
  passed_requests: number;
  failed_requests: number;
  duration_ms: number;
  details_json: string;
  ran_at: number;
}

const INTERVAL_OPTIONS = [
  { label: 'Every 30 seconds', value: 30 },
  { label: 'Every 1 minute', value: 60 },
  { label: 'Every 5 minutes', value: 300 },
  { label: 'Every 15 minutes', value: 900 },
  { label: 'Every 1 hour', value: 3600 },
];

export const MonitorsModal: React.FC<MonitorsModalProps> = ({
  isOpen,
  projectId,
  requests,
  activeEnvironment,
  onClose,
  showToast,
}) => {
  const [monitors, setMonitors] = useState<MonitorItem[]>([]);
  const [selectedMonitorId, setSelectedMonitorId] = useState<string | null>(null);
  const [runs, setRuns] = useState<MonitorRunItem[]>([]);
  const [isCreating, setIsCreating] = useState(false);
  const [runningId, setRunningId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [intervalSec, setIntervalSec] = useState(300);
  const [webhookUrl, setWebhookUrl] = useState('');
  const [verifySSL, setVerifySSL] = useState(() => loadTlsSettings().verifySSL);
  const [expectedStatus, setExpectedStatus] = useState('');
  const [bodyContains, setBodyContains] = useState('');
  const [maxLatencyMs, setMaxLatencyMs] = useState('');
  const [selectedReqIds, setSelectedReqIds] = useState<Set<string>>(new Set());

  const httpRequests = requests.filter((r) => !r.protocol || r.protocol === 'rest' || r.protocol === 'graphql');

  const resolveEnv = (str: string): string => {
    if (!activeEnvironment?.variables) return str;
    let res = str;
    for (const v of activeEnvironment.variables) {
      if (v.enabled && v.key) {
        res = res.replace(new RegExp(`{{${v.key}}}`, 'g'), v.value || '');
      }
    }
    return res;
  };

  const loadMonitors = async () => {
    if (!projectId || typeof ListMonitors !== 'function') return;
    try {
      const list = await ListMonitors(projectId);
      const valid = (list || []).filter(Boolean) as MonitorItem[];
      setMonitors(valid);
      if (valid.length > 0 && !selectedMonitorId) {
        setSelectedMonitorId(valid[0].id);
      }
    } catch {
      // ignore in browser preview
    }
  };

  const loadRuns = async (monId: string) => {
    if (!monId || typeof GetMonitorRuns !== 'function') return;
    try {
      const list = await GetMonitorRuns(monId, 20);
      setRuns((list || []).filter(Boolean) as MonitorRunItem[]);
    } catch {
      setRuns([]);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    loadMonitors();
    const unsub = Events?.On?.('monitor:run-completed', (ev: any) => {
      const data = ev?.data ?? ev;
      if (data?.project_id === projectId) {
        loadMonitors();
        if (data?.monitor_id && data.monitor_id === selectedMonitorId) {
          loadRuns(data.monitor_id);
        }
      }
    });
    return () => {
      if (typeof unsub === 'function') unsub();
    };
  }, [isOpen, projectId]);

  useEffect(() => {
    if (isOpen && selectedMonitorId) {
      loadRuns(selectedMonitorId);
    }
  }, [isOpen, selectedMonitorId]);

  if (!isOpen) return null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || selectedReqIds.size === 0) {
      showToast('Monitor name and at least 1 request are required', 'error');
      return;
    }

    const reqSpecs = httpRequests
      .filter((r) => selectedReqIds.has(r.id))
      .map((r) => {
        const hdrs: Record<string, string> = {};
        (r.headers || []).forEach((h) => {
          if (h.enabled && h.key) hdrs[resolveEnv(h.key)] = resolveEnv(h.value || '');
        });
        let url = resolveEnv(r.url || '');
        if (url && !/^https?:\/\//i.test(url)) url = 'http://' + url;
        const backendAuth = buildBackendAuthPayload(r.auth, resolveEnv);
        const bType = r.body?.type || r.bodyType || 'none';
        const rType = r.body?.rawType || 'json';
        const rawBodyStr = resolveEnv(r.body?.raw ?? r.body?.json ?? r.bodyContent ?? '');
        const bodyStr = bType === 'json' || (bType === 'raw' && rType === 'json') ? stripJsonComments(rawBodyStr) : rawBodyStr;
        return {
          id: r.id,
          name: r.name || url,
          method: r.method || 'GET',
          url,
          headers: hdrs,
          body: bodyStr,
          verify_ssl: verifySSL,
          ...(expectedStatus.trim() ? { expected_status: Number(expectedStatus) } : {}),
          ...(bodyContains.trim() ? { body_contains: bodyContains.trim() } : {}),
          ...(maxLatencyMs.trim() ? { max_latency_ms: Number(maxLatencyMs) } : {}),
          ...(backendAuth ? { auth: backendAuth } : {}),
        };
      });

    try {
      const saved = await SaveMonitor({
        id: '',
        project_id: projectId,
        name: name.trim(),
        interval_sec: intervalSec,
        enabled: true,
        webhook_url: webhookUrl.trim(),
        requests: reqSpecs,
      } as any);
      showToast('Scheduled monitor created', 'success');
      setIsCreating(false);
      setName('');
      setWebhookUrl('');
      setSelectedReqIds(new Set());
      await loadMonitors();
      if (saved?.id) setSelectedMonitorId(saved.id);
    } catch (err: any) {
      showToast(err?.message || 'Failed to save monitor', 'error');
    }
  };

  const handleToggle = async (mon: MonitorItem) => {
    try {
      await SaveMonitor({ ...mon, enabled: !mon.enabled } as any);
      loadMonitors();
    } catch (err: any) {
      showToast(err?.message || 'Failed to toggle monitor', 'error');
    }
  };

  const handleSyncRequests = async (mon: MonitorItem) => {
    const byId = new Map(httpRequests.map((r) => [r.id, r]));
    const refreshed = (mon.requests || []).map((oldSpec: any) => {
      const live = byId.get(oldSpec.id);
      if (!live) return oldSpec;
      const hdrs: Record<string, string> = {};
      (live.headers || []).forEach((h) => {
        if (h.enabled && h.key) hdrs[resolveEnv(h.key)] = resolveEnv(h.value || '');
      });
      let url = resolveEnv(live.url || '');
      if (url && !/^https?:\/\//i.test(url)) url = 'http://' + url;
      const backendAuth = buildBackendAuthPayload(live.auth, resolveEnv);
      const bType = live.body?.type || live.bodyType || 'none';
      const rType = live.body?.rawType || 'json';
      const rawBodyStr = resolveEnv(live.body?.raw ?? live.body?.json ?? live.bodyContent ?? '');
      const bodyStr = bType === 'json' || (bType === 'raw' && rType === 'json') ? stripJsonComments(rawBodyStr) : rawBodyStr;
      return {
        ...oldSpec,
        name: live.name || url,
        method: live.method || 'GET',
        url,
        headers: hdrs,
        body: bodyStr,
        ...(backendAuth ? { auth: backendAuth } : {}),
      };
    });
    try {
      await SaveMonitor({ ...mon, requests: refreshed } as any);
      await loadMonitors();
      showToast('Monitor requests synced from collection', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to sync monitor requests', 'error');
    }
  };

  const handleRunNow = async (monId: string) => {
    setRunningId(monId);
    try {
      await RunMonitorNow(monId);
      await loadMonitors();
      if (selectedMonitorId === monId) await loadRuns(monId);
    } catch (err: any) {
      showToast(err?.message || 'Monitor run failed', 'error');
    } finally {
      setRunningId(null);
    }
  };

  const handleDelete = async (monId: string) => {
    try {
      await DeleteMonitor(monId);
      if (selectedMonitorId === monId) {
        setSelectedMonitorId(null);
        setRuns([]);
      }
      loadMonitors();
      showToast('Monitor deleted', 'info');
    } catch (err: any) {
      showToast(err?.message || 'Failed to delete monitor', 'error');
    }
  };

  const selectedMonitor = monitors.find((m) => m.id === selectedMonitorId) || null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl h-[78vh] bg-surface-container-high border border-outline-variant rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-outline-variant/60">
          <div className="flex items-center gap-2.5">
            <span className="material-symbols-outlined text-[20px] text-primary">schedule</span>
            <div>
              <h2 className="text-sm font-bold text-on-surface">Scheduled Monitors</h2>
              <p className="text-[11px] text-on-surface-variant">
                Periodically run endpoint health checks in the background with optional failure webhooks.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsCreating((v) => !v)}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-primary text-on-primary hover:bg-primary/90 cursor-pointer"
            >
              {isCreating ? 'Back to List' : '+ New Monitor'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>
        </div>

        {isCreating ? (
          <form onSubmit={handleCreate} className="flex-1 overflow-y-auto p-5 space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-[11px] font-semibold text-on-surface-variant mb-1">
                  Monitor Name *
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Production API Health"
                  className="w-full rounded-lg bg-surface-container-lowest border border-outline-variant px-3 py-2 text-xs text-on-surface"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-on-surface-variant mb-1">
                  Run Interval
                </label>
                <select
                  value={intervalSec}
                  onChange={(e) => setIntervalSec(Number(e.target.value))}
                  className="w-full rounded-lg bg-surface-container-lowest border border-outline-variant px-3 py-2 text-xs text-on-surface"
                >
                  {INTERVAL_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-on-surface-variant mb-1">
                Failure Webhook URL (optional)
              </label>
              <input
                type="url"
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
                placeholder="https://hooks.slack.com/services/..."
                className="w-full rounded-lg bg-surface-container-lowest border border-outline-variant px-3 py-2 text-xs font-mono text-on-surface"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-on-surface cursor-pointer">
              <input
                type="checkbox"
                checked={verifySSL}
                onChange={(e) => setVerifySSL(e.target.checked)}
                className="accent-primary"
              />
              <span>Verify SSL Certificates</span>
            </label>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-on-surface-variant mb-1">
                  Expected Status (optional)
                </label>
                <input
                  type="number"
                  value={expectedStatus}
                  onChange={(e) => setExpectedStatus(e.target.value)}
                  placeholder="200 (default 2xx-3xx)"
                  className="w-full rounded-lg bg-surface-container-lowest border border-outline-variant px-2.5 py-1.5 text-xs font-mono text-on-surface"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-on-surface-variant mb-1">
                  Body Contains (optional)
                </label>
                <input
                  type="text"
                  value={bodyContains}
                  onChange={(e) => setBodyContains(e.target.value)}
                  placeholder='"ok":true'
                  className="w-full rounded-lg bg-surface-container-lowest border border-outline-variant px-2.5 py-1.5 text-xs font-mono text-on-surface"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-on-surface-variant mb-1">
                  Max Latency ms (optional)
                </label>
                <input
                  type="number"
                  value={maxLatencyMs}
                  onChange={(e) => setMaxLatencyMs(e.target.value)}
                  placeholder="1000"
                  className="w-full rounded-lg bg-surface-container-lowest border border-outline-variant px-2.5 py-1.5 text-xs font-mono text-on-surface"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-on-surface-variant mb-1.5">
                Select Requests to Monitor ({selectedReqIds.size} selected) *
              </label>
              <div className="max-h-52 overflow-y-auto rounded-xl border border-outline-variant bg-surface-container-lowest divide-y divide-outline-variant/40">
                {httpRequests.length === 0 ? (
                  <div className="p-4 text-center text-xs text-on-surface-variant">
                    No HTTP/GraphQL requests in this project.
                  </div>
                ) : (
                  httpRequests.map((req) => (
                    <label
                      key={req.id}
                      className="flex items-center gap-2.5 px-3 py-2 text-xs cursor-pointer hover:bg-surface-container"
                    >
                      <input
                        type="checkbox"
                        checked={selectedReqIds.has(req.id)}
                        onChange={() => {
                          setSelectedReqIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(req.id)) next.delete(req.id);
                            else next.add(req.id);
                            return next;
                          });
                        }}
                        className="accent-primary"
                      />
                      <span className="font-mono font-bold text-[10px] text-primary w-14">{req.method}</span>
                      <span className="text-on-surface font-medium truncate">{req.name}</span>
                      <span className="text-on-surface-variant font-mono text-[10px] truncate ml-auto">
                        {req.url}
                      </span>
                    </label>
                  ))
                )}
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                className="px-4 py-2 rounded-xl text-xs font-bold bg-primary text-on-primary hover:bg-primary/90 cursor-pointer"
              >
                Create Scheduled Monitor
              </button>
            </div>
          </form>
        ) : (
          <div className="flex-1 grid grid-cols-12 divide-x divide-outline-variant/60 overflow-hidden">
            {/* Left: Monitors List */}
            <div className="col-span-5 overflow-y-auto p-3 space-y-2">
              {monitors.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center text-xs text-on-surface-variant/70 p-4">
                  <span className="material-symbols-outlined text-[28px] mb-1">monitor_heart</span>
                  <p>No monitors configured yet. Click "+ New Monitor" to create one.</p>
                </div>
              ) : (
                monitors.map((mon) => (
                  <div
                    key={mon.id}
                    onClick={() => setSelectedMonitorId(mon.id)}
                    className={`p-3 rounded-xl border cursor-pointer transition-all ${
                      selectedMonitorId === mon.id
                        ? 'border-primary bg-primary/10'
                        : 'border-outline-variant/50 bg-surface-container-lowest hover:border-outline-variant'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-on-surface truncate">{mon.name}</span>
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded uppercase ${
                          mon.last_status === 'passed'
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : mon.last_status === 'failed'
                              ? 'bg-error/15 text-error'
                              : 'bg-surface-container-high text-on-surface-variant'
                        }`}
                      >
                        {mon.last_status || 'pending'}
                      </span>
                    </div>
                    <div className="text-[10px] text-on-surface-variant mt-1 flex items-center justify-between">
                      <span>Every {mon.interval_sec}s · {mon.requests?.length || 0} reqs</span>
                      <span>{mon.last_summary || 'Never run'}</span>
                    </div>
                    <div className="flex items-center gap-1.5 mt-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRunNow(mon.id);
                        }}
                        disabled={runningId === mon.id}
                        className="px-2 py-0.5 rounded text-[10px] font-semibold bg-primary/15 text-primary hover:bg-primary/25 cursor-pointer"
                      >
                        {runningId === mon.id ? 'Running...' : 'Run Now'}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggle(mon);
                        }}
                        className="px-2 py-0.5 rounded text-[10px] font-semibold bg-surface-container-high text-on-surface-variant cursor-pointer"
                      >
                        {mon.enabled ? 'Pause' : 'Resume'}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSyncRequests(mon);
                        }}
                        className="px-2 py-0.5 rounded text-[10px] font-semibold bg-surface-container-high text-on-surface-variant hover:text-primary cursor-pointer"
                        title="Sync latest URL, headers & body from collection"
                      >
                        Sync
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDelete(mon.id);
                        }}
                        className="px-2 py-0.5 rounded text-[10px] font-semibold text-red-400 hover:bg-red-500/10 ml-auto cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Right: Run History */}
            <div className="col-span-7 overflow-y-auto p-4 space-y-2.5">
              <div className="text-xs font-bold text-on-surface">
                {selectedMonitor ? `Run History — ${selectedMonitor.name}` : 'Select a monitor'}
              </div>
              {selectedMonitor && runs.length === 0 && (
                <div className="text-xs text-on-surface-variant py-6 text-center">
                  No runs recorded yet. Click "Run Now" to trigger immediately.
                </div>
              )}
              {runs.map((r) => (
                <div
                  key={r.id}
                  className="p-2.5 rounded-xl bg-surface-container-lowest border border-outline-variant/50 flex items-center justify-between text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        r.status === 'passed' ? 'bg-emerald-400' : 'bg-error'
                      }`}
                    />
                    <span className="font-semibold capitalize text-on-surface">{r.status}</span>
                    <span className="text-on-surface-variant text-[11px]">
                      {r.passed_requests}/{r.total_requests} passed · {r.duration_ms}ms
                    </span>
                  </div>
                  <span className="text-[10px] font-mono text-on-surface-variant">
                    {new Date(r.ran_at * 1000).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
