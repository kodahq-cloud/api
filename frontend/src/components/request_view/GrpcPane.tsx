import React, { useState } from 'react';
import { ApiRequestItem, Environment, KeyValuePair, VariableHoverState } from '../../types/request';
import { VariableHighlightInput } from './VariableHighlightInput';
import { CodeEditor } from '../CodeEditor';
import { useI18n } from '../../utils/i18n';
import { ExecuteHttpRequest } from '../../../bindings/github.com/kodahq-cloud/api/app';
import { generateUUID } from '../../utils/uuid';

interface GrpcPaneProps {
  request: ApiRequestItem;
  activeEnvironment: Environment | null;
  onUpdateRequest: (updates: Partial<ApiRequestItem>) => void;
  onHoverVar: (hover: VariableHoverState | null) => void;
}

const GRPC_STATUS_MAP: Record<number, { name: string; color: string; desc: string }> = {
  0: { name: 'OK', color: 'text-emerald-400 bg-emerald-500/15 border-emerald-500/30', desc: 'Success' },
  1: { name: 'CANCELLED', color: 'text-amber-400 bg-amber-500/15 border-amber-500/30', desc: 'Operation cancelled' },
  2: { name: 'UNKNOWN', color: 'text-rose-400 bg-rose-500/15 border-rose-500/30', desc: 'Unknown error' },
  3: { name: 'INVALID_ARGUMENT', color: 'text-amber-400 bg-amber-500/15 border-amber-500/30', desc: 'Client specified an invalid argument' },
  4: { name: 'DEADLINE_EXCEEDED', color: 'text-amber-400 bg-amber-500/15 border-amber-500/30', desc: 'Deadline expired before operation completed' },
  5: { name: 'NOT_FOUND', color: 'text-amber-400 bg-amber-500/15 border-amber-500/30', desc: 'Requested entity was not found' },
  6: { name: 'ALREADY_EXISTS', color: 'text-amber-400 bg-amber-500/15 border-amber-500/30', desc: 'Entity already exists' },
  7: { name: 'PERMISSION_DENIED', color: 'text-rose-400 bg-rose-500/15 border-rose-500/30', desc: 'Caller does not have permission' },
  8: { name: 'RESOURCE_EXHAUSTED', color: 'text-amber-400 bg-amber-500/15 border-amber-500/30', desc: 'Quota or rate limit exhausted' },
  9: { name: 'FAILED_PRECONDITION', color: 'text-amber-400 bg-amber-500/15 border-amber-500/30', desc: 'System is not in a state required for execution' },
  10: { name: 'ABORTED', color: 'text-amber-400 bg-amber-500/15 border-amber-500/30', desc: 'Operation was aborted' },
  11: { name: 'OUT_OF_RANGE', color: 'text-amber-400 bg-amber-500/15 border-amber-500/30', desc: 'Operation attempted past valid range' },
  12: { name: 'UNIMPLEMENTED', color: 'text-purple-400 bg-purple-500/15 border-purple-500/30', desc: 'Operation is not implemented or supported' },
  13: { name: 'INTERNAL', color: 'text-rose-400 bg-rose-500/15 border-rose-500/30', desc: 'Internal system error' },
  14: { name: 'UNAVAILABLE', color: 'text-rose-400 bg-rose-500/15 border-rose-500/30', desc: 'Service is currently unavailable' },
  15: { name: 'DATA_LOSS', color: 'text-rose-400 bg-rose-500/15 border-rose-500/30', desc: 'Unrecoverable data loss or corruption' },
  16: { name: 'UNAUTHENTICATED', color: 'text-amber-400 bg-amber-500/15 border-amber-500/30', desc: 'Request does not have valid authentication' },
};

export const GrpcPane: React.FC<GrpcPaneProps> = ({
  request,
  activeEnvironment,
  onUpdateRequest,
  onHoverVar,
}) => {
  const { t } = useI18n();
  const [activeSubTab, setActiveSubTab] = useState<'message' | 'metadata'>('message');
  const [isLoading, setIsLoading] = useState(false);
  const [responseResult, setResponseResult] = useState<{
    grpcCode: number;
    statusText: string;
    body: string;
    headers: Record<string, string>;
    timeMs: number;
    sizeBytes: number;
  } | null>(null);

  const resolveEnv = (text?: string): string => {
    if (!text || !activeEnvironment?.variables) return text || '';
    let res = text;
    for (const v of activeEnvironment.variables) {
      if (v.enabled && v.key) {
        res = res.replace(new RegExp(`{{${v.key}}}`, 'g'), v.value || '');
      }
    }
    return res;
  };

  const headers = request.headers || [];
  const requestBody = request.bodyContent || '';

  const handleAddHeader = () => {
    const newHeader: KeyValuePair = {
      id: generateUUID(),
      key: '',
      value: '',
      enabled: true,
    };
    onUpdateRequest({ headers: [...headers, newHeader] });
  };

  const handleUpdateHeader = (id: string, updates: Partial<KeyValuePair>) => {
    const updated = headers.map((h) => (h.id === id ? { ...h, ...updates } : h));
    onUpdateRequest({ headers: updated });
  };

  const handleDeleteHeader = (id: string) => {
    onUpdateRequest({ headers: headers.filter((h) => h.id !== id) });
  };

  const handleInvoke = async () => {
    let targetUrl = resolveEnv(request.url).trim();
    if (!targetUrl) return;

    // Normalize grpc:// to http:// for HTTP/2 & gRPC-Web transport
    if (targetUrl.startsWith('grpc://')) {
      targetUrl = targetUrl.replace('grpc://', 'http://');
    }

    setIsLoading(true);
    setResponseResult(null);
    const startTime = Date.now();

    const reqHeaders: Record<string, string> = {
      'Content-Type': 'application/grpc+proto',
      'Accept': 'application/grpc+proto, application/json',
    };

    headers
      .filter((h) => h.enabled && h.key)
      .forEach((h) => {
        reqHeaders[h.key] = resolveEnv(h.value);
      });

    try {
      let resBody = '';
      let status = 0;
      let resHeaders: Record<string, string> = {};
      let sizeBytes = 0;

      if (typeof ExecuteHttpRequest === 'function') {
        const res = await ExecuteHttpRequest({
          method: 'POST',
          url: targetUrl,
          headers: reqHeaders,
          body: resolveEnv(requestBody),
        });
        status = res?.status || 0;
        resBody = res?.body || '';
        resHeaders = (res?.headers || {}) as Record<string, string>;
        sizeBytes = res?.size_bytes || (res?.body ? new Blob([res.body]).size : 0);
      } else {
        const fetchRes = await fetch(targetUrl, {
          method: 'POST',
          headers: reqHeaders,
          body: resolveEnv(requestBody),
        });
        status = fetchRes.status;
        resBody = await fetchRes.text();
        sizeBytes = new Blob([resBody]).size;
      }

      const elapsed = Date.now() - startTime;

      // Extract grpc-status header if present, else infer from HTTP status
      const grpcStatusHeader = resHeaders['grpc-status'] || resHeaders['Grpc-Status'];
      let grpcCode = grpcStatusHeader !== undefined ? parseInt(grpcStatusHeader, 10) : 0;
      if (isNaN(grpcCode)) {
        grpcCode = status >= 200 && status < 300 ? 0 : status === 401 ? 16 : status === 404 ? 5 : 2;
      }

      setResponseResult({
        grpcCode,
        statusText: GRPC_STATUS_MAP[grpcCode]?.name || 'UNKNOWN',
        body: resBody,
        headers: resHeaders,
        timeMs: elapsed,
        sizeBytes,
      });
    } catch (err: any) {
      setResponseResult({
        grpcCode: 14, // UNAVAILABLE
        statusText: 'UNAVAILABLE',
        body: JSON.stringify({ error: err?.message || 'Failed to connect to gRPC server' }, null, 2),
        headers: {},
        timeMs: Date.now() - startTime,
        sizeBytes: 0,
      });
    } finally {
      setIsLoading(false);
    }
  };

  const statusInfo = responseResult ? GRPC_STATUS_MAP[responseResult.grpcCode] || GRPC_STATUS_MAP[2] : null;

  return (
    <div className="flex flex-col h-full overflow-hidden bg-surface text-xs select-none">
      {/* Top Address & Invoke Bar */}
      <div className="p-3 border-b border-outline-variant/60 bg-surface-container-low flex items-center gap-3">
        <div className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-purple-500/10 border border-purple-500/30 text-purple-400 font-mono font-bold text-xs">
          gRPC
        </div>

        <div className="flex-1">
          <VariableHighlightInput
            value={request.url || ''}
            onChange={(url) => onUpdateRequest({ url })}
            activeEnvironment={activeEnvironment}
            onHoverVar={onHoverVar}
            placeholder="grpc://localhost:50051/api.UserService/GetUser or {{grpc_url}}"
            className="py-1.5 px-3 bg-surface-container-lowest border border-outline-variant rounded-xl font-mono text-xs text-on-surface w-full"
          />
        </div>

        <button
          type="button"
          data-testid="grpc-invoke-btn"
          disabled={isLoading || !request.url?.trim()}
          onClick={handleInvoke}
          className={`px-5 py-2 rounded-xl font-bold flex items-center gap-1.5 transition-all ${
            !isLoading && request.url?.trim()
              ? 'bg-primary hover:bg-primary/90 text-on-primary shadow-xs cursor-pointer'
              : 'bg-surface-container-highest text-on-surface-variant/40 cursor-not-allowed'
          }`}
        >
          {isLoading ? (
            <>
              <span className="material-symbols-outlined text-[16px] animate-spin">progress_activity</span>
              <span>Invoking...</span>
            </>
          ) : (
            <>
              <span className="material-symbols-outlined text-[16px]">play_arrow</span>
              <span>Invoke RPC</span>
            </>
          )}
        </button>
      </div>

      {/* Editor & Response Split Area */}
      <div className="flex-1 grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-outline-variant/60 overflow-hidden">
        {/* Left: Request Configuration (Message JSON & Metadata) */}
        <div className="flex flex-col h-full bg-surface-container-lowest/30 overflow-hidden">
          {/* Subtabs */}
          <div className="flex items-center gap-1 px-4 border-b border-outline-variant/60 bg-surface-container-lowest">
            <button
              type="button"
              onClick={() => setActiveSubTab('message')}
              className={`py-2.5 px-3 text-xs font-semibold border-b-2 uppercase tracking-wider transition-colors cursor-pointer ${
                activeSubTab === 'message'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-on-surface-variant hover:text-on-surface'
              }`}
            >
              JSON Message
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('metadata')}
              className={`py-2.5 px-3 text-xs font-semibold border-b-2 uppercase tracking-wider transition-colors cursor-pointer ${
                activeSubTab === 'metadata'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-on-surface-variant hover:text-on-surface'
              }`}
            >
              Metadata ({headers.filter((h) => h.key).length})
            </button>
          </div>

          {/* Tab Contents */}
          <div className="flex-1 p-4 overflow-y-auto">
            {activeSubTab === 'message' && (
              <div className="flex flex-col h-full space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-on-surface-variant">Proto JSON Request Body</span>
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        const parsed = JSON.parse(requestBody);
                        onUpdateRequest({ bodyContent: JSON.stringify(parsed, null, 2) });
                      } catch {}
                    }}
                    className="px-2 py-0.5 rounded text-[10px] text-on-surface-variant hover:text-on-surface hover:bg-surface-container border border-outline-variant/60"
                  >
                    Format JSON
                  </button>
                </div>
                <CodeEditor
                  language="json"
                  value={requestBody}
                  onChange={(val) => onUpdateRequest({ bodyContent: val })}
                  minHeight="220px"
                  className="w-full flex-1"
                />
              </div>
            )}

            {activeSubTab === 'metadata' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-on-surface">gRPC Metadata Headers</span>
                  <button
                    type="button"
                    onClick={handleAddHeader}
                    className="px-2.5 py-1 bg-primary/10 text-primary rounded-lg text-xs font-bold hover:bg-primary/20 transition-colors flex items-center gap-1 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[14px]">add</span>
                    <span>Add Key</span>
                  </button>
                </div>

                <div className="space-y-2">
                  {headers.map((h) => (
                    <div key={h.id} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={h.enabled}
                        onChange={(e) => handleUpdateHeader(h.id, { enabled: e.target.checked })}
                        className="w-4 h-4 rounded border-outline-variant text-primary focus:ring-primary accent-primary cursor-pointer"
                      />
                      <input
                        type="text"
                        placeholder="Metadata Key"
                        value={h.key}
                        onChange={(e) => handleUpdateHeader(h.id, { key: e.target.value })}
                        className="flex-1 px-2.5 py-1.5 bg-surface-container-lowest border border-outline-variant rounded-lg font-mono text-xs text-on-surface outline-none"
                      />
                      <input
                        type="text"
                        placeholder="Value"
                        value={h.value}
                        onChange={(e) => handleUpdateHeader(h.id, { value: e.target.value })}
                        className="flex-1 px-2.5 py-1.5 bg-surface-container-lowest border border-outline-variant rounded-lg font-mono text-xs text-on-surface outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleDeleteHeader(h.id)}
                        className="p-1 text-on-surface-variant hover:text-error transition-colors"
                      >
                        <span className="material-symbols-outlined text-[16px]">close</span>
                      </button>
                    </div>
                  ))}
                  {headers.length === 0 && (
                    <p className="text-[11px] text-on-surface-variant/60 py-4 text-center">
                      No custom metadata headers specified.
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: gRPC Response Pane */}
        <div className="flex flex-col h-full bg-surface overflow-hidden">
          {responseResult ? (
            <div className="flex flex-col h-full overflow-hidden">
              {/* Response Status Bar */}
              <div className="p-3 border-b border-outline-variant/60 bg-surface-container-lowest flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className={`px-2 py-0.5 rounded-lg border font-mono font-bold text-xs ${statusInfo?.color}`}>
                    {responseResult.grpcCode} {responseResult.statusText}
                  </span>
                  <span className="text-[11px] text-on-surface-variant">
                    {statusInfo?.desc}
                  </span>
                </div>
                <div className="flex items-center gap-3 text-[11px] text-on-surface-variant font-mono">
                  <span>{responseResult.timeMs} ms</span>
                  <span>{responseResult.sizeBytes} B</span>
                </div>
              </div>

              {/* Response JSON Output */}
              <div className="flex-1 p-3 overflow-hidden bg-surface-container-lowest/50 flex flex-col">
                <CodeEditor
                  language="json"
                  value={responseResult.body}
                  readOnly={true}
                  height="100%"
                  className="w-full h-full border border-outline-variant/60 rounded-xl"
                />
              </div>
            </div>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-center text-on-surface-variant p-6">
              <div className="w-12 h-12 rounded-xl bg-surface-container-high flex items-center justify-center text-purple-400 mb-2 border border-outline-variant/60">
                <span className="material-symbols-outlined text-[24px]">terminal</span>
              </div>
              <p className="text-xs font-semibold text-on-surface">gRPC Response</p>
              <p className="text-[11px] text-on-surface-variant mt-0.5 max-w-xs">
                Click &quot;Invoke RPC&quot; to execute the gRPC method and view the response stream.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
