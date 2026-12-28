import React, { useState, useEffect, useRef } from 'react';
import { ApiRequestItem, Environment, KeyValuePair, VariableHoverState } from '../../types/request';
import { VariableHighlightInput } from './VariableHighlightInput';
import { EventsOn } from '../../lib/wails';
import { generateUUID } from '../../utils/uuid';
import { ConnectSSE, DisconnectSSE } from '../../../bindings/github.com/kodahq-cloud/api/app';
import { resolveTlsPayloadForUrl } from '../../utils/tlsSettings';

interface SseEventItem {
  id: string;
  eventId?: string;
  event: string;
  data: string;
  timestamp: string;
  sizeBytes: number;
}

interface SsePaneProps {
  request: ApiRequestItem;
  activeEnvironment: Environment | null;
  onUpdateRequest: (updates: Partial<ApiRequestItem>) => void;
  onHoverVar: (hover: VariableHoverState | null) => void;
}

export const SsePane: React.FC<SsePaneProps> = ({
  request,
  activeEnvironment,
  onUpdateRequest,
  onHoverVar,
}) => {
  const [status, setStatus] = useState<'disconnected' | 'connecting' | 'connected' | 'error'>('disconnected');
  const [events, setEvents] = useState<SseEventItem[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeLeftTab, setActiveLeftTab] = useState<'headers' | 'body'>('headers');
  const [eventFilter, setEventFilter] = useState('');
  const [prettyJson, setPrettyJson] = useState(true);

  const logEndRef = useRef<HTMLDivElement>(null);
  const connectionId = request.id || 'sse-default';
  const headers = request.headers || [];
  const method = request.method === 'POST' ? 'POST' : 'GET';

  const resolveEnv = (raw?: string): string => {
    if (!raw || !activeEnvironment?.variables) return raw || '';
    let res = raw;
    for (const v of activeEnvironment.variables) {
      if (v.enabled && v.key) {
        res = res.replace(new RegExp(`{{${v.key}}}`, 'g'), v.value || '');
      }
    }
    return res;
  };

  useEffect(() => {
    if (typeof EventsOn !== 'function') return;

    const unsubOpen = EventsOn(`sse:open:${connectionId}`, () => {
      setStatus('connected');
    });

    const unsubEvent = EventsOn(`sse:event:${connectionId}`, (payload: any) => {
      const next = {
        id: generateUUID(),
        eventId: payload?.id || undefined,
        event: payload?.event || 'message',
        data: payload?.data ?? '',
        timestamp: payload?.timestamp || new Date().toLocaleTimeString(),
        sizeBytes: payload?.size_bytes ?? 0,
      };
      setEvents((prev) => (prev.length >= 500 ? [...prev.slice(-499), next] : [...prev, next]));
    });

    const unsubErr = EventsOn(`sse:error:${connectionId}`, (payload: any) => {
      setStatus('error');
      setErrorMessage(payload?.error || 'SSE stream error');
    });

    const unsubClose = EventsOn(`sse:close:${connectionId}`, () => {
      setStatus('disconnected');
    });

    return () => {
      unsubOpen();
      unsubEvent();
      unsubErr();
      unsubClose();
    };
  }, [connectionId]);

  useEffect(() => {
    if (typeof logEndRef.current?.scrollIntoView === 'function') {
      logEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [events]);

  useEffect(() => {
    return () => {
      if (typeof DisconnectSSE === 'function') {
        DisconnectSSE(connectionId).catch(() => {});
      }
    };
  }, [connectionId]);

  const handleConnect = async () => {
    const targetUrl = resolveEnv(request.url).trim();
    if (!targetUrl) {
      setErrorMessage('Please enter an SSE endpoint URL (e.g. http://localhost:8080/events)');
      return;
    }

    setErrorMessage(null);
    setStatus('connecting');

    const headerMap: Record<string, string> = {};
    headers
      .filter((h) => h.enabled && h.key.trim())
      .forEach((h) => {
        headerMap[h.key.trim()] = resolveEnv(h.value);
      });

    try {
      await ConnectSSE({
        connection_id: connectionId,
        project_id: request.project_id || '',
        method,
        url: targetUrl,
        headers: headerMap,
        body: method === 'POST' ? resolveEnv(request.bodyContent) : '',
        ...resolveTlsPayloadForUrl(targetUrl),
      });
    } catch (err: any) {
      setStatus('error');
      setErrorMessage(err?.message || 'Failed to connect to SSE endpoint');
    }
  };

  const handleDisconnect = async () => {
    try {
      await DisconnectSSE(connectionId);
    } catch {}
    setStatus('disconnected');
  };

  const handleAddHeader = () => {
    const next: KeyValuePair = { id: generateUUID(), key: '', value: '', enabled: true };
    onUpdateRequest({ headers: [...headers, next] });
  };

  const handleUpdateHeader = (id: string, updates: Partial<KeyValuePair>) => {
    onUpdateRequest({ headers: headers.map((h) => (h.id === id ? { ...h, ...updates } : h)) });
  };

  const handleDeleteHeader = (id: string) => {
    onUpdateRequest({ headers: headers.filter((h) => h.id !== id) });
  };

  const formatData = (raw: string) => {
    if (!prettyJson) return raw;
    try {
      return JSON.stringify(JSON.parse(raw), null, 2);
    } catch {
      return raw;
    }
  };

  const filteredEvents = events.filter((ev) => {
    if (!eventFilter) return true;
    const q = eventFilter.toLowerCase();
    return ev.event.toLowerCase().includes(q) || ev.data.toLowerCase().includes(q);
  });

  return (
    <div className="flex flex-col h-full overflow-hidden bg-surface text-xs select-none">
      {/* Top Bar */}
      <div className="p-3 border-b border-outline-variant/60 bg-surface-container-low flex items-center gap-2.5">
        <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-surface-container border border-outline-variant/50">
          <span
            className={`w-2 h-2 rounded-full ${
              status === 'connected'
                ? 'bg-emerald-500 animate-pulse'
                : status === 'connecting'
                ? 'bg-amber-500 animate-spin'
                : status === 'error'
                ? 'bg-error'
                : 'bg-on-surface-variant/40'
            }`}
          />
          <span className="font-mono uppercase text-[10px] font-bold tracking-wider text-on-surface">
            {status}
          </span>
        </div>

        <select
          value={method}
          onChange={(e) => onUpdateRequest({ method: e.target.value as 'GET' | 'POST' })}
          className="px-2.5 py-1.5 bg-surface-container-lowest border border-outline-variant rounded-xl font-mono font-bold text-xs text-teal-400 outline-none cursor-pointer"
        >
          <option value="GET">GET</option>
          <option value="POST">POST</option>
        </select>

        <div className="flex-1">
          <VariableHighlightInput
            value={request.url || ''}
            onChange={(url) => onUpdateRequest({ url })}
            activeEnvironment={activeEnvironment}
            onHoverVar={onHoverVar}
            placeholder="https://api.example.com/events or {{sse_url}}"
            className="py-1.5 px-3 bg-surface-container-lowest border border-outline-variant rounded-xl font-mono text-xs text-on-surface w-full"
          />
        </div>

        {status === 'connected' || status === 'connecting' ? (
          <button
            type="button"
            data-testid="sse-disconnect-btn"
            onClick={handleDisconnect}
            className="px-4 py-1.5 rounded-xl font-bold bg-error/15 text-error border border-error/30 hover:bg-error/25 transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px]">stop_circle</span>
            <span>Disconnect</span>
          </button>
        ) : (
          <button
            type="button"
            data-testid="sse-connect-btn"
            onClick={handleConnect}
            className="px-4 py-1.5 rounded-xl font-bold bg-primary hover:bg-primary/90 text-on-primary shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px]">podcasts</span>
            <span>Listen</span>
          </button>
        )}
      </div>

      {errorMessage && (
        <div className="px-4 py-2 bg-error/10 border-b border-error/20 text-error flex items-center justify-between text-xs">
          <div className="flex items-center gap-1.5">
            <span className="material-symbols-outlined text-[16px]">error</span>
            <span>{errorMessage}</span>
          </div>
          <button type="button" onClick={() => setErrorMessage(null)} className="text-error hover:opacity-80">
            <span className="material-symbols-outlined text-[16px]">close</span>
          </button>
        </div>
      )}

      {/* Split View */}
      <div className="flex-1 grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-outline-variant/60 overflow-hidden">
        {/* Left: Headers & POST Body */}
        <div className="flex flex-col h-full bg-surface-container-lowest/40 overflow-hidden">
          <div className="flex items-center gap-1 px-4 pt-2.5 border-b border-outline-variant/60 bg-surface-container-lowest">
            <button
              type="button"
              onClick={() => setActiveLeftTab('headers')}
              className={`px-3 py-1.5 text-[11px] font-bold border-b-2 transition-colors cursor-pointer ${
                activeLeftTab === 'headers'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-on-surface-variant hover:text-on-surface'
              }`}
            >
              Headers ({headers.filter((h) => h.enabled && h.key).length})
            </button>
            <button
              type="button"
              onClick={() => setActiveLeftTab('body')}
              className={`px-3 py-1.5 text-[11px] font-bold border-b-2 transition-colors cursor-pointer ${
                activeLeftTab === 'body'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-on-surface-variant hover:text-on-surface'
              }`}
            >
              Body {method === 'POST' ? '' : '(POST only)'}
            </button>
          </div>

          {activeLeftTab === 'headers' ? (
            <div className="flex-1 p-4 space-y-2.5 overflow-y-auto">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-on-surface">Request Headers</span>
                <button
                  type="button"
                  onClick={handleAddHeader}
                  className="px-2 py-1 bg-surface-container hover:bg-surface-container-high border border-outline-variant rounded-lg text-[11px] font-medium text-on-surface flex items-center gap-1 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[14px]">add</span>
                  <span>Add Header</span>
                </button>
              </div>
              {headers.length === 0 ? (
                <p className="text-[11px] text-on-surface-variant py-4 text-center">
                  No custom headers. `Accept: text/event-stream` is added automatically.
                </p>
              ) : (
                headers.map((h) => (
                  <div key={h.id} className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={h.enabled}
                      onChange={(e) => handleUpdateHeader(h.id, { enabled: e.target.checked })}
                      className="accent-primary cursor-pointer"
                    />
                    <input
                      type="text"
                      placeholder="Header Key"
                      value={h.key}
                      onChange={(e) => handleUpdateHeader(h.id, { key: e.target.value })}
                      className="flex-1 px-2 py-1 bg-surface-container-lowest border border-outline-variant rounded-lg font-mono text-[11px] text-on-surface outline-none"
                    />
                    <input
                      type="text"
                      placeholder="Value"
                      value={h.value}
                      onChange={(e) => handleUpdateHeader(h.id, { value: e.target.value })}
                      className="flex-1 px-2 py-1 bg-surface-container-lowest border border-outline-variant rounded-lg font-mono text-[11px] text-on-surface outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleDeleteHeader(h.id)}
                      className="p-1 text-on-surface-variant hover:text-error cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[15px]">delete</span>
                    </button>
                  </div>
                ))
              )}
            </div>
          ) : (
            <div className="flex-1 p-4 flex flex-col space-y-2">
              <span className="text-[11px] text-on-surface-variant">
                Optional JSON / raw body for POST SSE endpoints (e.g., streaming AI APIs)
              </span>
              <textarea
                value={request.bodyContent || ''}
                onChange={(e) => onUpdateRequest({ bodyContent: e.target.value })}
                placeholder='{"stream": true}'
                className="w-full flex-1 p-3 bg-surface-container-lowest border border-outline-variant rounded-xl font-mono text-xs text-on-surface focus:outline-none focus:border-primary resize-none"
              />
            </div>
          )}
        </div>

        {/* Right: Live Event Stream */}
        <div className="flex flex-col h-full bg-surface overflow-hidden">
          <div className="p-3 border-b border-outline-variant/60 bg-surface-container-lowest flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 flex-1 max-w-xs bg-surface-container px-2 py-1 rounded-lg border border-outline-variant/40">
              <span className="material-symbols-outlined text-[14px] text-on-surface-variant">search</span>
              <input
                type="text"
                placeholder="Filter event or data..."
                value={eventFilter}
                onChange={(e) => setEventFilter(e.target.value)}
                className="bg-transparent text-xs text-on-surface outline-none w-full"
              />
            </div>
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1 text-[11px] text-on-surface-variant cursor-pointer">
                <input
                  type="checkbox"
                  checked={prettyJson}
                  onChange={(e) => setPrettyJson(e.target.checked)}
                  className="accent-primary cursor-pointer"
                />
                <span>Pretty JSON</span>
              </label>
              <span className="text-[11px] text-on-surface-variant">{filteredEvents.length} events</span>
              <button
                type="button"
                onClick={() => setEvents([])}
                className="p-1 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container cursor-pointer"
                title="Clear Events"
              >
                <span className="material-symbols-outlined text-[16px]">delete_sweep</span>
              </button>
            </div>
          </div>

          <div className="flex-1 p-3 space-y-2 overflow-y-auto font-mono text-xs">
            {filteredEvents.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center text-on-surface-variant/50 p-6">
                <span className="material-symbols-outlined text-[28px] mb-1">podcasts</span>
                <p className="text-xs">No SSE events yet</p>
                <p className="text-[10px] mt-0.5">Click &quot;Listen&quot; to subscribe to a Server-Sent Events stream.</p>
              </div>
            ) : (
              filteredEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="p-2.5 rounded-xl border border-teal-500/25 bg-teal-500/5 flex flex-col gap-1"
                >
                  <div className="flex items-center justify-between text-[10px] pb-1 border-b border-outline-variant/30">
                    <div className="flex items-center gap-1.5">
                      <span className="px-1.5 py-0.5 rounded font-bold bg-teal-500/15 text-teal-400">
                        {ev.event}
                      </span>
                      {ev.eventId && (
                        <span className="text-on-surface-variant">id: {ev.eventId}</span>
                      )}
                    </div>
                    <span className="text-on-surface-variant/70">
                      {ev.timestamp} ({ev.sizeBytes} B)
                    </span>
                  </div>
                  <pre className="whitespace-pre-wrap break-all text-[11px] text-on-surface">
                    {formatData(ev.data)}
                  </pre>
                </div>
              ))
            )}
            <div ref={logEndRef} />
          </div>
        </div>
      </div>
    </div>
  );
};
