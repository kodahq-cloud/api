import React, { useState, useEffect } from 'react';
import { ApiRequestItem, Environment } from '../../types/request';
import {
  ConnectSocketIO,
  EmitSocketIO,
  DisconnectSocketIO,
} from '../../../bindings/github.com/kodahq-cloud/api/app';
import { Events } from '@wailsio/runtime';
import { resolveTlsPayloadForUrl } from '../../utils/tlsSettings';

interface SocketIOPaneProps {
  request: ApiRequestItem;
  activeEnvironment: Environment | null;
  onUpdateRequest: (updates: Partial<ApiRequestItem>) => void;
  showToast: (msg: string, type: 'success' | 'error' | 'info') => void;
}

interface SioMessage {
  id: string;
  direction: 'in' | 'out' | 'sys';
  event: string;
  data: string;
  timestamp: string;
}

export const SocketIOPane: React.FC<SocketIOPaneProps> = ({
  request,
  activeEnvironment,
  onUpdateRequest,
  showToast,
}) => {
  const [status, setStatus] = useState<'disconnected' | 'connecting' | 'connected'>('disconnected');
  const sioCfg = request.socketioConfig || {};
  const [namespace, setNamespace] = useState(sioCfg.namespace ?? '/');
  const [sioPath, setSioPath] = useState(sioCfg.path ?? '/socket.io/');
  const [authJson, setAuthJson] = useState(sioCfg.authJson ?? '');
  const [eventName, setEventName] = useState(sioCfg.eventName ?? 'message');
  const [payloadJson, setPayloadJson] = useState(sioCfg.payloadJson ?? '{"hello": "world"}');
  const [messages, setMessages] = useState<SioMessage[]>([]);

  useEffect(() => {
    const cfg = request.socketioConfig || {};
    setNamespace(cfg.namespace ?? '/');
    setSioPath(cfg.path ?? '/socket.io/');
    setAuthJson(cfg.authJson ?? '');
    setEventName(cfg.eventName ?? 'message');
    setPayloadJson(cfg.payloadJson ?? '{"hello": "world"}');
  }, [request.id]);

  const updateSioField = (patch: NonNullable<ApiRequestItem['socketioConfig']>) => {
    onUpdateRequest({
      socketioConfig: {
        namespace,
        path: sioPath,
        authJson,
        eventName,
        payloadJson,
        ...patch,
      },
    });
  };

  const resolveEnv = (str: string) => {
    if (!activeEnvironment?.variables) return str;
    let res = str;
    for (const v of activeEnvironment.variables) {
      if (v.enabled && v.key) res = res.replace(new RegExp(`{{${v.key}}}`, 'g'), v.value || '');
    }
    return res;
  };

  useEffect(() => {
    const u1 = Events?.On?.('socketio:connected', (ev: any) => {
      const d = ev?.data ?? ev;
      if (d?.connection_id === request.id) {
        setStatus('connected');
        setMessages((prev) => {
          const next = { id: `${Date.now()}-c`, direction: 'sys' as const, event: 'connected', data: d.data || '', timestamp: new Date().toLocaleTimeString() };
          return prev.length >= 500 ? [next, ...prev.slice(0, 499)] : [next, ...prev];
        });
      }
    });
    const u2 = Events?.On?.('socketio:message', (ev: any) => {
      const d = ev?.data ?? ev;
      if (d?.connection_id === request.id) {
        setMessages((prev) => {
          const next = {
            id: `${Date.now()}-${Math.random()}`,
            direction: (d.direction === 'out' ? 'out' : 'in') as 'in' | 'out',
            event: d.event || 'message',
            data: d.data || '',
            timestamp: new Date().toLocaleTimeString(),
          };
          return prev.length >= 500 ? [next, ...prev.slice(0, 499)] : [next, ...prev];
        });
      }
    });
    const u3 = Events?.On?.('socketio:disconnected', (ev: any) => {
      const d = ev?.data ?? ev;
      if (d?.connection_id === request.id) {
        setStatus('disconnected');
        setMessages((prev) => {
          const next = { id: `${Date.now()}-d`, direction: 'sys' as const, event: 'disconnected', data: d.reason || '', timestamp: new Date().toLocaleTimeString() };
          return prev.length >= 500 ? [next, ...prev.slice(0, 499)] : [next, ...prev];
        });
      }
    });
    return () => {
      if (typeof u1 === 'function') u1();
      if (typeof u2 === 'function') u2();
      if (typeof u3 === 'function') u3();
    };
  }, [request.id]);

  const handleConnect = async () => {
    const url = resolveEnv(request.url || '').trim();
    if (!url) {
      showToast('Socket.IO server URL is required', 'error');
      return;
    }
    setStatus('connecting');
    try {
      await ConnectSocketIO({
        connection_id: request.id,
        url,
        namespace: resolveEnv(namespace),
        path: resolveEnv(sioPath),
        auth_json: resolveEnv(authJson),
        ...resolveTlsPayloadForUrl(url),
      });
    } catch (err: any) {
      setStatus('disconnected');
      showToast(err?.message || 'Socket.IO connection failed', 'error');
    }
  };

  const handleDisconnect = async () => {
    await DisconnectSocketIO(request.id);
    setStatus('disconnected');
  };

  const handleEmit = async () => {
    if (!eventName.trim()) return;
    try {
      await EmitSocketIO(request.id, eventName.trim(), resolveEnv(payloadJson));
    } catch (err: any) {
      showToast(err?.message || 'Emit failed', 'error');
    }
  };

  return (
    <div className="flex flex-col h-full bg-surface-container-lowest p-4 space-y-3 overflow-hidden">
      <div className="flex items-center gap-2">
        <span className="px-2.5 py-1.5 rounded-lg bg-cyan-500/15 text-cyan-400 font-mono text-xs font-bold">
          SOCKET.IO
        </span>
        <input
          type="text"
          value={request.url}
          onChange={(e) => onUpdateRequest({ url: e.target.value })}
          placeholder="http://localhost:3000"
          className="flex-1 rounded-lg bg-surface-container border border-outline-variant px-3 py-1.5 text-xs font-mono text-on-surface"
        />
        {status === 'connected' ? (
          <button
            type="button"
            onClick={handleDisconnect}
            className="px-4 py-1.5 rounded-lg bg-error text-on-error text-xs font-bold cursor-pointer"
          >
            Disconnect
          </button>
        ) : (
          <button
            type="button"
            onClick={handleConnect}
            disabled={status === 'connecting'}
            className="px-4 py-1.5 rounded-lg bg-primary text-on-primary text-xs font-bold cursor-pointer"
          >
            {status === 'connecting' ? 'Connecting...' : 'Connect'}
          </button>
        )}
      </div>

      <div className="grid grid-cols-3 gap-2">
        <input
          type="text"
          value={namespace}
          onChange={(e) => {
            setNamespace(e.target.value);
            updateSioField({ namespace: e.target.value });
          }}
          placeholder="Namespace (/)"
          className="rounded-lg bg-surface-container border border-outline-variant px-2.5 py-1 text-xs font-mono text-on-surface"
        />
        <input
          type="text"
          value={sioPath}
          onChange={(e) => {
            setSioPath(e.target.value);
            updateSioField({ path: e.target.value });
          }}
          placeholder="Path (/socket.io/)"
          className="rounded-lg bg-surface-container border border-outline-variant px-2.5 py-1 text-xs font-mono text-on-surface"
        />
        <input
          type="text"
          value={authJson}
          onChange={(e) => {
            setAuthJson(e.target.value);
            updateSioField({ authJson: e.target.value });
          }}
          placeholder='Auth JSON ({"token":"..."})'
          className="rounded-lg bg-surface-container border border-outline-variant px-2.5 py-1 text-xs font-mono text-on-surface"
        />
      </div>

      <div className="p-3 rounded-xl bg-surface-container border border-outline-variant/60 space-y-2">
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={eventName}
            onChange={(e) => {
              setEventName(e.target.value);
              updateSioField({ eventName: e.target.value });
            }}
            placeholder="Event name"
            className="w-48 rounded-lg bg-surface-container-lowest border border-outline-variant px-2.5 py-1.5 text-xs font-mono text-on-surface"
          />
          <button
            type="button"
            onClick={handleEmit}
            disabled={status !== 'connected'}
            className="px-3 py-1.5 rounded-lg bg-primary text-on-primary text-xs font-bold disabled:opacity-40 cursor-pointer"
          >
            Emit Event
          </button>
        </div>
        <textarea
          rows={3}
          value={payloadJson}
          onChange={(e) => {
            setPayloadJson(e.target.value);
            updateSioField({ payloadJson: e.target.value });
          }}
          placeholder='{"message": "hello"}'
          className="w-full rounded-lg bg-surface-container-lowest border border-outline-variant p-2 text-xs font-mono text-on-surface"
        />
      </div>

      <div className="flex-1 overflow-y-auto rounded-xl border border-outline-variant/60 bg-surface-container p-2 space-y-1.5">
        {messages.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-on-surface-variant/60">
            No Socket.IO events yet.
          </div>
        ) : (
          messages.map((m) => (
            <div key={m.id} className="p-2 rounded-lg bg-surface-container-lowest border border-outline-variant/40 text-xs font-mono">
              <div className="flex items-center justify-between text-[10px] text-on-surface-variant mb-0.5">
                <span className={m.direction === 'out' ? 'text-primary font-bold' : m.direction === 'in' ? 'text-emerald-400 font-bold' : 'text-amber-400'}>
                  {m.direction.toUpperCase()} · {m.event}
                </span>
                <span>{m.timestamp}</span>
              </div>
              {m.data && <div className="text-on-surface break-all">{m.data}</div>}
            </div>
          ))
        )}
      </div>
    </div>
  );
};
