import React, { useState, useEffect } from 'react';
import { ApiRequestItem, Environment, KeyValuePair, VariableHoverState } from '../../types/request';
import { VariableHighlightInput } from './VariableHighlightInput';
import { CodeEditor } from '../CodeEditor';
import { useI18n } from '../../utils/i18n';
import { EventsOn } from '../../lib/wails';
import {
  InvokeGrpc,
  ReflectGrpcServices,
  ParseGrpcProto,
} from '../../../bindings/github.com/kodahq-cloud/api/app';
import { resolveTlsPayloadForUrl } from '../../utils/tlsSettings';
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

interface DiscoveredMethod {
  name: string;
  full_method: string;
  input_type: string;
  output_type: string;
  client_streaming: boolean;
  server_streaming: boolean;
  sample_input: string;
}

interface DiscoveredService {
  name: string;
  methods: DiscoveredMethod[];
}

function splitGrpcUrl(raw: string): { target: string; fullMethod: string; useTLS: boolean } {
  let s = (raw || '').trim();
  let useTLS = false;
  if (s.startsWith('grpcs://')) {
    useTLS = true;
    s = s.slice('grpcs://'.length);
  } else if (s.startsWith('https://')) {
    useTLS = true;
    s = s.slice('https://'.length);
  } else if (s.startsWith('grpc://')) {
    s = s.slice('grpc://'.length);
  } else if (s.startsWith('http://')) {
    s = s.slice('http://'.length);
  }
  const slashIdx = s.indexOf('/');
  if (slashIdx === -1) {
    return { target: s, fullMethod: '', useTLS };
  }
  return {
    target: s.slice(0, slashIdx),
    fullMethod: s.slice(slashIdx),
    useTLS,
  };
}

export const GrpcPane: React.FC<GrpcPaneProps> = ({
  request,
  activeEnvironment,
  onUpdateRequest,
  onHoverVar,
}) => {
  const { t } = useI18n();
  const [activeSubTab, setActiveSubTab] = useState<'message' | 'metadata' | 'proto'>('message');
  const [activeRespTab, setActiveRespTab] = useState<'body' | 'headers'>('body');
  const [isLoading, setIsLoading] = useState(false);
  const [isReflecting, setIsReflecting] = useState(false);
  const [reflectError, setReflectError] = useState<string | null>(null);
  const [services, setServices] = useState<DiscoveredService[]>([]);
  const [selectedFullMethod, setSelectedFullMethod] = useState<string>('');
  const [useTLS, setUseTLS] = useState<boolean>(false);
  const [protoContent, setProtoContent] = useState<string>(request.body?.raw || '');
  const [streamMessages, setStreamMessages] = useState<string[]>([]);
  const [responseResult, setResponseResult] = useState<{
    grpcCode: number;
    statusText: string;
    body: string;
    headers: Record<string, string>;
    trailers: Record<string, string>;
    timeMs: number;
    sizeBytes: number;
  } | null>(null);

  useEffect(() => {
    setProtoContent(request.body?.raw || '');
  }, [request.id]);

  useEffect(() => {
    if (typeof EventsOn !== 'function' || !request.id) return;
    const unsub = EventsOn(`grpc:stream:message:${request.id}`, (payload: any) => {
      if (payload?.data) {
        setStreamMessages((prev) => [...prev, payload.data]);
      }
    });
    return () => unsub();
  }, [request.id]);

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

  const buildMetadataMap = (): Record<string, string> => {
    const map: Record<string, string> = {};
    headers
      .filter((h) => h.enabled && h.key.trim())
      .forEach((h) => {
        map[h.key.trim()] = resolveEnv(h.value);
      });
    return map;
  };

  const handleReflect = async () => {
    const resolved = resolveEnv(request.url);
    const parsed = splitGrpcUrl(resolved);
    if (!parsed.target) {
      setReflectError('Enter a gRPC server host:port (e.g. localhost:50051)');
      return;
    }
    setReflectError(null);
    setIsReflecting(true);
    try {
      const res = await ReflectGrpcServices({
        target: parsed.target,
        use_tls: useTLS || parsed.useTLS,
        metadata: buildMetadataMap(),
        ...resolveTlsPayloadForUrl(`https://${parsed.target}`),
      });
      const svcs = (res?.services || []) as DiscoveredService[];
      setServices(svcs);
      if (svcs.length > 0 && svcs[0].methods.length > 0) {
        const firstMethod = svcs[0].methods[0];
        setSelectedFullMethod(firstMethod.full_method);
      } else {
        setReflectError('No gRPC services returned by reflection');
      }
    } catch (err: any) {
      setReflectError(err?.message || 'Server reflection failed');
    } finally {
      setIsReflecting(false);
    }
  };

  const handleParseProto = async (content: string) => {
    setProtoContent(content);
    onUpdateRequest({
      body: { ...(request.body || { type: 'raw' }), type: 'raw', raw: content },
    });
    if (!content.trim()) {
      setServices([]);
      return;
    }
    try {
      const res = await ParseGrpcProto(content);
      const svcs = (res?.services || []) as DiscoveredService[];
      setServices(svcs);
      setReflectError(null);
      if (svcs.length > 0 && svcs[0].methods.length > 0 && !selectedFullMethod) {
        setSelectedFullMethod(svcs[0].methods[0].full_method);
      }
    } catch (err: any) {
      setReflectError(err?.message || 'Failed to parse .proto definition');
    }
  };

  const handleSelectMethod = (fullMethod: string) => {
    setSelectedFullMethod(fullMethod);
    const resolved = resolveEnv(request.url);
    const parsed = splitGrpcUrl(resolved);
    if (parsed.target && fullMethod) {
      const scheme = useTLS || parsed.useTLS ? 'grpcs://' : 'grpc://';
      onUpdateRequest({ url: `${scheme}${parsed.target}${fullMethod}` });
    }
    for (const svc of services) {
      const m = svc.methods.find((item) => item.full_method === fullMethod);
      if (m && m.sample_input && (!requestBody.trim() || requestBody.trim() === '{}')) {
        onUpdateRequest({ bodyContent: m.sample_input });
        break;
      }
    }
  };

  const handleInvoke = async () => {
    const resolved = resolveEnv(request.url).trim();
    if (!resolved) return;

    const parsed = splitGrpcUrl(resolved);
    const fullMethod = selectedFullMethod || parsed.fullMethod;

    setIsLoading(true);
    setResponseResult(null);
    setStreamMessages([]);
    setReflectError(null);
    const startTime = Date.now();

    try {
      const res = await InvokeGrpc({
        request_id: request.id || '',
        project_id: request.project_id || '',
        target: parsed.target,
        service: '',
        method: '',
        full_method: fullMethod,
        body: resolveEnv(requestBody),
        metadata: buildMetadataMap(),
        use_tls: useTLS || parsed.useTLS,
        proto_content: protoContent.trim() ? protoContent : undefined,
        ...resolveTlsPayloadForUrl(`https://${parsed.target}`),
      });

      setResponseResult({
        grpcCode: res?.grpc_code ?? 2,
        statusText: res?.status_text || GRPC_STATUS_MAP[res?.grpc_code ?? 2]?.name || 'UNKNOWN',
        body: res?.body || '',
        headers: (res?.headers || {}) as Record<string, string>,
        trailers: (res?.trailers || {}) as Record<string, string>,
        timeMs: res?.time_ms ?? Date.now() - startTime,
        sizeBytes: res?.size_bytes ?? (res?.body ? new Blob([res.body]).size : 0),
      });
    } catch (err: any) {
      setResponseResult({
        grpcCode: 14,
        statusText: 'UNAVAILABLE',
        body: JSON.stringify({ error: err?.message || 'Failed to invoke gRPC method' }, null, 2),
        headers: {},
        trailers: {},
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
      <div className="p-3 border-b border-outline-variant/60 bg-surface-container-low space-y-2">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-purple-500/10 border border-purple-500/30 text-purple-400 font-mono font-bold text-xs">
            gRPC
          </div>

          <div className="flex-1">
            <VariableHighlightInput
              value={request.url || ''}
              onChange={(url) => onUpdateRequest({ url })}
              activeEnvironment={activeEnvironment}
              onHoverVar={onHoverVar}
              placeholder="grpc://localhost:50051/pkg.Service/Method or {{grpc_url}}"
              className="py-1.5 px-3 bg-surface-container-lowest border border-outline-variant rounded-xl font-mono text-xs text-on-surface w-full"
            />
          </div>

          <label className="flex items-center gap-1 px-2 py-1.5 rounded-xl border border-outline-variant bg-surface-container text-[11px] text-on-surface cursor-pointer">
            <input
              type="checkbox"
              checked={useTLS}
              onChange={(e) => setUseTLS(e.target.checked)}
              className="accent-primary cursor-pointer"
            />
            <span>TLS</span>
          </label>

          <button
            type="button"
            onClick={handleReflect}
            disabled={isReflecting || !request.url?.trim()}
            className="px-3 py-1.5 rounded-xl border border-outline-variant bg-surface-container hover:bg-surface-container-high text-on-surface font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
            title="Discover services via gRPC Server Reflection"
          >
            <span className={`material-symbols-outlined text-[15px] ${isReflecting ? 'animate-spin' : ''}`}>
              {isReflecting ? 'progress_activity' : 'sync'}
            </span>
            <span>Reflect</span>
          </button>

          <button
            type="button"
            data-testid="grpc-invoke-btn"
            disabled={isLoading || !request.url?.trim()}
            onClick={handleInvoke}
            className={`px-5 py-1.5 rounded-xl font-bold flex items-center gap-1.5 transition-all ${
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

        {(services.length > 0 || reflectError) && (
          <div className="flex items-center gap-2 flex-wrap">
            {services.length > 0 && (
              <select
                value={selectedFullMethod}
                onChange={(e) => handleSelectMethod(e.target.value)}
                className="px-2.5 py-1 bg-surface-container-lowest border border-outline-variant rounded-lg font-mono text-[11px] text-on-surface outline-none"
              >
                <option value="">Select discovered method...</option>
                {services.map((svc) => (
                  <optgroup key={svc.name} label={svc.name}>
                    {svc.methods.map((m) => (
                      <option key={m.full_method} value={m.full_method}>
                        {m.name} {m.server_streaming ? '(stream)' : ''}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            )}
            {reflectError && (
              <span className="text-[11px] text-error">{reflectError}</span>
            )}
          </div>
        )}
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
            <button
              type="button"
              onClick={() => setActiveSubTab('proto')}
              className={`py-2.5 px-3 text-xs font-semibold border-b-2 uppercase tracking-wider transition-colors cursor-pointer ${
                activeSubTab === 'proto'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-on-surface-variant hover:text-on-surface'
              }`}
            >
              .proto {protoContent.trim() ? '✓' : ''}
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
            {activeSubTab === 'proto' && (
              <div className="flex flex-col h-full space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-on-surface-variant">
                    Paste or upload a .proto file (optional if Server Reflection is enabled)
                  </span>
                  <label className="px-2.5 py-1 bg-primary/10 text-primary rounded-lg text-[11px] font-bold hover:bg-primary/20 cursor-pointer">
                    Load .proto
                    <input
                      type="file"
                      accept=".proto,text/plain"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const reader = new FileReader();
                        reader.onload = () => {
                          if (typeof reader.result === 'string') {
                            handleParseProto(reader.result);
                          }
                        };
                        reader.readAsText(file);
                      }}
                    />
                  </label>
                </div>
                <textarea
                  value={protoContent}
                  onChange={(e) => handleParseProto(e.target.value)}
                  placeholder={'syntax = "proto3";\npackage demo;\n\nservice Greeter {\n  rpc SayHello (HelloReq) returns (HelloRes);\n}'}
                  className="w-full flex-1 p-3 bg-surface-container-lowest border border-outline-variant rounded-xl font-mono text-[11px] text-on-surface focus:outline-none focus:border-primary resize-none"
                />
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
                  <div className="flex items-center bg-surface-container rounded-lg border border-outline-variant/40 p-0.5 text-[10px] font-sans">
                    <button
                      type="button"
                      onClick={() => setActiveRespTab('body')}
                      className={`px-2 py-0.5 rounded cursor-pointer ${
                        activeRespTab === 'body' ? 'bg-primary text-on-primary font-bold' : 'text-on-surface-variant'
                      }`}
                    >
                      Body
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveRespTab('headers')}
                      className={`px-2 py-0.5 rounded cursor-pointer ${
                        activeRespTab === 'headers' ? 'bg-primary text-on-primary font-bold' : 'text-on-surface-variant'
                      }`}
                    >
                      Headers & Trailers
                    </button>
                  </div>
                  <span>{responseResult.timeMs} ms</span>
                  <span>{responseResult.sizeBytes} B</span>
                </div>
              </div>

              {/* Response Output */}
              {activeRespTab === 'body' ? (
                <div className="flex-1 p-3 overflow-hidden bg-surface-container-lowest/50 flex flex-col">
                  <CodeEditor
                    language="json"
                    value={responseResult.body}
                    readOnly={true}
                    height="100%"
                    className="w-full h-full border border-outline-variant/60 rounded-xl"
                  />
                </div>
              ) : (
                <div className="flex-1 p-3 overflow-y-auto space-y-3 font-mono text-[11px]">
                  <div>
                    <div className="font-sans font-bold text-on-surface mb-1">Response Headers</div>
                    {Object.keys(responseResult.headers).length === 0 ? (
                      <p className="text-on-surface-variant/60">No headers</p>
                    ) : (
                      Object.entries(responseResult.headers).map(([k, v]) => (
                        <div key={k} className="flex gap-2 py-0.5 border-b border-outline-variant/30">
                          <span className="text-primary font-semibold">{k}:</span>
                          <span className="text-on-surface break-all">{v}</span>
                        </div>
                      ))
                    )}
                  </div>
                  <div>
                    <div className="font-sans font-bold text-on-surface mb-1">Trailers</div>
                    {Object.keys(responseResult.trailers).length === 0 ? (
                      <p className="text-on-surface-variant/60">No trailers</p>
                    ) : (
                      Object.entries(responseResult.trailers).map(([k, v]) => (
                        <div key={k} className="flex gap-2 py-0.5 border-b border-outline-variant/30">
                          <span className="text-primary font-semibold">{k}:</span>
                          <span className="text-on-surface break-all">{v}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : streamMessages.length > 0 ? (
            <div className="flex-1 p-3 overflow-y-auto space-y-2 font-mono text-[11px]">
              <div className="text-xs font-sans font-bold text-purple-400">Streaming Messages ({streamMessages.length})</div>
              {streamMessages.map((msg, idx) => (
                <pre key={idx} className="p-2 rounded-lg bg-surface-container-lowest border border-outline-variant/60 whitespace-pre-wrap">
                  {msg}
                </pre>
              ))}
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
