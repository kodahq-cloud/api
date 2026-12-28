import React, { useRef, useEffect, useState } from 'react';
import { ApiRequestItem, HttpMethod, RequestProtocol } from '../../types/request';
import { METHOD_COLORS, getMethodColor } from '../../constants/headers';
import { useI18n } from '../../utils/i18n';
import { GraphqlIcon } from '../icons/GraphqlIcon';

interface RequestTabBarProps {
  openTabs: string[];
  activeRequestId: string;
  requests: ApiRequestItem[];
  draftRequests: Record<string, ApiRequestItem>;
  isRequestDirty: (id: string) => boolean;
  onSelectTab: (id: string) => void;
  onCloseTab: (id: string, e: React.MouseEvent) => void;
  onCloseOtherTabs: (id: string) => void;
  onCloseAllTabs: () => void;
  onDuplicateTab: (id: string) => void;
  onNewTab: (protocol?: RequestProtocol) => void;
  onReorderTabs?: (newOrder: string[]) => void;
}

export const RequestTabBar: React.FC<RequestTabBarProps> = ({
  openTabs,
  activeRequestId,
  requests,
  draftRequests,
  isRequestDirty,
  onSelectTab,
  onCloseTab,
  onCloseOtherTabs,
  onCloseAllTabs,
  onDuplicateTab,
  onNewTab,
  onReorderTabs,
}) => {
  const { t } = useI18n();
  const [contextMenuTabId, setContextMenuTabId] = React.useState<string | null>(null);
  const [contextMenuPos, setContextMenuPos] = React.useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [showProtocolDropdown, setShowProtocolDropdown] = useState(false);
  const [draggedTabId, setDraggedTabId] = useState<string | null>(null);
  const [dragOverTabId, setDragOverTabId] = useState<string | null>(null);
  const tabBarRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutsideClick = () => {
      setContextMenuTabId(null);
      setShowProtocolDropdown(false);
    };
    window.addEventListener('click', handleOutsideClick);
    return () => window.removeEventListener('click', handleOutsideClick);
  }, []);

  const getRequestForTab = (id: string): ApiRequestItem | undefined => {
    if (draftRequests[id]) return draftRequests[id];
    return requests.find((r) => r.id === id);
  };

  const handleContextMenu = (id: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenuPos({ x: e.clientX, y: e.clientY });
    setContextMenuTabId(id);
  };

  return (
    <div
      ref={tabBarRef}
      className="flex items-center bg-surface-container-low border-b border-outline-variant/60 px-2 pt-1 gap-1 overflow-x-auto select-none shrink-0"
    >
      {openTabs.map((tabId) => {
        const req = getRequestForTab(tabId);
        const isActive = tabId === activeRequestId;
        const dirty = isRequestDirty(tabId);
        const method = (req?.method || 'GET') as HttpMethod;
        const methodColor = getMethodColor(method).text;
        const tabTitle = req?.name || t('request.untitled', 'Untitled Request');
        const isDragged = draggedTabId === tabId;
        const isDragOver = dragOverTabId === tabId && draggedTabId !== tabId;

        return (
          <div
            key={tabId}
            title={tabTitle}
            draggable={Boolean(onReorderTabs)}
            onDragStart={(e) => {
              if (!onReorderTabs) return;
              setDraggedTabId(tabId);
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', tabId);
            }}
            onDragOver={(e) => {
              if (!onReorderTabs) return;
              const fromId = draggedTabId || e.dataTransfer?.getData('text/plain');
              if (!fromId || fromId === tabId) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              if (dragOverTabId !== tabId) {
                setDragOverTabId(tabId);
              }
            }}
            onDragLeave={(e) => {
              if (dragOverTabId === tabId && !e.currentTarget.contains(e.relatedTarget as Node)) {
                setDragOverTabId(null);
              }
            }}
            onDrop={(e) => {
              if (!onReorderTabs) return;
              e.preventDefault();
              const fromId = draggedTabId || e.dataTransfer.getData('text/plain');
              if (fromId && fromId !== tabId) {
                const fromIndex = openTabs.indexOf(fromId);
                const toIndex = openTabs.indexOf(tabId);
                if (fromIndex !== -1 && toIndex !== -1) {
                  const next = [...openTabs];
                  const [moved] = next.splice(fromIndex, 1);
                  next.splice(toIndex, 0, moved);
                  onReorderTabs(next);
                }
              }
              setDraggedTabId(null);
              setDragOverTabId(null);
            }}
            onDragEnd={() => {
              setDraggedTabId(null);
              setDragOverTabId(null);
            }}
            onClick={() => onSelectTab(tabId)}
            onContextMenu={(e) => handleContextMenu(tabId, e)}
            className={`group relative flex items-center gap-2 px-3 py-1.5 rounded-t-xl border-t border-x transition-all cursor-pointer min-w-[120px] max-w-[200px] ${
              isActive
                ? 'bg-surface border-outline-variant/80 text-on-surface shadow-2xs font-semibold'
                : 'bg-surface-container-low border-transparent text-on-surface-variant hover:bg-surface-container hover:text-on-surface'
            } ${isDragged ? 'opacity-50' : ''} ${isDragOver ? 'ring-2 ring-primary/60 bg-primary/10' : ''}`}
          >
            {/* Method pill or Protocol Icon */}
            {req?.protocol === 'graphql' ? (
              <GraphqlIcon size={12} className="text-[#e535ab] shrink-0" />
            ) : (
              <span className={`text-[10px] font-mono font-bold shrink-0 ${methodColor}`}>
                {req?.protocol === 'grpc' ? 'gRPC' : req?.protocol === 'websocket' ? 'WS' : req?.protocol === 'sse' ? 'SSE' : req?.protocol === 'socketio' ? 'SIO' : req?.protocol === 'mqtt' ? 'MQTT' : method}
              </span>
            )}

            {/* Dirty Indicator on the left of name */}
            {dirty && (
              <span
                className="w-2 h-2 rounded-full bg-amber-400 shrink-0 shadow-xs"
                title="Unsaved changes (Press Ctrl+S / ⌘+S to save)"
              />
            )}

            {/* Request Name */}
            <span className="truncate text-xs flex-1 min-w-0">{tabTitle}</span>

            {/* Close Button */}
            <button
              type="button"
              onClick={(e) => onCloseTab(tabId, e)}
              className="p-0.5 rounded text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest cursor-pointer shrink-0 ml-0.5 flex items-center justify-center"
              title={t('common.close', 'Close tab')}
            >
              <span className="material-symbols-outlined text-[13px]">close</span>
            </button>
          </div>
        );
      })}

      {/* New Tab Button */}
      <div className="relative">
        <button
          type="button"
          data-testid="tab-add-dropdown-btn"
          onClick={(e) => {
            e.stopPropagation();
            onNewTab('rest');
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setShowProtocolDropdown(!showProtocolDropdown);
          }}
          className="p-1.5 text-on-surface-variant hover:text-on-surface hover:bg-surface-container rounded-lg transition-colors cursor-pointer shrink-0 mb-1"
          title={t('request.newTab', 'New Tab (Click for HTTP, Right-Click for more protocols)')}
        >
          <span className="material-symbols-outlined text-[18px]">add</span>
        </button>

        {showProtocolDropdown && (
          <div
            className="absolute left-0 top-full mt-1 w-44 bg-surface border border-outline-variant rounded-xl shadow-2xl py-1 z-50 animate-scale-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-3 py-1.5 text-[10px] uppercase font-bold tracking-wider text-on-surface-variant border-b border-outline-variant/50">
              New Request
            </div>
            <button
              type="button"
              onClick={() => {
                onNewTab('rest');
                setShowProtocolDropdown(false);
              }}
              className="w-full px-3 py-1.5 text-left text-xs text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px] text-primary">http</span>
              <span>HTTP / REST</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onNewTab('graphql');
                setShowProtocolDropdown(false);
              }}
              className="w-full px-3 py-1.5 text-left text-xs text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px] text-pink-400">graphql</span>
              <span>GraphQL</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onNewTab('grpc');
                setShowProtocolDropdown(false);
              }}
              className="w-full px-3 py-1.5 text-left text-xs text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px] text-[var(--koda-accent)]">hub</span>
              <span>gRPC</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onNewTab('websocket');
                setShowProtocolDropdown(false);
              }}
              className="w-full px-3 py-1.5 text-left text-xs text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px] text-emerald-400">sync_alt</span>
              <span>WebSocket</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onNewTab('sse');
                setShowProtocolDropdown(false);
              }}
              className="w-full px-3 py-1.5 text-left text-xs text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px] text-teal-400">podcasts</span>
              <span>SSE (Event Stream)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onNewTab('socketio');
                setShowProtocolDropdown(false);
              }}
              className="w-full px-3 py-1.5 text-left text-xs text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px] text-cyan-400">hub</span>
              <span>Socket.IO</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onNewTab('mqtt');
                setShowProtocolDropdown(false);
              }}
              className="w-full px-3 py-1.5 text-left text-xs text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px] text-teal-300">sensors</span>
              <span>MQTT</span>
            </button>
          </div>
        )}
      </div>

      {/* Context Menu Dropdown */}
      {contextMenuTabId && (
        <div
          style={{
            position: 'fixed',
            left: `${contextMenuPos.x}px`,
            top: `${contextMenuPos.y}px`,
            zIndex: 9999,
          }}
          className="bg-surface border border-outline-variant rounded-xl shadow-xl py-1 w-44 text-xs animate-scale-up"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              onDuplicateTab(contextMenuTabId);
              setContextMenuTabId(null);
            }}
            className="w-full px-3 py-1.5 text-left text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[15px] text-on-surface-variant">content_copy</span>
            <span>{t('request.duplicate', 'Duplicate Tab')}</span>
          </button>
          <button
            type="button"
            onClick={(e) => {
              onCloseTab(contextMenuTabId, e);
              setContextMenuTabId(null);
            }}
            className="w-full px-3 py-1.5 text-left text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[15px] text-on-surface-variant">close</span>
            <span>{t('common.close', 'Close')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onCloseOtherTabs(contextMenuTabId);
              setContextMenuTabId(null);
            }}
            className="w-full px-3 py-1.5 text-left text-on-surface hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[15px] text-on-surface-variant">tab_close</span>
            <span>{t('request.closeOthers', 'Close Others')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onCloseAllTabs();
              setContextMenuTabId(null);
            }}
            className="w-full px-3 py-1.5 text-left text-error hover:bg-error/10 flex items-center gap-2 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[15px] text-error">close_fullscreen</span>
            <span>{t('request.closeAll', 'Close All')}</span>
          </button>
        </div>
      )}
    </div>
  );
};
