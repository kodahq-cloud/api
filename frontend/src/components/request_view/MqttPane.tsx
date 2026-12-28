import React, { useState, useEffect } from 'react';
import { ApiRequestItem, Environment } from '../../types/request';
import {
  ConnectMQTT,
  SubscribeMQTT,
  UnsubscribeMQTT,
  PublishMQTT,
  DisconnectMQTT,
} from '../../../bindings/github.com/kodahq-cloud/api/app';
import { Events } from '@wailsio/runtime';
import { resolveTlsPayloadForUrl } from '../../utils/tlsSettings';

interface MqttPaneProps {
  request: ApiRequestItem;
  activeEnvironment: Environment | null;
  onUpdateRequest: (updates: Partial<ApiRequestItem>) => void;
  showToast: (msg: string, type: 'success' | 'error' | 'info') => void;
}

interface MqttMessage {
  id: string;
  direction: 'in' | 'out' | 'sys';
  topic: string;
  payload: string;
  qos: number;
  timestamp: string;
}

export const MqttPane: React.FC<MqttPaneProps> = ({
  request,
  activeEnvironment,
  onUpdateRequest,
  showToast,
}) => {
  const [status, setStatus] = useState<'disconnected' | 'connecting' | 'connected'>('disconnected');
  const mqttCfg = request.mqttConfig || {};
  const [clientId, setClientId] = useState(mqttCfg.clientId ?? '');
  const [username, setUsername] = useState(mqttCfg.username ?? '');
  const [password, setPassword] = useState(mqttCfg.password ?? '');
  const [subTopic, setSubTopic] = useState(mqttCfg.subTopic ?? 'sensors/#');
  const [subscribedTopics, setSubscribedTopics] = useState<string[]>([]);
  const [pubTopic, setPubTopic] = useState(mqttCfg.pubTopic ?? 'sensors/temp');
  const [pubQos, setPubQos] = useState(mqttCfg.pubQos ?? 0);
  const [pubRetain, setPubRetain] = useState(mqttCfg.pubRetain ?? false);
  const [pubPayload, setPubPayload] = useState(mqttCfg.pubPayload ?? '{"temp": 24.5}');
  const [messages, setMessages] = useState<MqttMessage[]>([]);

  useEffect(() => {
    const cfg = request.mqttConfig || {};
    setClientId(cfg.clientId ?? '');
    setUsername(cfg.username ?? '');
    setPassword(cfg.password ?? '');
    setSubTopic(cfg.subTopic ?? 'sensors/#');
    setPubTopic(cfg.pubTopic ?? 'sensors/temp');
    setPubQos(cfg.pubQos ?? 0);
    setPubRetain(cfg.pubRetain ?? false);
    setPubPayload(cfg.pubPayload ?? '{"temp": 24.5}');
  }, [request.id]);

  const updateMqttField = (patch: NonNullable<ApiRequestItem['mqttConfig']>) => {
    onUpdateRequest({
      mqttConfig: {
        clientId,
        username,
        password,
        subTopic,
        pubTopic,
        pubQos,
        pubRetain,
        pubPayload,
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
    const u1 = Events?.On?.('mqtt:connected', (ev: any) => {
      const d = ev?.data ?? ev;
      if (d?.connection_id === request.id) {
        setStatus('connected');
      }
    });
    const u2 = Events?.On?.('mqtt:message', (ev: any) => {
      const d = ev?.data ?? ev;
      if (d?.connection_id === request.id) {
        setMessages((prev) => {
          const next = {
            id: `${Date.now()}-${Math.random()}`,
            direction: (d.direction === 'out' ? 'out' : 'in') as 'in' | 'out',
            topic: d.topic || '',
            payload: d.payload || '',
            qos: d.qos || 0,
            timestamp: new Date().toLocaleTimeString(),
          };
          return prev.length >= 500 ? [next, ...prev.slice(0, 499)] : [next, ...prev];
        });
      }
    });
    const u3 = Events?.On?.('mqtt:disconnected', (ev: any) => {
      const d = ev?.data ?? ev;
      if (d?.connection_id === request.id) {
        setStatus('disconnected');
        setSubscribedTopics([]);
      }
    });
    return () => {
      if (typeof u1 === 'function') u1();
      if (typeof u2 === 'function') u2();
      if (typeof u3 === 'function') u3();
    };
  }, [request.id]);

  const handleConnect = async () => {
    const brokerUrl = resolveEnv(request.url || '').trim();
    if (!brokerUrl) {
      showToast('MQTT broker URL is required (e.g. mqtt://localhost:1883)', 'error');
      return;
    }
    setStatus('connecting');
    try {
      await ConnectMQTT({
        connection_id: request.id,
        broker_url: brokerUrl,
        client_id: resolveEnv(clientId),
        username: resolveEnv(username),
        password: resolveEnv(password),
        ...resolveTlsPayloadForUrl(brokerUrl),
      });
      setStatus('connected');
    } catch (err: any) {
      setStatus('disconnected');
      showToast(err?.message || 'MQTT connection failed', 'error');
    }
  };

  const handleDisconnect = async () => {
    await DisconnectMQTT(request.id);
    setStatus('disconnected');
    setSubscribedTopics([]);
  };

  const handleSubscribe = async () => {
    const t = resolveEnv(subTopic).trim();
    if (!t) return;
    try {
      await SubscribeMQTT(request.id, t, 0);
      if (!subscribedTopics.includes(t)) {
        setSubscribedTopics((prev) => [...prev, t]);
      }
    } catch (err: any) {
      showToast(err?.message || 'Subscribe failed', 'error');
    }
  };

  const handleUnsubscribe = async (t: string) => {
    try {
      await UnsubscribeMQTT(request.id, t);
      setSubscribedTopics((prev) => prev.filter((x) => x !== t));
    } catch (err: any) {
      showToast(err?.message || 'Unsubscribe failed', 'error');
    }
  };

  const handlePublish = async () => {
    const t = resolveEnv(pubTopic).trim();
    if (!t) return;
    try {
      await PublishMQTT(request.id, t, resolveEnv(pubPayload), pubQos, pubRetain);
    } catch (err: any) {
      showToast(err?.message || 'Publish failed', 'error');
    }
  };

  return (
    <div className="flex flex-col h-full bg-surface-container-lowest p-4 space-y-3 overflow-hidden">
      <div className="flex items-center gap-2">
        <span className="px-2.5 py-1.5 rounded-lg bg-teal-500/15 text-teal-400 font-mono text-xs font-bold">
          MQTT
        </span>
        <input
          type="text"
          value={request.url}
          onChange={(e) => onUpdateRequest({ url: e.target.value })}
          placeholder="mqtt://localhost:1883 or mqtts://broker.emqx.io:8883"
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
          value={clientId}
          onChange={(e) => {
            setClientId(e.target.value);
            updateMqttField({ clientId: e.target.value });
          }}
          placeholder="Client ID (optional)"
          className="rounded-lg bg-surface-container border border-outline-variant px-2.5 py-1 text-xs font-mono text-on-surface"
        />
        <input
          type="text"
          value={username}
          onChange={(e) => {
            setUsername(e.target.value);
            updateMqttField({ username: e.target.value });
          }}
          placeholder="Username (optional)"
          className="rounded-lg bg-surface-container border border-outline-variant px-2.5 py-1 text-xs font-mono text-on-surface"
        />
        <input
          type="password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            updateMqttField({ password: e.target.value });
          }}
          placeholder="Password (optional)"
          className="rounded-lg bg-surface-container border border-outline-variant px-2.5 py-1 text-xs font-mono text-on-surface"
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        {/* Subscribe */}
        <div className="p-3 rounded-xl bg-surface-container border border-outline-variant/60 space-y-2">
          <div className="text-[11px] font-bold text-on-surface uppercase">Subscribe Topic</div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={subTopic}
              onChange={(e) => {
                setSubTopic(e.target.value);
                updateMqttField({ subTopic: e.target.value });
              }}
              placeholder="sensors/#"
              className="flex-1 rounded-lg bg-surface-container-lowest border border-outline-variant px-2.5 py-1 text-xs font-mono text-on-surface"
            />
            <button
              type="button"
              onClick={handleSubscribe}
              disabled={status !== 'connected'}
              className="px-3 py-1 rounded-lg bg-primary text-on-primary text-xs font-bold disabled:opacity-40 cursor-pointer"
            >
              Subscribe
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {subscribedTopics.map((t) => (
              <span
                key={t}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary/15 text-primary text-[11px] font-mono"
              >
                {t}
                <button type="button" onClick={() => handleUnsubscribe(t)} className="hover:text-error cursor-pointer">
                  ×
                </button>
              </span>
            ))}
          </div>
        </div>

        {/* Publish */}
        <div className="p-3 rounded-xl bg-surface-container border border-outline-variant/60 space-y-2">
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={pubTopic}
              onChange={(e) => {
                setPubTopic(e.target.value);
                updateMqttField({ pubTopic: e.target.value });
              }}
              placeholder="Publish topic"
              className="flex-1 rounded-lg bg-surface-container-lowest border border-outline-variant px-2.5 py-1 text-xs font-mono text-on-surface"
            />
            <select
              value={pubQos}
              onChange={(e) => {
                const q = Number(e.target.value);
                setPubQos(q);
                updateMqttField({ pubQos: q });
              }}
              className="rounded-lg bg-surface-container-lowest border border-outline-variant px-2 py-1 text-xs text-on-surface"
            >
              <option value={0}>QoS 0</option>
              <option value={1}>QoS 1</option>
            </select>
            <label className="flex items-center gap-1 text-[11px] text-on-surface-variant">
              <input
                type="checkbox"
                checked={pubRetain}
                onChange={(e) => {
                  setPubRetain(e.target.checked);
                  updateMqttField({ pubRetain: e.target.checked });
                }}
              />
              Retain
            </label>
            <button
              type="button"
              onClick={handlePublish}
              disabled={status !== 'connected'}
              className="px-3 py-1 rounded-lg bg-primary text-on-primary text-xs font-bold disabled:opacity-40 cursor-pointer"
            >
              Publish
            </button>
          </div>
          <textarea
            rows={2}
            value={pubPayload}
            onChange={(e) => {
              setPubPayload(e.target.value);
              updateMqttField({ pubPayload: e.target.value });
            }}
            className="w-full rounded-lg bg-surface-container-lowest border border-outline-variant p-2 text-xs font-mono text-on-surface"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto rounded-xl border border-outline-variant/60 bg-surface-container p-2 space-y-1.5">
        {messages.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-on-surface-variant/60">
            No MQTT messages yet.
          </div>
        ) : (
          messages.map((m) => (
            <div key={m.id} className="p-2 rounded-lg bg-surface-container-lowest border border-outline-variant/40 text-xs font-mono">
              <div className="flex items-center justify-between text-[10px] text-on-surface-variant mb-0.5">
                <span className={m.direction === 'out' ? 'text-primary font-bold' : 'text-emerald-400 font-bold'}>
                  {m.direction.toUpperCase()} · {m.topic} (QoS {m.qos})
                </span>
                <span>{m.timestamp}</span>
              </div>
              <div className="text-on-surface break-all">{m.payload}</div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
