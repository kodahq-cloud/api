import React, { useCallback, useEffect, useRef, useState } from 'react';
import { GetProjectActivities } from '../../../bindings/github.com/kodahq-cloud/api/app';
import { compact } from '../../lib/compact';
import { EventsOn } from '../../lib/wails';
import { useI18n } from '../../utils/i18n';
import {
  actorInitial,
  actorLabel,
  describeActivity,
  groupByDay,
  mergeActivityPages,
  parseActivityDetails,
  timeLabel,
} from '../../utils/activity';
import { ActivityChange, ActivityItemChange, ProjectActivityItem } from '../../types/activity';

interface ActivityRailPanelProps {
  projectId: string;
  /** How many days of history are kept for this workspace (7 for Free, 60 for Pro). */
  retentionDays: number;
  currentUserId?: string;
  /** Whether the entity of an entry still exists and can be opened. */
  canOpenEntity?: (activity: ProjectActivityItem) => boolean;
  onOpenEntity?: (activity: ProjectActivityItem) => void;
}

type EntityFilter = '' | 'request' | 'folder' | 'environment' | 'collection';

const FILTERS: Array<{ id: EntityFilter; key: string; fallback: string }> = [
  { id: '', key: 'activity.filter.all', fallback: 'All' },
  { id: 'request', key: 'activity.filter.request', fallback: 'Requests' },
  { id: 'folder', key: 'activity.filter.folder', fallback: 'Folders' },
  { id: 'environment', key: 'activity.filter.environment', fallback: 'Environments' },
  { id: 'collection', key: 'activity.filter.collection', fallback: 'Imports' },
];

const ENTITY_ICONS: Record<string, string> = {
  request: 'api',
  folder: 'folder',
  environment: 'tune',
  collection: 'download',
};

const ACTION_COLORS: Record<string, string> = {
  created: 'text-emerald-400',
  updated: 'text-sky-400',
  deleted: 'text-red-400',
  imported: 'text-violet-400',
};

const PAGE_SIZE = 50;

const EMPTY_VALUE = '∅';

const OpBadge: React.FC<{ op: ActivityItemChange['op'] }> = ({ op }) => {
  const style =
    op === 'added'
      ? 'text-emerald-400 bg-emerald-500/10'
      : op === 'removed'
        ? 'text-red-400 bg-red-500/10'
        : 'text-sky-400 bg-sky-500/10';
  const symbol = op === 'added' ? '+' : op === 'removed' ? '−' : '~';
  return <span className={`inline-flex w-4 h-4 items-center justify-center rounded font-mono font-bold text-[10px] ${style}`}>{symbol}</span>;
};

const OldNew: React.FC<{ oldValue?: string; newValue?: string }> = ({ oldValue, newValue }) => (
  <div className="space-y-0.5 font-mono text-[10px] break-all">
    {oldValue !== undefined && (
      <div className="text-red-300/90 line-through decoration-red-400/40">{oldValue === '' ? EMPTY_VALUE : oldValue}</div>
    )}
    {newValue !== undefined && <div className="text-emerald-300/90">{newValue === '' ? EMPTY_VALUE : newValue}</div>}
  </div>
);

const DiffView: React.FC<{ diff: string }> = ({ diff }) => (
  <pre className="font-mono text-[10px] leading-snug overflow-x-auto rounded-lg bg-surface-container-lowest border border-outline-variant/40 p-2 max-h-56 overflow-y-auto">
    {diff.split('\n').map((line, i) => {
      const cls = line.startsWith('+')
        ? 'text-emerald-300 bg-emerald-500/10'
        : line.startsWith('-')
          ? 'text-red-300 bg-red-500/10'
          : line.startsWith('@@')
            ? 'text-sky-300/80'
            : 'text-on-surface-variant/70';
      return (
        <div key={i} className={`whitespace-pre ${cls}`}>
          {line || ' '}
        </div>
      );
    })}
  </pre>
);

const ChangeView: React.FC<{ change: ActivityChange }> = ({ change }) => {
  const { t } = useI18n();
  const label = t(`activity.field.${change.field}`, change.field);
  const typeChanged = change.old_type !== undefined && change.new_type !== undefined && change.old_type !== change.new_type;

  return (
    <div className="rounded-lg bg-surface-container-low border border-outline-variant/40 p-2 space-y-1.5" data-testid={`activity-change-${change.field}`}>
      <div className="flex items-center gap-1.5 text-[10px] font-semibold text-on-surface-variant uppercase tracking-wide">
        <span>{label}</span>
        {typeChanged && (
          <span className="normal-case font-mono font-normal text-on-surface-variant/70">
            {change.old_type} → {change.new_type}
          </span>
        )}
      </div>

      {change.truncated && (
        <p className="text-[10px] italic text-on-surface-variant/70">
          {t('activity.detail.truncated', 'Changed, but too large to show the details')}
        </p>
      )}

      {(change.old !== undefined || change.new !== undefined) && <OldNew oldValue={change.old} newValue={change.new} />}

      {change.diff && <DiffView diff={change.diff} />}

      {change.items && change.items.length > 0 && (
        <ul className="space-y-1">
          {change.items.map((item, i) => (
            <li key={`${item.key}-${i}`} className="flex gap-1.5 items-start">
              <OpBadge op={item.op} />
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="font-mono text-[10px] font-semibold text-on-surface break-all">{item.key}</div>
                {(item.old !== undefined || item.new !== undefined) && <OldNew oldValue={item.old} newValue={item.new} />}
                {item.old_enabled !== undefined && item.new_enabled !== undefined && (
                  <div className="text-[10px] text-on-surface-variant">
                    {item.new_enabled ? t('activity.detail.enabled', 'Enabled') : t('activity.detail.disabled', 'Disabled')}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export const ActivityRailPanel: React.FC<ActivityRailPanelProps> = ({
  projectId,
  retentionDays,
  currentUserId,
  canOpenEntity,
  onOpenEntity,
}) => {
  const { t, language } = useI18n();
  const [filter, setFilter] = useState<EntityFilter>('');
  const [items, setItems] = useState<ProjectActivityItem[]>([]);
  const [nextCursor, setNextCursor] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  // Guards against responses of an older project/filter overwriting a newer one.
  const requestSeq = useRef(0);

  const fetchPage = useCallback(
    async (cursor: string) => {
      const page = await GetProjectActivities(projectId, filter, cursor, PAGE_SIZE);
      return {
        items: compact(page?.items) as unknown as ProjectActivityItem[],
        nextCursor: page?.next_cursor || '',
      };
    },
    [projectId, filter]
  );

  // First page: on open and whenever the project or the filter changes.
  useEffect(() => {
    const seq = ++requestSeq.current;
    setIsLoading(true);
    setError('');
    setItems([]);
    setNextCursor('');
    setExpandedId(null);
    fetchPage('')
      .then((page) => {
        if (seq !== requestSeq.current) return;
        setItems(page.items);
        setNextCursor(page.nextCursor);
      })
      .catch((err: any) => {
        if (seq !== requestSeq.current) return;
        setError(err?.message || t('activity.loadError', 'Failed to load activity'));
      })
      .finally(() => {
        if (seq === requestSeq.current) setIsLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchPage, reloadToken]);

  // Live updates: new entries from this device or from teammates.
  useEffect(() => {
    if (!projectId) return;
    let unsubscribe: (() => void) | undefined;
    try {
      if (typeof EventsOn === 'function') {
        unsubscribe = EventsOn(`project:activity:${projectId}`, () => {
          const seq = requestSeq.current;
          fetchPage('')
            .then((page) => {
              if (seq !== requestSeq.current) return;
              setItems((prev) => mergeActivityPages(page.items, prev));
              // Keep the cursor of the older pages when they are already loaded.
              setNextCursor((prev) => prev || page.nextCursor);
            })
            .catch(() => undefined);
        });
      }
    } catch {
      // events are not available (e.g. tests)
    }
    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, [projectId, fetchPage]);

  const handleLoadMore = async () => {
    if (!nextCursor || isLoadingMore) return;
    const seq = requestSeq.current;
    setIsLoadingMore(true);
    try {
      const page = await fetchPage(nextCursor);
      if (seq !== requestSeq.current) return;
      setItems((prev) => mergeActivityPages(page.items, prev));
      setNextCursor(page.nextCursor);
    } catch (err: any) {
      if (seq === requestSeq.current) setError(err?.message || t('activity.loadError', 'Failed to load activity'));
    } finally {
      setIsLoadingMore(false);
    }
  };

  const groups = groupByDay(items, t, new Date(), language);

  return (
    <div className="w-full h-full bg-surface-container-low border-r border-outline-variant/60 flex flex-col p-3 select-none" data-testid="activity-panel">
      <div className="pb-2 border-b border-outline-variant mb-2 space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="font-headline-sm text-xs font-bold text-on-surface">{t('activity.title', 'Activity')}</h2>
          <span className="text-[10px] text-on-surface-variant/60" title={t('activity.retentionHint', 'Older history is removed automatically')}>
            {t('activity.retention', 'Kept for {days} days').replace('{days}', String(retentionDays))}
          </span>
        </div>
        <div className="flex flex-wrap gap-1" role="tablist" aria-label={t('activity.title', 'Activity')}>
          {FILTERS.map((f) => (
            <button
              key={f.id || 'all'}
              type="button"
              role="tab"
              aria-selected={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={`px-2 py-0.5 rounded-full text-[10px] font-medium border transition-colors cursor-pointer ${
                filter === f.id
                  ? 'bg-primary/10 text-primary border-primary/30'
                  : 'text-on-surface-variant border-outline-variant/50 hover:text-on-surface hover:bg-surface-container'
              }`}
            >
              {t(f.key, f.fallback)}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto custom-scrollbar space-y-3">
        {error && (
          <div className="flex items-center justify-between gap-2 p-2 rounded-lg bg-error/10 border border-error/30 text-[11px] text-error" role="alert">
            <span>{error}</span>
            <button type="button" onClick={() => setReloadToken((n) => n + 1)} className="underline cursor-pointer">
              {t('activity.retry', 'Retry')}
            </button>
          </div>
        )}

        {!isLoading && !error && items.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12 text-center text-on-surface-variant/60" data-testid="activity-empty">
            <span className="material-symbols-outlined text-[32px] opacity-40 mb-1">manage_history</span>
            <p className="text-xs">{t('activity.empty', 'No activity yet')}</p>
            <p className="text-[10px] text-on-surface-variant/40 mt-0.5">
              {t('activity.emptyHint', 'Changes to requests, folders and environments will appear here')}
            </p>
          </div>
        )}

        {isLoading && items.length === 0 && (
          <div className="py-8 text-center text-[11px] text-on-surface-variant/60" data-testid="activity-loading">
            {t('activity.loading', 'Loading…')}
          </div>
        )}

        {groups.map((group) => (
          <section key={group.label + group.items[0].id} aria-label={group.label}>
            <h3 className="sticky top-0 z-10 bg-surface-container-low/95 py-1 text-[10px] font-semibold uppercase tracking-wider text-on-surface-variant/70">
              {group.label}
            </h3>
            <ul className="space-y-1">
              {group.items.map((a) => {
                const actor = actorLabel(a, currentUserId, t);
                const details = parseActivityDetails(a.details);
                const hasDetails = (details.changes?.length ?? 0) > 0;
                const expanded = expandedId === a.id;
                const openable = Boolean(onOpenEntity) && a.action !== 'deleted' && a.entity_id && (canOpenEntity ? canOpenEntity(a) : true);

                return (
                  <li key={a.id} className="rounded-xl bg-surface-container border border-outline-variant/40 hover:border-outline-variant transition-colors" data-testid="activity-item">
                    <div className="flex gap-2 p-2">
                      <div
                        className="w-6 h-6 shrink-0 rounded-full bg-primary/15 text-primary flex items-center justify-center text-[11px] font-bold"
                        aria-hidden="true"
                      >
                        {actorInitial(actor)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] leading-snug text-on-surface break-words">
                          <span className="font-semibold">{actor}</span>{' '}
                          <span className={ACTION_COLORS[a.action] || ''}>{describeActivity(a, t)}</span>
                        </p>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[9px] text-on-surface-variant/60 font-mono">
                          <span className="material-symbols-outlined text-[12px]" aria-hidden="true">
                            {ENTITY_ICONS[a.entity_type] || 'history'}
                          </span>
                          <time dateTime={a.occurred_at}>{timeLabel(a.occurred_at, language)}</time>
                          {!a.synced_at && (
                            <span
                              className="material-symbols-outlined text-[12px] text-amber-400/80"
                              title={t('activity.notSynced', 'Not synced to the server yet')}
                              aria-label={t('activity.notSynced', 'Not synced to the server yet')}
                              data-testid="activity-unsynced"
                            >
                              cloud_off
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-start gap-0.5 shrink-0">
                        {openable && (
                          <button
                            type="button"
                            onClick={() => onOpenEntity?.(a)}
                            className="p-0.5 rounded text-on-surface-variant hover:text-primary hover:bg-surface-container-high cursor-pointer"
                            title={t('activity.open', 'Open')}
                            aria-label={t('activity.open', 'Open')}
                          >
                            <span className="material-symbols-outlined text-[15px]">open_in_new</span>
                          </button>
                        )}
                        {hasDetails && (
                          <button
                            type="button"
                            onClick={() => setExpandedId(expanded ? null : a.id)}
                            aria-expanded={expanded}
                            className="p-0.5 rounded text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high cursor-pointer"
                            title={t('activity.showDetails', 'Show changes')}
                            aria-label={t('activity.showDetails', 'Show changes')}
                          >
                            <span className="material-symbols-outlined text-[15px]">{expanded ? 'expand_less' : 'expand_more'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                    {expanded && hasDetails && (
                      <div className="px-2 pb-2 space-y-1.5" data-testid="activity-details">
                        {details.changes!.map((c, i) => (
                          <ChangeView key={`${c.field}-${i}`} change={c} />
                        ))}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}

        {nextCursor && (
          <div className="pt-1 pb-2 text-center">
            <button
              type="button"
              onClick={handleLoadMore}
              disabled={isLoadingMore}
              className="px-3 py-1 rounded-lg border border-outline-variant text-[11px] text-on-surface-variant hover:text-on-surface hover:bg-surface-container cursor-pointer disabled:opacity-50"
            >
              {isLoadingMore ? t('activity.loading', 'Loading…') : t('activity.loadMore', 'Load more')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
