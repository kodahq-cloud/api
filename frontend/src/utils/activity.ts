import { ActivityChange, ActivityDetails, ProjectActivityItem } from '../types/activity';

type Translate = (key: string, fallback?: string) => string;

/** Parses the decrypted details JSON; anything unreadable is treated as "no details". */
export function parseActivityDetails(raw?: string): ActivityDetails {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as ActivityDetails) : {};
  } catch {
    return {};
  }
}

function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key) => (key in values ? String(values[key]) : match));
}

function quote(name: string | undefined, fallback: string): string {
  return `"${name && name.trim() ? name : fallback}"`;
}

/** Display name of the person who made the change. */
export function actorLabel(a: ProjectActivityItem, currentUserId: string | undefined, t: Translate): string {
  if (currentUserId && a.actor_id && a.actor_id === currentUserId) return t('activity.you', 'You');
  return a.actor_name?.trim() || t('activity.unknownUser', 'Someone');
}

function findChange(details: ActivityDetails, field: string): ActivityChange | undefined {
  return details.changes?.find((c) => c.field === field);
}

/** Human readable names of the changed fields, e.g. "URL, headers". */
export function changedFieldLabels(details: ActivityDetails, t: Translate): string {
  return (details.changes || []).map((c) => t(`activity.field.${c.field}`, c.field)).join(', ');
}

/**
 * Builds the sentence after the actor's name, e.g. `renamed request "Login" to "Sign in"`.
 * Returns plain text so it can be translated and tested without rendering.
 */
export function describeActivity(a: ProjectActivityItem, t: Translate): string {
  const type = a.entity_type;
  const name = quote(a.entity_name, t('activity.unnamed', 'untitled'));

  if (a.action === 'imported' || type === 'collection') {
    const d = parseActivityDetails(a.details);
    return fill(t('activity.imported', 'imported a collection ({folders} folders, {requests} requests)'), {
      folders: d.folders ?? 0,
      requests: d.requests ?? 0,
    });
  }

  if (a.action === 'created') return fill(t(`activity.created.${type}`, `created ${type} {name}`), { name });

  if (a.action === 'deleted') {
    let text = fill(t(`activity.deleted.${type}`, `deleted ${type} {name}`), { name });
    if (type === 'folder') {
      const d = parseActivityDetails(a.details);
      if ((d.deleted_folders ?? 0) > 0 || (d.deleted_requests ?? 0) > 0) {
        text += fill(t('activity.deletedFolderContents', ' (with {folders} sub-folders and {requests} requests)'), {
          folders: d.deleted_folders ?? 0,
          requests: d.deleted_requests ?? 0,
        });
      }
    }
    return text;
  }

  // updated
  const details = parseActivityDetails(a.details);
  const changes = details.changes || [];
  const rename = findChange(details, 'name');
  const move = findChange(details, 'folder');
  const root = t('activity.rootLevel', 'the project root');

  if (changes.length === 1 && rename && rename.old !== undefined && rename.new !== undefined) {
    return fill(t(`activity.renamed.${type}`, `renamed ${type} {old} to {name}`), {
      old: quote(rename.old, ''),
      name: quote(rename.new, ''),
    });
  }
  if (changes.length === 1 && move) {
    return fill(t(`activity.moved.${type}`, `moved ${type} {name} from {from} to {to}`), {
      name,
      from: move.old ? quote(move.old, '') : root,
      to: move.new ? quote(move.new, '') : root,
    });
  }
  if (changes.length === 0) return fill(t(`activity.updated.${type}`, `updated ${type} {name}`), { name });
  return fill(t(`activity.changed.${type}`, `changed {fields} of ${type} {name}`), {
    fields: changedFieldLabels(details, t),
    name,
  });
}

// ---------- grouping and time ----------

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Label of the day group an entry belongs to ("Today", "Yesterday", or a local date). */
export function dayLabel(iso: string, t: Translate, now: Date = new Date(), locale?: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const diffDays = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000);
  if (diffDays === 0) return t('activity.today', 'Today');
  if (diffDays === 1) return t('activity.yesterday', 'Yesterday');
  return d.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

/** Local time of day, e.g. "14:05". */
export function timeLabel(iso: string, locale?: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
}

export interface ActivityGroup {
  label: string;
  items: ProjectActivityItem[];
}

/** Groups entries (already sorted newest first) by local calendar day, keeping their order. */
export function groupByDay(items: ProjectActivityItem[], t: Translate, now: Date = new Date(), locale?: string): ActivityGroup[] {
  const groups: ActivityGroup[] = [];
  let currentKey = '';
  for (const item of items) {
    const d = new Date(item.occurred_at);
    const key = Number.isNaN(d.getTime()) ? 'unknown' : String(startOfDay(d));
    if (key !== currentKey) {
      groups.push({ label: dayLabel(item.occurred_at, t, now, locale), items: [] });
      currentKey = key;
    }
    groups[groups.length - 1].items.push(item);
  }
  return groups;
}

export function actorInitial(name: string): string {
  const trimmed = name.trim();
  return trimmed ? Array.from(trimmed)[0].toUpperCase() : '?';
}

/** Merges a freshly loaded newest page into the list already shown, without duplicates. */
export function mergeActivityPages(fresh: ProjectActivityItem[], existing: ProjectActivityItem[]): ProjectActivityItem[] {
  const seen = new Set(fresh.map((i) => i.id));
  const merged = [...fresh, ...existing.filter((i) => !seen.has(i.id))];
  return merged.sort((a, b) => (a.occurred_at === b.occurred_at ? (a.id < b.id ? 1 : -1) : a.occurred_at < b.occurred_at ? 1 : -1));
}
