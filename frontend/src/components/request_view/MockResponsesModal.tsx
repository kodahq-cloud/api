import React, { useEffect, useMemo, useState } from 'react';
import {
  ApiRequestItem,
  MockMatchMode,
  MockMatchOperator,
  MockMatchRule,
  MockMatchTarget,
  MockResponse,
} from '../../types/request';
import { CodeEditor } from '../CodeEditor';
import { useI18n } from '../../utils/i18n';
import { generateUUID } from '../../utils/uuid';
import {
  MOCK_STATUS_PRESETS,
  createMatchRule,
  createMockResponse,
  mockPathFromUrl,
  normalizeMockResponses,
  statusColorClass,
} from '../../utils/mockResponses';

interface MockResponsesModalProps {
  isOpen: boolean;
  request: ApiRequestItem | null;
  readOnly?: boolean;
  onClose: () => void;
  onSave: (requestId: string, mocks: MockResponse[]) => Promise<void>;
}

const iconBtn =
  'w-6 h-6 rounded-md flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed';

export const MockResponsesModal: React.FC<MockResponsesModalProps> = ({
  isOpen,
  request,
  readOnly = false,
  onClose,
  onSave,
}) => {
  const { t } = useI18n();
  const [mocks, setMocks] = useState<MockResponse[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAddMenu, setShowAddMenu] = useState(false);

  useEffect(() => {
    if (!isOpen || !request) return;
    const initial = normalizeMockResponses(request.mockResponses);
    setMocks(initial);
    setSelectedId(initial[0]?.id ?? null);
    setError(null);
    setShowAddMenu(false);
  }, [isOpen, request]);

  const initialJson = useMemo(
    () => JSON.stringify(normalizeMockResponses(request?.mockResponses)),
    [request]
  );
  const isDirty = JSON.stringify(mocks) !== initialJson;

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !showAddMenu) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose, showAddMenu]);

  if (!isOpen || !request) return null;

  const selected = mocks.find((m) => m.id === selectedId) || null;
  const selectedIndex = selected ? mocks.indexOf(selected) : -1;

  const update = (id: string, patch: Partial<MockResponse>) =>
    setMocks((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)));

  const addMock = (status: number) => {
    const created = createMockResponse(status);
    setMocks((prev) => [...prev, created]);
    setSelectedId(created.id);
    setShowAddMenu(false);
  };

  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= mocks.length) return;
    setMocks((prev) => {
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const duplicate = (m: MockResponse) => {
    const copy: MockResponse = {
      ...m,
      id: generateUUID(),
      name: `${m.name || `Status ${m.status}`} (copy)`,
      headers: m.headers.map((h) => ({ ...h })),
      matchRules: (m.matchRules || []).map((r) => ({ ...r, id: generateUUID() })),
    };
    setMocks((prev) => {
      const idx = prev.findIndex((x) => x.id === m.id);
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      return next;
    });
    setSelectedId(copy.id);
  };

  const remove = (id: string) => {
    setMocks((prev) => {
      const idx = prev.findIndex((m) => m.id === id);
      const next = prev.filter((m) => m.id !== id);
      if (selectedId === id) setSelectedId(next[Math.min(idx, next.length - 1)]?.id ?? null);
      return next;
    });
  };

  const handleSave = async () => {
    setIsSaving(true);
    setError(null);
    try {
      await onSave(request.id, normalizeMockResponses(mocks));
      onClose();
    } catch (err: any) {
      setError(err?.message || t('mock.saveFailed', 'Failed to save mock responses'));
    } finally {
      setIsSaving(false);
    }
  };

  const bodyLanguage = (() => {
    const ct = selected?.headers.find((h) => h.enabled && h.key.toLowerCase() === 'content-type')?.value || '';
    if (ct.includes('xml')) return 'xml' as const;
    if (ct.includes('html')) return 'html' as const;
    if (ct && !ct.includes('json')) return 'text' as const;
    return 'json' as const;
  })();

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        data-testid="mock-responses-modal"
        className="w-full max-w-5xl h-[80vh] bg-surface border border-outline-variant rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-outline-variant/60 bg-surface-container-low shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="material-symbols-outlined text-primary text-[22px]">dns</span>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-on-surface truncate">
                {t('mock.editorTitle', 'Mock Responses')} · {request.name}
              </h2>
              <p className="text-[11px] text-on-surface-variant font-mono truncate">
                <span className="font-bold text-primary">{request.method}</span> {mockPathFromUrl(request.url)}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className={iconBtn + ' w-8 h-8'} aria-label={t('common.close', 'Close')}>
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <div className="flex-1 flex overflow-hidden">
          {/* Response list (priority order) */}
          <aside className="w-72 border-r border-outline-variant/60 bg-surface-container-lowest flex flex-col shrink-0">
            <div className="px-3 py-2 flex items-center justify-between border-b border-outline-variant/40">
              <span className="text-[10px] font-bold uppercase tracking-wider text-on-surface-variant">
                {t('mock.priorityList', 'Responses (priority order)')}
              </span>
              <div className="relative">
                <button
                  type="button"
                  data-testid="mock-add-btn"
                  disabled={readOnly}
                  onClick={() => setShowAddMenu((v) => !v)}
                  className="px-2 py-0.5 rounded-md text-[11px] font-semibold text-primary bg-primary/10 hover:bg-primary/20 border border-primary/20 flex items-center gap-1 cursor-pointer disabled:opacity-40"
                >
                  <span className="material-symbols-outlined text-[14px]">add</span>
                  {t('mock.add', 'Add')}
                </button>
                {showAddMenu && (
                  <div className="absolute right-0 top-full mt-1 w-52 bg-surface border border-outline-variant rounded-xl shadow-xl py-1 z-10">
                    {MOCK_STATUS_PRESETS.map((p) => (
                      <button
                        key={p.status}
                        type="button"
                        onClick={() => addMock(p.status)}
                        className="w-full px-3 py-1.5 text-left text-xs hover:bg-surface-container-high flex items-center gap-2 cursor-pointer"
                      >
                        <span className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-bold ${statusColorClass(p.status)}`}>
                          {p.status}
                        </span>
                        <span className="text-on-surface">{p.name}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {mocks.length === 0 ? (
                <div className="p-4 text-center text-[11px] text-on-surface-variant space-y-2">
                  <span className="material-symbols-outlined text-[28px] text-on-surface-variant/50">dns</span>
                  <p>{t('mock.empty', 'No mock responses yet. Add one to serve this endpoint from the mock server.')}</p>
                </div>
              ) : (
                mocks.map((m, idx) => (
                  <div
                    key={m.id}
                    data-testid="mock-list-item"
                    onClick={() => setSelectedId(m.id)}
                    className={`group px-2 py-1.5 rounded-lg border flex items-center gap-1.5 cursor-pointer transition-colors ${
                      m.id === selectedId
                        ? 'border-primary/40 bg-primary/10'
                        : 'border-transparent hover:bg-surface-container'
                    } ${m.enabled ? '' : 'opacity-50'}`}
                  >
                    <span className="w-4 text-[10px] font-mono text-on-surface-variant text-right shrink-0">{idx + 1}</span>
                    <span className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-bold shrink-0 ${statusColorClass(m.status)}`}>
                      {m.status}
                    </span>
                    <span className="flex-1 min-w-0 text-xs text-on-surface truncate">{m.name || `Status ${m.status}`}</span>
                    {(m.matchRules?.filter((r) => r.enabled).length ?? 0) > 0 && (
                      <span
                        title={t('mock.hasConditions', 'Has request match conditions')}
                        className="px-1.5 py-0.5 rounded bg-primary/15 text-primary font-mono text-[9px] font-bold shrink-0"
                      >
                        {m.matchRules!.filter((r) => r.enabled).length}
                      </span>
                    )}
                    <div className="flex items-center opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        type="button"
                        className={iconBtn}
                        disabled={readOnly || idx === 0}
                        title={t('mock.moveUp', 'Higher priority')}
                        aria-label={t('mock.moveUp', 'Higher priority')}
                        onClick={(e) => { e.stopPropagation(); move(idx, -1); }}
                      >
                        <span className="material-symbols-outlined text-[15px]">arrow_upward</span>
                      </button>
                      <button
                        type="button"
                        className={iconBtn}
                        disabled={readOnly || idx === mocks.length - 1}
                        title={t('mock.moveDown', 'Lower priority')}
                        aria-label={t('mock.moveDown', 'Lower priority')}
                        onClick={(e) => { e.stopPropagation(); move(idx, 1); }}
                      >
                        <span className="material-symbols-outlined text-[15px]">arrow_downward</span>
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
            <p className="px-3 py-2 text-[10px] text-on-surface-variant border-t border-outline-variant/40 leading-relaxed">
              {t('mock.priorityHint', 'The first enabled response matching the request is served (no conditions = fallback). Override with X-Koda-Mock-Status or X-Koda-Mock-Name.')}
            </p>
          </aside>

          {/* Editor */}
          <main className="flex-1 flex flex-col overflow-hidden">
            {!selected ? (
              <div className="flex-1 flex items-center justify-center text-xs text-on-surface-variant">
                {t('mock.selectHint', 'Select or add a response to edit it.')}
              </div>
            ) : (
              <fieldset disabled={readOnly} className="flex-1 flex flex-col overflow-y-auto p-4 gap-3 min-w-0">
                <div className="flex items-end gap-3 flex-wrap">
                  <label className="flex-1 min-w-[180px]">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-on-surface-variant block mb-1">
                      {t('mock.name', 'Name')}
                    </span>
                    <input
                      data-testid="mock-name-input"
                      type="text"
                      value={selected.name}
                      onChange={(e) => update(selected.id, { name: e.target.value })}
                      className="w-full px-3 py-1.5 bg-surface-container-lowest border border-outline-variant rounded-lg text-xs text-on-surface outline-none focus:border-primary"
                    />
                  </label>
                  <label className="w-32">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-on-surface-variant block mb-1">
                      {t('mock.status', 'Status code')}
                    </span>
                    <input
                      data-testid="mock-status-input"
                      type="number"
                      min={100}
                      max={599}
                      list="mock-status-codes"
                      value={selected.status}
                      onChange={(e) => update(selected.id, { status: Number(e.target.value) || 0 })}
                      className="w-full px-3 py-1.5 bg-surface-container-lowest border border-outline-variant rounded-lg text-xs font-mono text-on-surface outline-none focus:border-primary"
                    />
                    <datalist id="mock-status-codes">
                      {MOCK_STATUS_PRESETS.map((p) => (
                        <option key={p.status} value={p.status}>{p.name}</option>
                      ))}
                    </datalist>
                  </label>
                  <label className="w-32">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-on-surface-variant block mb-1">
                      {t('mock.delay', 'Delay (ms)')}
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={60000}
                      value={selected.delayMs}
                      onChange={(e) => update(selected.id, { delayMs: Math.max(0, Number(e.target.value) || 0) })}
                      className="w-full px-3 py-1.5 bg-surface-container-lowest border border-outline-variant rounded-lg text-xs font-mono text-on-surface outline-none focus:border-primary"
                    />
                  </label>
                  <label className="flex items-center gap-2 pb-1.5 text-xs text-on-surface cursor-pointer select-none">
                    <input
                      type="checkbox"
                      data-testid="mock-enabled-toggle"
                      checked={selected.enabled}
                      onChange={(e) => update(selected.id, { enabled: e.target.checked })}
                      className="accent-primary"
                    />
                    {t('mock.enabled', 'Enabled')}
                  </label>
                </div>

                {/* Request Match Conditions */}
                <div className="rounded-xl border border-outline-variant/60 bg-surface-container-lowest/60 p-3">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-on-surface-variant">
                        {t('mock.conditions', 'Request match conditions')}
                      </span>
                      {(selected.matchRules?.length ?? 0) > 1 && (
                        <select
                          data-testid="mock-match-mode"
                          value={selected.matchMode || 'all'}
                          onChange={(e) => update(selected.id, { matchMode: e.target.value as MockMatchMode })}
                          className="px-2 py-0.5 bg-surface border border-outline-variant rounded-md text-[10px] font-semibold text-on-surface outline-none focus:border-primary"
                        >
                          <option value="all">{t('mock.matchAll', 'Match ALL (AND)')}</option>
                          <option value="any">{t('mock.matchAny', 'Match ANY (OR)')}</option>
                        </select>
                      )}
                    </div>
                    <button
                      type="button"
                      data-testid="mock-add-rule-btn"
                      onClick={() =>
                        update(selected.id, {
                          matchRules: [...(selected.matchRules || []), createMatchRule()],
                        })
                      }
                      className="text-[11px] font-semibold text-primary hover:underline cursor-pointer flex items-center gap-0.5"
                    >
                      <span className="material-symbols-outlined text-[14px]">add</span>
                      {t('mock.addCondition', 'Add condition')}
                    </button>
                  </div>
                  {!selected.matchRules || selected.matchRules.length === 0 ? (
                    <p className="text-[11px] text-on-surface-variant/80">
                      {t('mock.noConditions', 'No conditions — matches any request (acts as fallback if placed below conditional responses).')}
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {selected.matchRules.map((rule, i) => {
                        const setRule = (patch: Partial<MockMatchRule>) =>
                          update(selected.id, {
                            matchRules: (selected.matchRules || []).map((x, j) => (j === i ? { ...x, ...patch } : x)),
                          });
                        const needsKey = rule.target !== 'body_text';
                        const needsValue = rule.operator !== 'exists' && rule.operator !== 'not_exists';
                        const keyPlaceholder =
                          rule.target === 'query'
                            ? 'param'
                            : rule.target === 'header'
                              ? 'X-Header'
                              : rule.target === 'path'
                                ? 'id'
                                : 'user.role';
                        return (
                          <div key={rule.id} data-testid="mock-rule-row" className="flex items-center gap-1.5 flex-wrap">
                            <input
                              type="checkbox"
                              checked={rule.enabled}
                              onChange={(e) => setRule({ enabled: e.target.checked })}
                              className="accent-primary shrink-0"
                            />
                            <select
                              aria-label={t('mock.ruleTarget', 'Target')}
                              value={rule.target}
                              onChange={(e) => setRule({ target: e.target.value as MockMatchTarget })}
                              className="px-2 py-1 bg-surface border border-outline-variant rounded-md text-xs text-on-surface outline-none focus:border-primary"
                            >
                              <option value="query">{t('mock.targetQuery', 'Query param')}</option>
                              <option value="header">{t('mock.targetHeader', 'Header')}</option>
                              <option value="path">{t('mock.targetPath', 'Path param')}</option>
                              <option value="body_json">{t('mock.targetBodyJson', 'Body (JSON)')}</option>
                              <option value="body_text">{t('mock.targetBodyText', 'Body (Text)')}</option>
                            </select>
                            {needsKey && (
                              <input
                                type="text"
                                aria-label={t('mock.ruleKey', 'Key')}
                                placeholder={keyPlaceholder}
                                value={rule.key}
                                onChange={(e) => setRule({ key: e.target.value })}
                                className="w-28 sm:w-36 px-2 py-1 bg-surface border border-outline-variant rounded-md text-xs font-mono text-on-surface outline-none focus:border-primary"
                              />
                            )}
                            <select
                              aria-label={t('mock.ruleOperator', 'Operator')}
                              value={rule.operator}
                              onChange={(e) => setRule({ operator: e.target.value as MockMatchOperator })}
                              className="px-2 py-1 bg-surface border border-outline-variant rounded-md text-xs text-on-surface outline-none focus:border-primary"
                            >
                              <option value="equals">{t('mock.opEquals', 'equals')}</option>
                              <option value="not_equals">{t('mock.opNotEquals', 'not equals')}</option>
                              <option value="contains">{t('mock.opContains', 'contains')}</option>
                              <option value="not_contains">{t('mock.opNotContains', 'not contains')}</option>
                              <option value="regex">{t('mock.opRegex', 'regex')}</option>
                              <option value="exists">{t('mock.opExists', 'exists')}</option>
                              <option value="not_exists">{t('mock.opNotExists', 'not exists')}</option>
                            </select>
                            {needsValue && (
                              <input
                                type="text"
                                aria-label={t('mock.ruleValue', 'Value')}
                                placeholder={t('mock.ruleValuePlaceholder', 'value')}
                                value={rule.value}
                                onChange={(e) => setRule({ value: e.target.value })}
                                className="flex-1 min-w-[100px] px-2 py-1 bg-surface border border-outline-variant rounded-md text-xs font-mono text-on-surface outline-none focus:border-primary"
                              />
                            )}
                            <button
                              type="button"
                              className={iconBtn}
                              aria-label={t('mock.removeCondition', 'Remove condition')}
                              onClick={() =>
                                update(selected.id, {
                                  matchRules: (selected.matchRules || []).filter((_, j) => j !== i),
                                })
                              }
                            >
                              <span className="material-symbols-outlined text-[15px]">close</span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Headers */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-on-surface-variant">
                      {t('mock.headers', 'Response headers')}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        update(selected.id, { headers: [...selected.headers, { key: '', value: '', enabled: true }] })
                      }
                      className="text-[11px] font-semibold text-primary hover:underline cursor-pointer flex items-center gap-0.5"
                    >
                      <span className="material-symbols-outlined text-[14px]">add</span>
                      {t('mock.addHeader', 'Add header')}
                    </button>
                  </div>
                  {selected.headers.length === 0 ? (
                    <p className="text-[11px] text-on-surface-variant/80">
                      {t('mock.noHeaders', 'No custom headers. Content-Type is set to JSON or plain text from the body.')}
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {selected.headers.map((h, i) => {
                        const setHeader = (patch: Partial<typeof h>) =>
                          update(selected.id, {
                            headers: selected.headers.map((x, j) => (j === i ? { ...x, ...patch } : x)),
                          });
                        return (
                          <div key={i} className="flex items-center gap-1.5">
                            <input
                              type="checkbox"
                              checked={h.enabled}
                              onChange={(e) => setHeader({ enabled: e.target.checked })}
                              className="accent-primary shrink-0"
                            />
                            <input
                              type="text"
                              placeholder="Header"
                              value={h.key}
                              onChange={(e) => setHeader({ key: e.target.value })}
                              className="w-1/3 px-2 py-1 bg-surface-container-lowest border border-outline-variant rounded-md text-xs font-mono text-on-surface outline-none focus:border-primary"
                            />
                            <input
                              type="text"
                              placeholder="Value"
                              value={h.value}
                              onChange={(e) => setHeader({ value: e.target.value })}
                              className="flex-1 px-2 py-1 bg-surface-container-lowest border border-outline-variant rounded-md text-xs font-mono text-on-surface outline-none focus:border-primary"
                            />
                            <button
                              type="button"
                              className={iconBtn}
                              aria-label={t('mock.removeHeader', 'Remove header')}
                              onClick={() =>
                                update(selected.id, { headers: selected.headers.filter((_, j) => j !== i) })
                              }
                            >
                              <span className="material-symbols-outlined text-[15px]">close</span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Body */}
                <div className="flex-1 flex flex-col min-h-[200px]">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-on-surface-variant mb-1">
                    {t('mock.body', 'Response body')}
                  </span>
                  <div className="flex-1 border border-outline-variant rounded-lg overflow-hidden">
                    <CodeEditor
                      value={selected.body}
                      onChange={(body) => update(selected.id, { body })}
                      language={bodyLanguage}
                      readOnly={readOnly}
                      height="100%"
                      minHeight="200px"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => duplicate(selected)}
                    className="px-3 py-1.5 rounded-lg text-xs text-on-surface border border-outline-variant hover:bg-surface-container-high flex items-center gap-1 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[15px]">content_copy</span>
                    {t('mock.duplicate', 'Duplicate')}
                  </button>
                  <button
                    type="button"
                    data-testid="mock-delete-btn"
                    onClick={() => remove(selected.id)}
                    className="px-3 py-1.5 rounded-lg text-xs text-error border border-error/30 hover:bg-error/10 flex items-center gap-1 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[15px]">delete</span>
                    {t('mock.delete', 'Delete response')}
                  </button>
                  <span className="ml-auto text-[10px] text-on-surface-variant">
                    {t('mock.priorityLabel', 'Priority')} {selectedIndex + 1} / {mocks.length}
                  </span>
                </div>
              </fieldset>
            )}
          </main>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 px-5 py-3 border-t border-outline-variant/60 bg-surface-container-low shrink-0">
          <span className="text-[11px] text-error truncate">{error}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 bg-surface-container-high hover:bg-surface-container-highest border border-outline-variant rounded-xl text-xs text-on-surface font-semibold cursor-pointer"
            >
              {t('common.cancel', 'Cancel')}
            </button>
            <button
              type="button"
              data-testid="mock-save-btn"
              onClick={handleSave}
              disabled={readOnly || isSaving || !isDirty}
              className="px-4 py-1.5 bg-primary hover:bg-primary/90 text-on-primary rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isSaving ? t('mock.saving', 'Saving...') : t('mock.save', 'Save mocks')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
