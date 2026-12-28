import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ApiRequestItem } from '../../types/request';
import {
  FindMatch,
  findMatchesInRequest,
  isMacPlatform,
  RequestSubtab,
} from '../../utils/findReplace';

export interface FindReplaceBarProps {
  isOpen: boolean;
  showReplace: boolean;
  onToggleReplace: (show: boolean) => void;
  onClose: () => void;
  currentRequest: ApiRequestItem | null;
  openTabIds?: string[];
  allRequests: ApiRequestItem[];
  onSelectMatch: (match: FindMatch) => void;
  onReplaceSelected: (selectedMatches: FindMatch[], replacement: string) => void;
  onSwitchSubtab?: (tab: RequestSubtab) => void;
}

export type FieldFilter = 'all' | 'url' | 'body' | 'headers' | 'params' | 'scripts';

const FIELD_FILTERS: { id: FieldFilter; label: string }[] = [
  { id: 'all', label: 'All Fields' },
  { id: 'url', label: 'URL' },
  { id: 'body', label: 'Body' },
  { id: 'headers', label: 'Headers' },
  { id: 'params', label: 'Params' },
  { id: 'scripts', label: 'Scripts' },
];

const METHOD_BADGE_COLORS: Record<string, string> = {
  GET: 'text-emerald-400 bg-emerald-500/15 border-emerald-500/30',
  POST: 'text-[var(--koda-accent)] bg-[var(--koda-accent-hover)]/15 border-[var(--koda-accent)]/30',
  PUT: 'text-amber-400 bg-amber-500/15 border-amber-500/30',
  PATCH: 'text-violet-400 bg-violet-500/15 border-violet-500/30',
  DELETE: 'text-red-400 bg-red-500/15 border-red-500/30',
};

function matchesFieldFilter(match: FindMatch, filter: FieldFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'url') return match.field === 'url';
  if (filter === 'body') return match.subTab === 'body';
  if (filter === 'headers') return match.subTab === 'headers';
  if (filter === 'params') return match.subTab === 'params';
  if (filter === 'scripts') return match.subTab === 'prerequest' || match.subTab === 'tests';
  return true;
}

const EMPTY_TAB_IDS: string[] = [];

export const FindReplaceBar: React.FC<FindReplaceBarProps> = ({
  isOpen,
  showReplace,
  onToggleReplace,
  onClose,
  currentRequest,
  openTabIds = EMPTY_TAB_IDS,
  allRequests,
  onSelectMatch,
  onReplaceSelected,
  onSwitchSubtab,
}) => {
  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [useRegex, setUseRegex] = useState(false);
  const [scope, setScope] = useState<'current' | 'open_tabs' | 'all'>(
    currentRequest ? 'current' : 'all'
  );
  const [fieldFilter, setFieldFilter] = useState<FieldFilter>('all');
  const [activeIndex, setActiveIndex] = useState(0);
  const [selectedMatchIds, setSelectedMatchIds] = useState<Set<string>>(new Set());

  const findInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const isMac = useMemo(() => isMacPlatform(), []);

  useEffect(() => {
    if (!isOpen) return;
    if (!currentRequest && scope === 'current') {
      setScope('all');
    }
    const timer = setTimeout(() => {
      if (showReplace && query && replaceInputRef.current) {
        replaceInputRef.current.focus();
        replaceInputRef.current.select();
      } else if (findInputRef.current) {
        findInputRef.current.focus();
        findInputRef.current.select();
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [isOpen, showReplace, currentRequest]);

  const requestMap = useMemo(() => {
    const map = new Map<string, ApiRequestItem>();
    for (const r of allRequests) map.set(r.id, r);
    return map;
  }, [allRequests]);

  const openTabRequests = useMemo(() => {
    if (openTabIds.length === 0) return currentRequest ? [currentRequest] : [];
    const set = new Set(openTabIds);
    return allRequests.filter((r) => set.has(r.id));
  }, [openTabIds, allRequests, currentRequest]);

  const matches = useMemo<FindMatch[]>(() => {
    if (!query) return [];
    const opts = { caseSensitive, useRegex };
    let targetReqs: ApiRequestItem[] = [];
    if (scope === 'current') {
      targetReqs = currentRequest ? [currentRequest] : [];
    } else if (scope === 'open_tabs') {
      targetReqs = openTabRequests;
    } else {
      targetReqs = allRequests;
    }
    return targetReqs
      .flatMap((req) => findMatchesInRequest(req, query, opts))
      .filter((m) => matchesFieldFilter(m, fieldFilter));
  }, [query, caseSensitive, useRegex, scope, fieldFilter, currentRequest, openTabRequests, allRequests]);

  // Select all matches whenever the match list actually changes
  const matchIdsKey = useMemo(() => matches.map((m) => m.id).join('\0'), [matches]);
  useEffect(() => {
    setSelectedMatchIds(new Set(matches.map((m) => m.id)));
  }, [matchIdsKey]);

  const groupedMatches = useMemo(() => {
    const groups: {
      requestId: string;
      requestName: string;
      method: string;
      items: { match: FindMatch; globalIdx: number }[];
    }[] = [];
    const byReq = new Map<string, number>();
    matches.forEach((m, globalIdx) => {
      let gIdx = byReq.get(m.requestId);
      if (gIdx === undefined) {
        const req = requestMap.get(m.requestId);
        gIdx = groups.length;
        byReq.set(m.requestId, gIdx);
        groups.push({
          requestId: m.requestId,
          requestName: m.requestName,
          method: req?.method || 'GET',
          items: [],
        });
      }
      groups[gIdx].items.push({ match: m, globalIdx });
    });
    return groups;
  }, [matches, requestMap]);

  useEffect(() => {
    if (matches.length === 0) {
      setActiveIndex(0);
    } else if (activeIndex >= matches.length) {
      setActiveIndex(0);
    }
  }, [matches.length, activeIndex]);

  if (!isOpen) return null;

  const selectedMatches = matches.filter((m) => selectedMatchIds.has(m.id));
  const allSelected = matches.length > 0 && selectedMatches.length === matches.length;

  const toggleAllMatches = (checked: boolean) => {
    setSelectedMatchIds(checked ? new Set(matches.map((m) => m.id)) : new Set());
  };

  const toggleGroupMatches = (groupItems: { match: FindMatch }[], checked: boolean) => {
    setSelectedMatchIds((prev) => {
      const next = new Set(prev);
      for (const { match } of groupItems) {
        if (checked) next.add(match.id);
        else next.delete(match.id);
      }
      return next;
    });
  };

  const toggleSingleMatch = (matchId: string) => {
    setSelectedMatchIds((prev) => {
      const next = new Set(prev);
      if (next.has(matchId)) next.delete(matchId);
      else next.add(matchId);
      return next;
    });
  };

  const jumpToMatch = (idx: number) => {
    if (matches.length === 0) return;
    const normalized = ((idx % matches.length) + matches.length) % matches.length;
    setActiveIndex(normalized);
    const target = matches[normalized];
    onSelectMatch(target);
    if (target.subTab && onSwitchSubtab) {
      onSwitchSubtab(target.subTab);
    }
  };

  const handleFindKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      jumpToMatch(e.shiftKey ? activeIndex - 1 : activeIndex + 1);
    }
  };

  const handleReplaceKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'Enter' && selectedMatches.length > 0) {
      e.preventDefault();
      onReplaceSelected(selectedMatches, replacement);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[1px] p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Find and Replace"
        data-testid="find-replace-modal"
        className="w-full max-w-4xl h-[540px] max-h-[85vh] bg-surface-container border border-outline-variant rounded-xl shadow-2xl flex flex-col overflow-hidden text-on-surface"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-outline-variant/60 bg-surface-container-high/30 shrink-0">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px] text-primary">find_replace</span>
            <h2 className="text-xs font-bold uppercase tracking-wider text-on-surface">
              Find and Replace
            </h2>
            <span className="text-[10px] font-mono text-on-surface-variant px-1.5 py-0.5 rounded bg-surface-container-lowest border border-outline-variant/50">
              {isMac ? '⌘F / ⌘R' : 'Ctrl+F / Ctrl+R'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface cursor-pointer transition-colors"
            title="Close (Esc)"
            aria-label="Close Find and Replace"
          >
            <span className="material-symbols-outlined text-[16px] block">close</span>
          </button>
        </div>

        {/* Two-Pane Body */}
        <div className="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden">
          {/* Left Panel: Controls */}
          <div className="w-full md:w-[320px] shrink-0 border-b md:border-b-0 md:border-r border-outline-variant/60 p-3.5 space-y-4 overflow-y-auto bg-surface-container-low/40">
            {/* FIND */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[10px] font-bold uppercase tracking-wider text-on-surface-variant">
                  Find
                </label>
                <button
                  type="button"
                  onClick={() => onToggleReplace(!showReplace)}
                  className="text-[10px] font-medium text-primary hover:underline cursor-pointer"
                >
                  {showReplace ? 'Hide Replace' : 'Show Replace'}
                </button>
              </div>
              <input
                ref={findInputRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActiveIndex(0);
                }}
                onKeyDown={handleFindKeyDown}
                placeholder="Search URL, JSON body, headers..."
                data-testid="find-input"
                className="w-full bg-surface-container-lowest border border-outline-variant focus:border-primary rounded-lg px-2.5 py-1.5 text-xs text-on-surface placeholder:text-on-surface-variant/50 focus:outline-none"
              />
              <div className="flex items-center gap-3 pt-0.5 text-[11px] text-on-surface-variant">
                <label className="flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={useRegex}
                    onChange={(e) => setUseRegex(e.target.checked)}
                    className="w-3.5 h-3.5 rounded accent-primary cursor-pointer"
                  />
                  <span>Regex</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={caseSensitive}
                    onChange={(e) => setCaseSensitive(e.target.checked)}
                    className="w-3.5 h-3.5 rounded accent-primary cursor-pointer"
                  />
                  <span>Match Case</span>
                </label>
              </div>
            </div>

            {/* REPLACE */}
            {showReplace && (
              <div className="space-y-1.5 pt-2 border-t border-outline-variant/40">
                <label className="text-[10px] font-bold uppercase tracking-wider text-on-surface-variant block">
                  Replace With
                </label>
                <input
                  ref={replaceInputRef}
                  type="text"
                  value={replacement}
                  onChange={(e) => setReplacement(e.target.value)}
                  onKeyDown={handleReplaceKeyDown}
                  placeholder="Replacement text..."
                  data-testid="replace-input"
                  className="w-full bg-surface-container-lowest border border-outline-variant focus:border-primary rounded-lg px-2.5 py-1.5 text-xs text-on-surface placeholder:text-on-surface-variant/50 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => onReplaceSelected(selectedMatches, replacement)}
                  disabled={selectedMatches.length === 0}
                  data-testid="replace-selected-btn"
                  className="w-full mt-1 px-3 py-1.5 rounded-lg bg-primary hover:bg-primary/90 disabled:opacity-40 text-[11px] font-semibold text-on-primary cursor-pointer disabled:cursor-default transition-colors"
                >
                  {selectedMatches.length > 0
                    ? `Replace (${selectedMatches.length})`
                    : 'Replace'}
                </button>
              </div>
            )}

            {/* WHERE (Scope) */}
            <div className="space-y-1.5 pt-2 border-t border-outline-variant/40">
              <span className="text-[10px] font-bold uppercase tracking-wider text-on-surface-variant block">
                Where
              </span>
              <div className="space-y-1 text-[11px]">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="radio"
                    name="find-scope"
                    checked={scope === 'current'}
                    disabled={!currentRequest}
                    onChange={() => setScope('current')}
                    className="w-3.5 h-3.5 accent-primary cursor-pointer"
                  />
                  <span className={!currentRequest ? 'opacity-40' : ''}>Current Request</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="radio"
                    name="find-scope"
                    checked={scope === 'open_tabs'}
                    onChange={() => setScope('open_tabs')}
                    className="w-3.5 h-3.5 accent-primary cursor-pointer"
                  />
                  <span>Open Tabs ({openTabRequests.length})</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="radio"
                    name="find-scope"
                    checked={scope === 'all'}
                    onChange={() => setScope('all')}
                    className="w-3.5 h-3.5 accent-primary cursor-pointer"
                  />
                  <span>All Requests ({allRequests.length})</span>
                </label>
              </div>
            </div>

            {/* FILTER BY FIELD */}
            <div className="space-y-1.5 pt-2 border-t border-outline-variant/40">
              <span className="text-[10px] font-bold uppercase tracking-wider text-on-surface-variant block">
                Filter Fields
              </span>
              <div className="flex flex-wrap gap-1">
                {FIELD_FILTERS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFieldFilter(f.id)}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-medium cursor-pointer transition-colors border ${
                      fieldFilter === f.id
                        ? 'bg-primary/15 text-primary border-primary/40'
                        : 'bg-surface-container-lowest text-on-surface-variant border-outline-variant/50 hover:text-on-surface'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Right Panel: Results */}
          <div className="flex-1 flex flex-col min-h-0 bg-surface-container-lowest/50">
            {/* Results Header */}
            <div className="flex items-center justify-between px-3.5 py-2 border-b border-outline-variant/60 shrink-0 text-[11px]">
              <div className="flex items-center gap-2">
                {matches.length > 0 && (
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={(e) => toggleAllMatches(e.target.checked)}
                    aria-label="Select all matches"
                    className="w-3.5 h-3.5 rounded accent-primary cursor-pointer"
                  />
                )}
                <span className="font-semibold text-on-surface-variant">
                  {query
                    ? matches.length > 0
                      ? `${matches.length} match${matches.length > 1 ? 'es' : ''} found (${selectedMatches.length} selected)`
                      : 'No matches found'
                    : 'Type to search across URL, JSON body, headers, params & scripts'}
                </span>
              </div>
              {matches.length > 0 && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => jumpToMatch(activeIndex - 1)}
                    className="p-1 rounded hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface cursor-pointer"
                    title="Previous Match (Shift+Enter)"
                    aria-label="Previous Match"
                  >
                    <span className="material-symbols-outlined text-[15px] block">arrow_upward</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => jumpToMatch(activeIndex + 1)}
                    className="p-1 rounded hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface cursor-pointer"
                    title="Next Match (Enter)"
                    aria-label="Next Match"
                  >
                    <span className="material-symbols-outlined text-[15px] block">arrow_downward</span>
                  </button>
                </div>
              )}
            </div>

            {/* Results List */}
            <div className="flex-1 overflow-y-auto p-2 space-y-2">
              {!query ? (
                <div className="h-full flex flex-col items-center justify-center text-on-surface-variant/50 text-xs gap-1.5">
                  <span className="material-symbols-outlined text-[28px]">search</span>
                  <span>Enter a keyword or pattern to search</span>
                </div>
              ) : groupedMatches.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-on-surface-variant/60 text-xs gap-1.5">
                  <span className="material-symbols-outlined text-[28px]">search_off</span>
                  <span>No matches for &ldquo;{query}&rdquo;</span>
                </div>
              ) : (
                groupedMatches.map((group) => {
                  const groupSelectedCount = group.items.filter(({ match }) =>
                    selectedMatchIds.has(match.id)
                  ).length;
                  const groupAllSelected = groupSelectedCount === group.items.length;

                  return (
                    <div
                      key={group.requestId}
                      className="border border-outline-variant/50 rounded-lg overflow-hidden bg-surface-container/60"
                    >
                      <div className="flex items-center gap-2 px-3 py-1.5 bg-surface-container-high/35 border-b border-outline-variant/40 text-xs">
                        <input
                          type="checkbox"
                          checked={groupAllSelected}
                          onChange={(e) => toggleGroupMatches(group.items, e.target.checked)}
                          aria-label={`Select all matches in ${group.requestName}`}
                          className="w-3.5 h-3.5 rounded accent-primary cursor-pointer shrink-0"
                        />
                        <span
                          className={`px-1.5 py-0.2 rounded text-[9px] font-bold border ${
                            METHOD_BADGE_COLORS[group.method] ||
                            'text-on-surface-variant bg-surface-container border-outline-variant'
                          }`}
                        >
                          {group.method}
                        </span>
                        <span className="font-semibold text-on-surface truncate">
                          {group.requestName}
                        </span>
                        <span className="ml-auto text-[10px] font-mono text-on-surface-variant">
                          {groupSelectedCount}/{group.items.length}
                        </span>
                      </div>

                      <div className="divide-y divide-outline-variant/30">
                        {group.items.map(({ match: m, globalIdx }) => {
                          const isActive = globalIdx === activeIndex;
                          const isChecked = selectedMatchIds.has(m.id);
                          return (
                            <div
                              key={m.id}
                              className={`flex items-center gap-2 px-3 py-1.5 text-[11px] transition-colors ${
                                isActive
                                  ? 'bg-primary/15 text-on-surface'
                                  : 'hover:bg-surface-container-high/40 text-on-surface-variant'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => toggleSingleMatch(m.id)}
                                aria-label={`Select match in ${m.fieldLabel}`}
                                className="w-3.5 h-3.5 rounded accent-primary cursor-pointer shrink-0"
                              />
                              <button
                                type="button"
                                onClick={() => jumpToMatch(globalIdx)}
                                className="flex-1 min-w-0 text-left flex items-center gap-2 cursor-pointer"
                              >
                                <span className="px-1.5 py-0.2 rounded bg-surface-container-high border border-outline-variant/50 text-[9px] font-semibold text-primary shrink-0">
                                  {m.fieldLabel}
                                </span>
                                <span className="font-mono text-[11px] truncate flex-1">
                                  <span>{m.previewBefore}</span>
                                  <mark
                                    data-testid="find-match-highlight"
                                    className="bg-amber-400/35 text-amber-200 dark:text-amber-200 font-bold rounded px-0.5"
                                  >
                                    {m.previewMatch}
                                  </mark>
                                  <span>{m.previewAfter}</span>
                                </span>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
