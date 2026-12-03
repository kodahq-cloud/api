import React, { useState, useEffect, useRef } from 'react';
import { ApiRequestItem, Environment, VariableHoverState } from '../../types/request';
import { VariableHighlightInput } from './VariableHighlightInput';
import { useI18n } from '../../utils/i18n';

interface WebSocketMessage {
  id: string;
  direction: 'sent' | 'received';
  data: string;
  timestamp: string;
  sizeBytes: number;
}

interface WebSocketPaneProps {
  request: ApiRequestItem;
  activeEnvironment: Environment | null;
  onUpdateRequest: (updates: Partial<ApiRequestItem>) => void;
  onHoverVar: (hover: VariableHoverState | null) => void;
}

export const WebSocketPane: React.FC<WebSocketPaneProps> = ({
  request,
  activeEnvironment,
  onUpdateRequest,
  onHoverVar,
}) => {
  const { t } = useI18n();
  const [connectionStatus, setConnectionStatus] = useState<'disconnected' | 'connecting' | 'connected' | 'error'>('disconnected');
  const [messages, setMessages] = useState<WebSocketMessage[]>([]);
  const [outgoingMessage, setOutgoingMessage] = useState(request.bodyContent || '');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [searchFilter, setSearchFilter] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const logEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setOutgoingMessage(request.bodyContent || '');
  }, [request.id]);

  const updateComposerMessage = (val: string) => {
    setOutgoingMessage(val);
    onUpdateRequest({ bodyContent: val });
  };

  // Substitute variables in URL
  const resolveUrl = (rawUrl: string): string => {
    if (!rawUrl || !activeEnvironment?.variables) return rawUrl;
    let res = rawUrl;
    for (const v of activeEnvironment.variables) {
      if (v.enabled && v.key) {
        res = res.replace(new RegExp(`{{${v.key}}}`, 'g'), v.value || '');
      }
    }
    return res;
  };

  const handleConnect = () => {
    const targetUrl = resolveUrl(request.url).trim();
    if (!targetUrl) {
      setErrorMessage('Please enter a WebSocket URL (e.g. wss://echo.websocket.org)');
      return;
    }

    if (!targetUrl.startsWith('ws://') && !targetUrl.startsWith('wss://')) {
      setErrorMessage('URL must begin with ws:// or wss://');
      return;
    }

    setErrorMessage(null);
    setConnectionStatus('connecting');

    try {
      const ws = new WebSocket(targetUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        setConnectionStatus('connected');
        setMessages((prev) => [
          ...prev,
          {
            id: String(Date.now()),
            direction: 'received',
            data: `[System] Connected to ${targetUrl}`,
            timestamp: new Date().toLocaleTimeString(),
            sizeBytes: 0,
          },
        ]);
      };

      ws.onmessage = (event) => {
        const text = typeof event.data === 'string' ? event.data : '[Binary data received]';
        setMessages((prev) => [
          ...prev,
          {
            id: String(Date.now()) + Math.random(),
            direction: 'received',
            data: text,
            timestamp: new Date().toLocaleTimeString(),
            sizeBytes: new Blob([text]).size,
          },
        ]);
      };

      ws.onerror = () => {
        setConnectionStatus('error');
        setErrorMessage('WebSocket connection encountered an error');
      };

      ws.onclose = (event) => {
        setConnectionStatus('disconnected');
        setMessages((prev) => [
          ...prev,
          {
            id: String(Date.now()),
            direction: 'received',
            data: `[System] Disconnected (Code: ${event.code}${event.reason ? `, Reason: ${event.reason}` : ''})`,
            timestamp: new Date().toLocaleTimeString(),
            sizeBytes: 0,
          },
        ]);
      };
    } catch (err: any) {
      setConnectionStatus('error');
      setErrorMessage(err?.message || 'Failed to establish WebSocket connection');
    }
  };

  const handleDisconnect = () => {
    if (wsRef.current) {
      wsRef.current.close(1000, 'User disconnected');
      wsRef.current = null;
    }
    setConnectionStatus('disconnected');
  };

  const handleSendMessage = () => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setErrorMessage('WebSocket is not connected');
      return;
    }
    if (!outgoingMessage.trim()) return;

    try {
      wsRef.current.send(outgoingMessage);
      setMessages((prev) => [
        ...prev,
        {
          id: String(Date.now()) + Math.random(),
          direction: 'sent',
          data: outgoingMessage,
          timestamp: new Date().toLocaleTimeString(),
          sizeBytes: new Blob([outgoingMessage]).size,
        },
      ]);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to send message frame');
    }
  };

  useEffect(() => {
    if (typeof logEndRef.current?.scrollIntoView === 'function') {
      logEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages]);

  useEffect(() => {
    return () => {
      if (wsRef.current) {
        wsRef.current.close();
      }
    };
  }, []);

  const filteredMessages = messages.filter((m) =>
    searchFilter ? m.data.toLowerCase().includes(searchFilter.toLowerCase()) : true
  );

  return (
    <div className="flex flex-col h-full overflow-hidden bg-surface text-xs select-none">
      {/* Top Connection Bar */}
      <div className="p-3 border-b border-outline-variant/60 bg-surface-container-low flex items-center gap-3">
        <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-surface-container border border-outline-variant/50">
          <span
            className={`w-2 h-2 rounded-full ${
              connectionStatus === 'connected'
                ? 'bg-emerald-500 animate-pulse'
                : connectionStatus === 'connecting'
                ? 'bg-amber-500 animate-spin'
                : connectionStatus === 'error'
                ? 'bg-error'
                : 'bg-on-surface-variant/40'
            }`}
          />
          <span className="font-mono uppercase text-[10px] font-bold tracking-wider text-on-surface">
            {connectionStatus}
          </span>
        </div>

        {/* URL Input */}
        <div className="flex-1">
          <VariableHighlightInput
            value={request.url || ''}
            onChange={(url) => onUpdateRequest({ url })}
            activeEnvironment={activeEnvironment}
            onHoverVar={onHoverVar}
            placeholder="wss://echo.websocket.org or {{ws_url}}"
            className="py-1.5 px-3 bg-surface-container-lowest border border-outline-variant rounded-xl font-mono text-xs text-on-surface w-full"
          />
        </div>

        {/* Connect/Disconnect Action */}
        {connectionStatus === 'connected' || connectionStatus === 'connecting' ? (
          <button
            type="button"
            data-testid="ws-disconnect-btn"
            onClick={handleDisconnect}
            className="px-4 py-1.5 rounded-xl font-bold bg-error/15 text-error border border-error/30 hover:bg-error/25 transition-colors flex items-center gap-1.5 cursor-pointer shadow-xs"
          >
            <span className="material-symbols-outlined text-[16px]">link_off</span>
            <span>Disconnect</span>
          </button>
        ) : (
          <button
            type="button"
            data-testid="ws-connect-btn"
            onClick={handleConnect}
            className="px-4 py-1.5 rounded-xl font-bold bg-primary hover:bg-primary/90 text-on-primary shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px]">power</span>
            <span>Connect</span>
          </button>
        )}
      </div>

      {errorMessage && (
        <div className="px-4 py-2 bg-error/10 border-b border-error/20 text-error flex items-center justify-between text-xs">
          <div className="flex items-center gap-1.5">
            <span className="material-symbols-outlined text-[16px]">error</span>
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="text-error hover:opacity-80"
          >
            <span className="material-symbols-outlined text-[16px]">close</span>
          </button>
        </div>
      )}

      {/* Main Area: Split between Message Composer and Message Logs */}
      <div className="flex-1 grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-outline-variant/60 overflow-hidden">
        {/* Left Column: Frame Composer */}
        <div className="flex flex-col h-full p-4 space-y-3 bg-surface-container-lowest/40 overflow-y-auto">
          <div className="flex items-center justify-between">
            <label className="font-label-xs font-semibold text-on-surface uppercase tracking-wider">
              Send Message Frame
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  try {
                    const parsed = JSON.parse(outgoingMessage);
                    updateComposerMessage(JSON.stringify(parsed, null, 2));
                  } catch {}
                }}
                className="px-2 py-0.5 rounded text-[11px] text-on-surface-variant hover:text-on-surface hover:bg-surface-container border border-outline-variant/60 cursor-pointer"
              >
                Format JSON
              </button>
              <button
                type="button"
                onClick={() => updateComposerMessage('')}
                className="px-2 py-0.5 rounded text-[11px] text-on-surface-variant hover:text-on-surface hover:bg-surface-container border border-outline-variant/60 cursor-pointer"
              >
                Clear
              </button>
            </div>
          </div>

          <textarea
            rows={10}
            value={outgoingMessage}
            onChange={(e) => updateComposerMessage(e.target.value)}
            placeholder="Type JSON or raw message payload to send over WebSocket..."
            className="w-full flex-1 p-3 bg-surface-container-lowest border border-outline-variant rounded-xl font-mono text-xs text-on-surface focus:outline-none focus:border-primary resize-none transition-colors"
          />

          <div className="flex items-center justify-between pt-1">
            <span className="text-[11px] text-on-surface-variant">
              Payload: {new Blob([outgoingMessage]).size} bytes
            </span>
            <button
              type="button"
              data-testid="ws-send-btn"
              disabled={connectionStatus !== 'connected'}
              onClick={handleSendMessage}
              className={`px-4 py-2 rounded-xl font-bold flex items-center gap-1.5 transition-all ${
                connectionStatus === 'connected'
                  ? 'bg-primary hover:bg-primary/90 text-on-primary shadow-xs cursor-pointer'
                  : 'bg-surface-container-highest text-on-surface-variant/40 cursor-not-allowed'
              }`}
            >
              <span className="material-symbols-outlined text-[16px]">send</span>
              <span>Send Frame</span>
            </button>
          </div>
        </div>

        {/* Right Column: Live Message Logs */}
        <div className="flex flex-col h-full bg-surface overflow-hidden">
          {/* Log Controls */}
          <div className="p-3 border-b border-outline-variant/60 bg-surface-container-lowest flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 flex-1 max-w-xs bg-surface-container px-2 py-1 rounded-lg border border-outline-variant/40">
              <span className="material-symbols-outlined text-[14px] text-on-surface-variant">search</span>
              <input
                type="text"
                placeholder="Filter messages..."
                value={searchFilter}
                onChange={(e) => setSearchFilter(e.target.value)}
                className="bg-transparent text-xs text-on-surface outline-none w-full"
              />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-on-surface-variant">
                {filteredMessages.length} frames
              </span>
              <button
                type="button"
                onClick={() => setMessages([])}
                className="p-1 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container cursor-pointer"
                title="Clear Message Log"
              >
                <span className="material-symbols-outlined text-[16px]">delete_sweep</span>
              </button>
            </div>
          </div>

          {/* Messages Stream */}
          <div className="flex-1 p-3 space-y-2.5 overflow-y-auto font-mono text-xs">
            {filteredMessages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center text-on-surface-variant/50 p-6">
                <span className="material-symbols-outlined text-[28px] mb-1">history</span>
                <p className="text-xs">No WebSocket messages yet</p>
                <p className="text-[10px] mt-0.5">Connect to a WebSocket server and send frames to see real-time communication.</p>
              </div>
            ) : (
              filteredMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`p-2.5 rounded-xl border flex flex-col gap-1 transition-all ${
                    msg.direction === 'sent'
                      ? 'bg-blue-500/5 border-blue-500/25 ml-4'
                      : 'bg-emerald-500/5 border-emerald-500/25 mr-4'
                  }`}
                >
                  <div className="flex items-center justify-between text-[10px] pb-1 border-b border-outline-variant/30">
                    <span
                      className={`px-1.5 py-0.5 rounded font-bold uppercase ${
                        msg.direction === 'sent'
                          ? 'bg-blue-500/15 text-blue-400'
                          : 'bg-emerald-500/15 text-emerald-400'
                      }`}
                    >
                      {msg.direction === 'sent' ? '↑ OUT' : '↓ IN'}
                    </span>
                    <span className="text-on-surface-variant/70">{msg.timestamp} ({msg.sizeBytes} B)</span>
                  </div>
                  <pre className="whitespace-pre-wrap break-all text-[11px] text-on-surface">
                    {msg.data}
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
