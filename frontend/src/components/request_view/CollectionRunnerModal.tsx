import React, { useState, useRef, useMemo } from 'react';
import { ApiFolder, ApiRequestItem, Environment } from '../../types/request';
import { ExecuteHttpRequest } from '../../../bindings/github.com/kodahq-cloud/api/app';
import { runPreRequestScript, runTestScript, TestResultItem } from '../../utils/testRunner';

interface RunnerResultRow {
  key: string;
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

interface CollectionRunnerModalProps {
  isOpen: boolean;
  projectId: string;
  projectName: string;
  folders: ApiFolder[];
  requests: ApiRequestItem[];
  initialFolderId?: string | null;
  activeEnvironment: Environment | null;
  onUpdateEnvironment?: (env: Environment) => void;
  onClose: () => void;
}

export const CollectionRunnerModal: React.FC<CollectionRunnerModalProps> = ({
  isOpen,
  projectId,
  projectName,
  folders,
  requests,
  initialFolderId,
  activeEnvironment,
  onUpdateEnvironment,
  onClose,
}) => {
  const runnableRequests = useMemo(() => {
    return requests.filter((r) => {
      if (r.protocol && r.protocol !== 'rest' && r.protocol !== 'graphql') return false;
      if (initialFolderId) {
        return (r.folderId || r.folder_id) === initialFolderId;
      }
      return true;
    });
  }, [requests, initialFolderId]);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => new Set(runnableRequests.map((r) => r.id))
  );
  const [iterations, setIterations] = useState(1);
  const [delayMs, setDelayMs] = useState(0);
  const [isRunning, setIsRunning] = useState(false);
  const [results, setResults] = useState<RunnerResultRow[]>([]);
  const [expandedRow, setExpandedRow] = useState<string | null>(null);
  const stopRef = useRef(false);

  if (!isOpen) return null;

  const targetTitle = initialFolderId
    ? folders.find((f) => f.id === initialFolderId)?.name || 'Folder'
    : projectName || 'Collection';

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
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

  const handleRun = async () => {
    const queue = runnableRequests.filter((r) => selectedIds.has(r.id));
    if (queue.length === 0) return;

    stopRef.current = false;
    setIsRunning(true);
    setResults([]);

    let workingEnv: Environment | null = activeEnvironment
      ? JSON.parse(JSON.stringify(activeEnvironment))
      : null;

    const totalIter = Math.max(1, Math.min(50, iterations));

    for (let iter = 1; iter <= totalIter; iter++) {
      let idx = 0;
      let stepsInIter = 0;
      const maxSteps = queue.length * 5; // safety guard against infinite setNextRequest loops

      while (idx < queue.length && stepsInIter < maxSteps) {
        if (stopRef.current) break;
        stepsInIter++;

        const req = queue[idx];
        const rowKey = `${iter}-${stepsInIter}-${req.id}`;

        // Build headers, URL, body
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

        // Apply auth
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

        let bodyStr = resolveText(req.body?.raw ?? req.body?.json ?? req.bodyContent ?? '', workingEnv);
        if (req.protocol === 'graphql' || req.body?.type === 'graphql') {
          const q = resolveText(req.body?.graphql?.query || req.body?.graphqlQuery || '', workingEnv);
          let vars: any = {};
          try {
            const rawVars = resolveText(req.body?.graphql?.variables || req.body?.graphqlVariables || '', workingEnv);
            if (rawVars.trim()) vars = JSON.parse(rawVars);
          } catch {}
          bodyStr = JSON.stringify({ query: q, variables: vars });
          if (!Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) {
            headers['Content-Type'] = 'application/json';
          }
        }

        let nextRequestTarget: string | null | undefined = undefined;

        try {
          // 1. Pre-request script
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

          // 2. Execute HTTP request
          const start = Date.now();
          let status = 0;
          let statusText = '';
          let resBody = '';
          let resHeaders: Record<string, string> = {};
          let timeMs = 0;
          let sizeBytes = 0;

          if (typeof ExecuteHttpRequest === 'function') {
            const res = await ExecuteHttpRequest({
              request_id: req.id,
              project_id: projectId,
              method: req.method || 'GET',
              url: urlStr,
              headers,
              body: bodyStr,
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

          // 3. Test script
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

          setResults((prev) => [
            ...prev,
            {
              key: rowKey,
              iteration: iter,
              requestId: req.id,
              requestName: req.name,
              method: req.method || 'GET',
              url: urlStr,
              status,
              timeMs,
              tests,
            },
          ]);
        } catch (err: any) {
          setResults((prev) => [
            ...prev,
            {
              key: rowKey,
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

        if (nextRequestTarget === null) {
          break;
        } else if (typeof nextRequestTarget === 'string' && nextRequestTarget.trim()) {
          const jumpIdx = queue.findIndex(
            (r) => r.id === nextRequestTarget || r.name.toLowerCase() === nextRequestTarget!.toLowerCase()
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

    setIsRunning(false);
  };

  const totalPassedTests = results.reduce((acc, r) => acc + r.tests.filter((t) => t.passed).length, 0);
  const totalFailedTests = results.reduce((acc, r) => acc + r.tests.filter((t) => !t.passed).length, 0);

  return (
    <div
      data-testid="collection-runner-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-surface-container-high border border-outline-variant rounded-2xl w-full max-w-4xl shadow-2xl flex flex-col max-h-[88vh] overflow-hidden text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-outline-variant/60">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-primary/10 flex items-center justify-center text-primary">
              <span className="material-symbols-outlined text-[18px]">play_circle</span>
            </div>
            <div>
              <h2 className="text-sm font-bold text-on-surface">Collection Runner — {targetTitle}</h2>
              <p className="text-[11px] text-on-surface-variant">
                Run requests sequentially with active environment, pre-request scripts, and assertions
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 grid grid-cols-1 md:grid-cols-12 divide-y md:divide-y-0 md:divide-x divide-outline-variant/60 overflow-hidden">
          {/* Left: Queue & Options */}
          <div className="md:col-span-5 flex flex-col p-4 space-y-3 overflow-hidden bg-surface-container-lowest/40">
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] font-semibold text-on-surface-variant">Iterations</span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={iterations}
                  onChange={(e) => setIterations(Math.max(1, parseInt(e.target.value || '1', 10)))}
                  disabled={isRunning}
                  className="w-full px-2.5 py-1.5 bg-surface-container-lowest border border-outline-variant rounded-lg text-on-surface outline-none"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] font-semibold text-on-surface-variant">Delay (ms)</span>
                <input
                  type="number"
                  min={0}
                  step={50}
                  value={delayMs}
                  onChange={(e) => setDelayMs(Math.max(0, parseInt(e.target.value || '0', 10)))}
                  disabled={isRunning}
                  className="w-full px-2.5 py-1.5 bg-surface-container-lowest border border-outline-variant rounded-lg text-on-surface outline-none"
                />
              </label>
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="font-semibold text-on-surface">
                Run Order ({selectedIds.size}/{runnableRequests.length})
              </span>
              <div className="flex items-center gap-2 text-[11px]">
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => setSelectedIds(new Set(runnableRequests.map((r) => r.id)))}
                  className="text-primary hover:underline cursor-pointer"
                >
                  Select All
                </button>
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => setSelectedIds(new Set())}
                  className="text-on-surface-variant hover:underline cursor-pointer"
                >
                  Clear
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto space-y-1 pr-1">
              {runnableRequests.map((r) => (
                <label
                  key={r.id}
                  className="flex items-center gap-2 p-2 rounded-lg border border-outline-variant/40 bg-surface-container-lowest hover:border-outline cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={selectedIds.has(r.id)}
                    onChange={() => toggleSelect(r.id)}
                    disabled={isRunning}
                    className="accent-primary cursor-pointer"
                  />
                  <span className="font-mono font-bold text-[10px] w-11 text-primary shrink-0">{r.method}</span>
                  <span className="truncate text-on-surface flex-1">{r.name}</span>
                </label>
              ))}
              {runnableRequests.length === 0 && (
                <p className="text-center text-on-surface-variant py-6">No HTTP/GraphQL requests to run.</p>
              )}
            </div>
          </div>

          {/* Right: Live Results */}
          <div className="md:col-span-7 flex flex-col p-4 space-y-3 overflow-hidden bg-surface">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <span className="font-bold text-on-surface">Results ({results.length})</span>
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 font-semibold text-[10px]">
                  {totalPassedTests} Passed
                </span>
                <span className="px-2 py-0.5 rounded-full bg-error/15 text-error font-semibold text-[10px]">
                  {totalFailedTests} Failed
                </span>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {results.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center text-on-surface-variant/60">
                  <span className="material-symbols-outlined text-[28px] mb-1">playlist_play</span>
                  <p>Click &quot;Run&quot; to execute selected requests in sequence.</p>
                </div>
              ) : (
                results.map((row) => {
                  const hasFail = Boolean(row.error) || row.tests.some((t) => !t.passed);
                  const isExp = expandedRow === row.key;
                  return (
                    <div
                      key={row.key}
                      className={`rounded-xl border p-2.5 transition-colors ${
                        hasFail ? 'border-error/40 bg-error/5' : 'border-outline-variant/60 bg-surface-container-lowest'
                      }`}
                    >
                      <div
                        className="flex items-center justify-between gap-2 cursor-pointer"
                        onClick={() => setExpandedRow(isExp ? null : row.key)}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-[10px] text-on-surface-variant font-mono">#{row.iteration}</span>
                          <span className="font-mono font-bold text-[10px] text-primary">{row.method}</span>
                          <span className="font-semibold text-on-surface truncate">{row.requestName}</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 font-mono text-[10px]">
                          <span
                            className={`px-1.5 py-0.5 rounded font-bold ${
                              row.status >= 200 && row.status < 300
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : 'bg-error/15 text-error'
                            }`}
                          >
                            {row.status || 'ERR'}
                          </span>
                          <span className="text-on-surface-variant">{row.timeMs} ms</span>
                          {row.tests.length > 0 && (
                            <span className="text-on-surface-variant">
                              ({row.tests.filter((t) => t.passed).length}/{row.tests.length})
                            </span>
                          )}
                        </div>
                      </div>
                      {(isExp || row.error) && (
                        <div className="mt-2 pt-2 border-t border-outline-variant/40 space-y-1 text-[11px]">
                          <div className="font-mono text-[10px] text-on-surface-variant truncate">{row.url}</div>
                          {row.error && <div className="text-error">{row.error}</div>}
                          {row.tests.map((t, ti) => (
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
                                {t.error && <div className="text-error text-[10px]">{t.error}</div>}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-outline-variant/60 flex items-center justify-end gap-2 bg-surface-container">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high cursor-pointer"
          >
            Close
          </button>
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
              disabled={selectedIds.size === 0}
              onClick={handleRun}
              className="px-4 py-1.5 rounded-xl text-xs font-bold bg-primary hover:bg-primary/90 text-on-primary flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <span className="material-symbols-outlined text-[15px]">play_arrow</span>
              <span>Run {selectedIds.size} Request(s)</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
