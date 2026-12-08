import React, { useState } from 'react';
import { ApiResponseState, HistoryItem } from '../../types/request';
import { useI18n } from '../../utils/i18n';
import { CodeEditor } from '../CodeEditor';
import { TestExecutionOutput } from '../../utils/testRunner';
import { computeLineDiff } from '../../utils/responseDiff';

interface ResponsePaneProps {
  response: ApiResponseState | null;
  isLoading: boolean;
  testExecution?: TestExecutionOutput | null;
  requestHistory?: HistoryItem[];
  onSelectHistoryItem?: (item: HistoryItem) => void;
  onDeleteHistoryItem?: (e: React.MouseEvent, id: string) => void;
  onClearRequestHistory?: () => void;
}

type ResponseTab = 'body' | 'headers' | 'cookies' | 'tests' | 'diff';
type BodyViewMode = 'pretty' | 'raw' | 'preview';

export const ResponsePane: React.FC<ResponsePaneProps> = ({
  response,
  isLoading,
  testExecution,
  requestHistory,
  onSelectHistoryItem,
  onDeleteHistoryItem,
  onClearRequestHistory,
}) => {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<ResponseTab>('body');
  const [bodyMode, setBodyMode] = useState<BodyViewMode>('pretty');
  const [isCopied, setIsCopied] = useState(false);
  const [showHistoryDropdown, setShowHistoryDropdown] = useState(false);
  const [pinnedBaseline, setPinnedBaseline] = useState<{ status: number; body: string; label: string } | null>(null);

  const historyButton = (
    <div className="relative">
      <button
        type="button"
        data-testid="request-history-btn"
        onClick={() => setShowHistoryDropdown(!showHistoryDropdown)}
        className={`px-2 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer border ${
          showHistoryDropdown
            ? 'bg-primary/20 text-primary border-primary/40 shadow-xs'
            : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high border-outline-variant/60'
        }`}
        title={t('request.requestHistory', 'Request History')}
      >
        <span className="material-symbols-outlined text-[15px]">history</span>
        <span className="text-[11px] font-semibold">{t('request.history', 'History')}</span>
        {requestHistory && requestHistory.length > 0 && (
          <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold bg-primary/20 text-primary">
            {requestHistory.length}
          </span>
        )}
      </button>

      {showHistoryDropdown && (
        <div
          data-testid="request-history-popover"
          className="absolute right-0 top-full mt-1.5 w-80 max-h-96 bg-surface border border-outline-variant rounded-2xl shadow-2xl z-40 flex flex-col overflow-hidden animate-scale-up"
        >
          <div className="flex items-center justify-between px-3.5 py-2.5 bg-surface-container-low border-b border-outline-variant">
            <div className="flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[16px] text-primary">history</span>
              <span className="text-xs font-bold text-on-surface">Request History</span>
              <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-surface-container text-on-surface-variant font-semibold">
                {requestHistory?.length || 0}
              </span>
            </div>
            <div className="flex items-center gap-1">
              {requestHistory && requestHistory.length > 0 && onClearRequestHistory && (
                <button
                  type="button"
                  onClick={onClearRequestHistory}
                  className="text-[10px] text-error hover:underline px-1.5 py-0.5 cursor-pointer"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowHistoryDropdown(false)}
                className="p-1 rounded text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
              >
                <span className="material-symbols-outlined text-[14px]">close</span>
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1.5 custom-scrollbar max-h-80">
            {!requestHistory || requestHistory.length === 0 ? (
              <div className="py-8 text-center text-on-surface-variant/60">
                <span className="material-symbols-outlined text-[28px] opacity-40 mb-1">history</span>
                <p className="text-xs font-medium">No history for this request</p>
                <p className="text-[10px] text-on-surface-variant/40 mt-0.5">Executions will be recorded here</p>
              </div>
            ) : (
              requestHistory.map((item) => {
                const isItemSuccess = item.status >= 200 && item.status < 300;
                const statusColor = isItemSuccess
                  ? 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30'
                  : item.status >= 400
                  ? 'text-red-400 bg-red-500/10 border-red-500/30'
                  : 'text-on-surface-variant bg-surface-container border-outline-variant';

                return (
                  <div
                    key={item.id}
                    onClick={() => {
                      onSelectHistoryItem?.(item);
                      setShowHistoryDropdown(false);
                    }}
                    className="group relative p-2.5 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant/50 hover:border-primary/50 transition-all cursor-pointer text-xs space-y-1"
                    title="Click to view this response snapshot"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <div className="flex items-center gap-1.5">
                        <span className={`px-1.5 py-0.5 rounded font-mono font-bold text-[9px] border ${statusColor}`}>
                          {item.status || 'ERR'}
                        </span>
                        <span className="font-mono text-[10px] font-bold text-on-surface">
                          {item.method}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] text-on-surface-variant font-mono">
                          {item.timeMs > 0 ? `${item.timeMs}ms` : ''}
                        </span>
                        {onDeleteHistoryItem && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteHistoryItem(e, item.id);
                            }}
                            className="opacity-0 group-hover:opacity-100 p-0.5 rounded text-on-surface-variant hover:text-error hover:bg-surface-container transition-all cursor-pointer"
                            title="Delete from history"
                          >
                            <span className="material-symbols-outlined text-[13px]">delete</span>
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-on-surface-variant/70">
                      <span className="truncate max-w-[170px] font-mono">{item.url}</span>
                      <span>{item.timestamp || (item.createdAt ? new Date(item.createdAt).toLocaleTimeString() : '')}</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );

  if (isLoading) {
    return (
      <div className="flex-1 flex flex-col h-full bg-surface overflow-hidden relative">
        <div className="flex items-center justify-between px-4 py-2 bg-surface-container-low border-b border-outline-variant/60">
          <div className="flex items-center gap-2 text-xs text-on-surface-variant">
            <span className="material-symbols-outlined text-[16px] text-primary animate-spin">progress_activity</span>
            <span className="font-medium">{t('request.sending', 'Sending Request...')}</span>
          </div>
          {historyButton}
        </div>
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-on-surface-variant">
          <span className="material-symbols-outlined text-[32px] text-primary animate-spin mb-2">
            progress_activity
          </span>
          <p className="text-xs font-semibold text-on-surface">{t('request.sending', 'Sending Request...')}</p>
          <p className="text-[11px] text-on-surface-variant mt-0.5">{t('request.waiting', 'Waiting for response from server')}</p>
        </div>
      </div>
    );
  }

  if (!response) {
    return (
      <div className="flex-1 flex flex-col h-full bg-surface overflow-hidden relative">
        <div className="flex items-center justify-between px-4 py-2 bg-surface-container-low border-b border-outline-variant/60">
          <span className="text-xs font-semibold text-on-surface-variant">{t('request.response', 'Response')}</span>
          {historyButton}
        </div>
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-on-surface-variant">
          <div className="w-12 h-12 rounded-xl bg-surface-container-high flex items-center justify-center text-on-surface-variant/40 mb-2 border border-outline-variant/60 shadow-2xs">
            <span className="material-symbols-outlined text-[24px]">send</span>
          </div>
          <p className="text-xs font-semibold text-on-surface">{t('request.noResponseYet', 'No Response Yet')}</p>
          <p className="text-[11px] text-on-surface-variant mt-0.5 max-w-xs">
            {t('request.hitSendPrompt', 'Click Send to execute this request and view response body, headers, and cookies.')}
          </p>
        </div>
      </div>
    );
  }

  const isSuccess = response.status >= 200 && response.status < 300;
  const isRedirect = response.status >= 300 && response.status < 400;
  const isClientError = response.status >= 400 && response.status < 500;
  const isServerError = response.status >= 500;

  const statusColorClass = isSuccess
    ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
    : isRedirect
    ? 'bg-sky-400/15 text-sky-400 border-sky-400/30'
    : isClientError
    ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
    : isServerError
    ? 'bg-red-500/15 text-red-400 border-red-500/30'
    : 'bg-surface-container-high text-on-surface-variant border-outline-variant';

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const handleCopyBody = () => {
    if (response.body) {
      navigator.clipboard.writeText(response.body);
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 2000);
    }
  };

  const handleDownloadBody = () => {
    if (!response.body) return;
    const contentType = response.headers['content-type'] || 'text/plain';
    const isJson = contentType.includes('json');
    const blob = new Blob([response.body], { type: contentType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `response_${Date.now()}.${isJson ? 'json' : 'txt'}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  let formattedBody = response.body;
  if (bodyMode === 'pretty') {
    try {
      const parsed = JSON.parse(response.body);
      formattedBody = JSON.stringify(parsed, null, 2);
    } catch {
      formattedBody = response.body;
    }
  }

  const contentType = (response.headers?.['content-type'] || response.headers?.['Content-Type'] || '').toLowerCase();
  const trimmedBody = (response.body || '').trim();
  const isJson = contentType.includes('json') || response.isJson || trimmedBody.startsWith('{') || trimmedBody.startsWith('[');
  const isXml = contentType.includes('xml') || (!contentType.includes('html') && (trimmedBody.startsWith('<?xml') || trimmedBody.startsWith('<')));
  const isHtml = contentType.includes('html') || trimmedBody.toLowerCase().startsWith('<!doctype html') || trimmedBody.toLowerCase().startsWith('<html');

  const editorLanguage: 'json' | 'xml' | 'html' | 'text' = isJson ? 'json' : isXml ? 'xml' : isHtml ? 'html' : 'text';

  const headerEntries = Object.entries(response.headers || {});
  const cookieEntries = Object.entries(response.cookies || {});

  return (
    <div className="flex-1 flex flex-col h-full bg-surface overflow-hidden relative">
      {/* Response Header Status Bar */}
      <div className="flex items-center justify-between px-4 py-2 bg-surface-container-low border-b border-outline-variant/60 flex-wrap gap-2">
        {/* Status, Time, Size */}
        <div className="flex items-center gap-3 text-xs">
          <span className={`px-2.5 py-0.5 rounded-full font-mono font-bold text-[11px] border ${statusColorClass}`}>
            Status: {(() => {
              const text = response.statusText ? response.statusText.replace(new RegExp(`^${response.status}\\s*`, 'i'), '').trim() : '';
              return text ? `${response.status} ${text}` : `${response.status}`;
            })()}
          </span>
          <span className="text-on-surface-variant font-mono flex items-center gap-1">
            <span className="material-symbols-outlined text-[14px]">timer</span>
            Time: {response.timeMs} ms
          </span>
          <span className="text-on-surface-variant font-mono flex items-center gap-1">
            <span className="material-symbols-outlined text-[14px]">data_usage</span>
            Size: {formatSize(response.sizeBytes)}
          </span>
        </div>

        {/* Action buttons (Copy, Download, History) */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleCopyBody}
            className="p-1 rounded text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
            title={t('common.copy', 'Copy response')}
          >
            <span className="material-symbols-outlined text-[16px]">
              {isCopied ? 'check' : 'content_copy'}
            </span>
          </button>
          <button
            type="button"
            onClick={handleDownloadBody}
            className="p-1 rounded text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
            title={t('request.downloadResponse', 'Download response')}
          >
            <span className="material-symbols-outlined text-[16px]">download</span>
          </button>
          {historyButton}
        </div>
      </div>

      {/* Response Tabs (Body, Headers, Cookies, Test Results) */}
      <div className="flex items-center justify-between px-4 border-b border-outline-variant/60 bg-surface-container-lowest">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('body')}
            className={`py-2 px-3 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'body'
                ? 'border-primary text-primary'
                : 'border-transparent text-on-surface-variant hover:text-on-surface'
            }`}
          >
            {t('request.body', 'Body')}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('headers')}
            className={`py-2 px-3 text-xs font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'headers'
                ? 'border-primary text-primary'
                : 'border-transparent text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <span>{t('request.headers', 'Headers')}</span>
            <span className="text-[10px] font-mono px-1 rounded bg-surface-container text-on-surface-variant">
              {headerEntries.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('cookies')}
            className={`py-2 px-3 text-xs font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'cookies'
                ? 'border-primary text-primary'
                : 'border-transparent text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <span>{t('request.cookies', 'Cookies')}</span>
            <span className="text-[10px] font-mono px-1 rounded bg-surface-container text-on-surface-variant">
              {cookieEntries.length}
            </span>
          </button>
          {testExecution && (
            <button
              type="button"
              data-testid="tab-test-results"
              onClick={() => setActiveTab('tests')}
              className={`py-2 px-3 text-xs font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'tests'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <span>Test Results</span>
              <span
                className={`text-[10px] font-mono px-1.5 py-0.2 rounded font-bold ${
                  testExecution.passedCount === testExecution.totalCount
                    ? 'bg-emerald-500/20 text-emerald-400'
                    : 'bg-error/20 text-error'
                }`}
              >
                {testExecution.passedCount}/{testExecution.totalCount}
              </span>
            </button>
          )}
          <button
            type="button"
            data-testid="tab-response-diff"
            onClick={() => setActiveTab('diff')}
            className={`py-2 px-3 text-xs font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'diff'
                ? 'border-primary text-primary'
                : 'border-transparent text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <span>Diff</span>
            {pinnedBaseline && (
              <span className="w-1.5 h-1.5 rounded-full bg-primary" />
            )}
          </button>
        </div>

        <div className="flex items-center gap-1.5 py-1">
          <button
            type="button"
            onClick={() =>
              setPinnedBaseline({
                status: response.status,
                body: response.body || '',
                label: `HTTP ${response.status} (${new Date().toLocaleTimeString()})`,
              })
            }
            className="px-2 py-0.5 rounded text-[11px] font-medium bg-surface-container hover:bg-surface-container-high text-on-surface-variant hover:text-primary border border-outline-variant/50 cursor-pointer"
            title="Pin current response as Diff baseline"
          >
            {pinnedBaseline ? 'Update Baseline' : 'Pin Baseline'}
          </button>
          {activeTab === 'body' && (
            <div className="flex items-center gap-1">
            {(['pretty', 'raw', 'preview'] as BodyViewMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setBodyMode(mode)}
                className={`px-2 py-0.5 rounded text-[11px] font-medium uppercase transition-colors cursor-pointer ${
                  bodyMode === mode
                    ? 'bg-surface-container text-primary font-bold shadow-2xs'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {mode}
              </button>
            ))}
            </div>
          )}
        </div>
      </div>

      {/* Tab Panels */}
      <div className="flex-1 overflow-auto p-3">
        {activeTab === 'body' && (
          <div className="h-full">
            {bodyMode === 'preview' ? (
              <iframe
                title="Response Preview"
                srcDoc={response.body}
                sandbox="allow-same-origin"
                className="w-full h-full bg-white rounded-xl border border-outline-variant"
              />
            ) : (
              <CodeEditor
                language={editorLanguage}
                value={formattedBody}
                readOnly={true}
                height="100%"
                className="w-full h-full border border-outline-variant/60 rounded-xl"
              />
            )}
          </div>
        )}

        {activeTab === 'headers' && (
          <div className="border border-outline-variant/60 rounded-xl overflow-hidden bg-surface-container-low">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-outline-variant bg-surface-container-high/40 text-[11px] font-semibold text-on-surface-variant uppercase tracking-wider">
                  <th className="px-3 py-2 w-1/3">{t('request.headerKey', 'Header')}</th>
                  <th className="px-3 py-2">{t('request.headerValue', 'Value')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/40 font-mono">
                {headerEntries.map(([key, val]) => (
                  <tr key={key} className="hover:bg-surface-container-high/30">
                    <td className="px-3 py-2 font-semibold text-primary">{key}</td>
                    <td className="px-3 py-2 text-on-surface select-text break-all">{val}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {activeTab === 'cookies' && (
          <div className="border border-outline-variant/60 rounded-xl overflow-hidden bg-surface-container-low">
            {cookieEntries.length === 0 ? (
              <div className="p-6 text-center text-xs text-on-surface-variant">
                {t('request.noCookies', 'No cookies returned in this response')}
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-outline-variant bg-surface-container-high/40 text-[11px] font-semibold text-on-surface-variant uppercase tracking-wider">
                    <th className="px-3 py-2">{t('request.cookieName', 'Name')}</th>
                    <th className="px-3 py-2">{t('request.cookieValue', 'Value')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant/40 font-mono">
                  {cookieEntries.map(([key, val]) => (
                    <tr key={key} className="hover:bg-surface-container-high/30">
                      <td className="px-3 py-2 font-semibold text-primary">{key}</td>
                      <td className="px-3 py-2 text-on-surface select-text break-all">{val}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {activeTab === 'tests' && testExecution && (
          <div className="space-y-3">
            {/* Header Summary */}
            <div className="p-3 bg-surface-container-low border border-outline-variant/60 rounded-xl flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span
                  className={`material-symbols-outlined text-[20px] ${
                    testExecution.passedCount === testExecution.totalCount ? 'text-emerald-400' : 'text-error'
                  }`}
                >
                  {testExecution.passedCount === testExecution.totalCount ? 'check_circle' : 'cancel'}
                </span>
                <span className="font-semibold text-xs text-on-surface">
                  {testExecution.passedCount} of {testExecution.totalCount} tests passed
                </span>
              </div>
            </div>

            {/* List of Test Results */}
            <div className="space-y-1.5">
              {testExecution.results.map((res, idx) => (
                <div
                  key={idx}
                  className={`p-2.5 rounded-lg border text-xs flex flex-col gap-1 transition-colors ${
                    res.passed
                      ? 'bg-emerald-500/5 border-emerald-500/20'
                      : 'bg-error/5 border-error/20'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                          res.passed ? 'bg-emerald-500/20 text-emerald-400' : 'bg-error/20 text-error'
                        }`}
                      >
                        {res.passed ? 'PASS' : 'FAIL'}
                      </span>
                      <span className="font-medium text-on-surface">{res.name}</span>
                    </div>
                  </div>
                  {res.error && (
                    <div className="mt-1 p-2 rounded bg-surface-container-lowest border border-error/30 font-mono text-[11px] text-error">
                      {res.error}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Environment Variables modified */}
            {testExecution.logs.length > 0 && (
              <div className="mt-3 p-3 bg-surface-container-low border border-outline-variant/60 rounded-xl space-y-1.5">
                <span className="text-[10px] font-semibold text-on-surface-variant uppercase tracking-wider block">
                  Environment & Logs
                </span>
                <div className="space-y-1 font-mono text-[11px] text-on-surface-variant">
                  {testExecution.logs.map((log, idx) => (
                    <div key={idx} className="p-1 rounded bg-surface-container-lowest border border-outline-variant/40">
                      {log}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'diff' && (
          <div className="h-full overflow-y-auto p-3 space-y-2">
            {!pinnedBaseline ? (
              <div className="h-full flex flex-col items-center justify-center text-center text-xs text-on-surface-variant/70 p-6">
                <span className="material-symbols-outlined text-[28px] mb-1">compare</span>
                <p>Click "Pin Baseline" above to save a response snapshot, then send another request to compare diffs.</p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between text-[11px] text-on-surface-variant pb-1 border-b border-outline-variant/40">
                  <span>
                    Baseline: <strong className="text-on-surface">{pinnedBaseline.label}</strong> vs Current: <strong className="text-on-surface">HTTP {response.status}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setPinnedBaseline(null)}
                    className="text-red-400 hover:underline cursor-pointer"
                  >
                    Clear Baseline
                  </button>
                </div>
                <div className="rounded-xl border border-outline-variant/50 bg-surface-container-lowest overflow-hidden font-mono text-[11px]">
                  {computeLineDiff(pinnedBaseline.body, response.body || '').map((line, idx) => (
                    <div
                      key={idx}
                      className={`px-3 py-0.5 whitespace-pre-wrap break-all ${
                        line.type === 'added'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : line.type === 'removed'
                            ? 'bg-red-500/15 text-red-300'
                            : 'text-on-surface-variant'
                      }`}
                    >
                      <span className="inline-block w-4 select-none opacity-60">
                        {line.type === 'added' ? '+' : line.type === 'removed' ? '-' : ' '}
                      </span>
                      {line.text}
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
