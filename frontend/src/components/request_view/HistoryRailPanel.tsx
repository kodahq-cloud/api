import React from 'react';
import { MaterialIcon } from '../icons/MaterialIcon';
import { HistoryItem } from '../../types/request';
import { getMethodColor } from '../../constants/headers';

interface HistoryRailPanelProps {
  historyList: HistoryItem[];
  onSelectHistoryItem: (item: HistoryItem) => void;
  onDeleteHistoryItem: (e: React.MouseEvent, id: string) => void;
  onClearHistory: () => void;
}

export const HistoryRailPanel: React.FC<HistoryRailPanelProps> = ({
  historyList,
  onSelectHistoryItem,
  onDeleteHistoryItem,
  onClearHistory,
}) => {
  const getMethodBadgeColor = (method: string) => {
    const c = getMethodColor(method);
    return `${c.text} ${c.bg} ${c.border}`;
  };

  const getStatusBadgeColor = (status: number) => {
    if (status >= 200 && status < 300) return 'text-success';
    if (status >= 300 && status < 400) return 'text-proto-info';
    if (status >= 400 && status < 500) return 'text-warning';
    return 'text-destructive';
  };

  return (
    <div className="w-full h-full bg-surface-container-low border-r border-outline-variant/60 flex flex-col p-3 select-none">
      <div className="flex items-center justify-between pb-2 border-b border-outline-variant mb-2">
        <h2 className="font-headline-sm text-xs font-bold text-on-surface">Request History</h2>
        {historyList.length > 0 && (
          <button
            type="button"
            onClick={onClearHistory}
            className="text-2xs text-error hover:underline cursor-pointer"
          >
            Clear All
          </button>
        )}
      </div>
      <div className="flex-1 overflow-y-auto space-y-1.5 custom-scrollbar">
        {historyList.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-center text-on-surface-variant/60">
            <MaterialIcon name="history" className="text-icon-2xl opacity-40 mb-1" />
            <p className="text-xs">No request history yet</p>
            <p className="text-2xs text-on-surface-variant/40 mt-0.5">Executed requests will appear here</p>
          </div>
        ) : (
          historyList.map((item) => (
            <div
              key={item.id}
              onClick={() => onSelectHistoryItem(item)}
              className="group relative p-2.5 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant/40 hover:border-outline-variant transition-all cursor-pointer text-xs space-y-1.5"
              title="Click to restore snapshot"
            >
              <div className="flex items-center justify-between gap-1">
                <div className="flex items-center gap-1.5">
                  <span className={`px-1.5 py-0.5 rounded font-mono font-bold text-3xs border ${getMethodBadgeColor(item.method)}`}>
                    {item.method}
                  </span>
                  <span className={`font-mono text-2xs font-semibold ${getStatusBadgeColor(item.status)}`}>
                    {item.status || 'ERR'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-2xs text-on-surface-variant/60 font-mono">
                    {item.timeMs > 0 ? `${item.timeMs}ms` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => onDeleteHistoryItem(e, item.id)}
                    className="opacity-0 group-hover:opacity-100 p-0.5 rounded text-on-surface-variant hover:text-error hover:bg-surface-container transition-all cursor-pointer"
                    title="Delete from history"
                  >
                    <MaterialIcon name="delete" className="text-ui" />
                  </button>
                </div>
              </div>
              <p className="text-on-surface truncate font-mono text-label font-medium" title={item.url}>
                {item.name ? `${item.name} - ` : ''}{item.url || 'No URL'}
              </p>
              <div className="text-3xs text-on-surface-variant/50 font-mono flex items-center justify-between">
                <span>{item.timestamp || ''}</span>
                {item.sizeBytes && item.sizeBytes > 0 ? (
                  <span>{item.sizeBytes < 1024 ? `${item.sizeBytes} B` : `${(item.sizeBytes / 1024).toFixed(1)} KB`}</span>
                ) : null}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
