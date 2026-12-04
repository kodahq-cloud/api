import { describe, it, expect } from 'vitest';
import { translate, en, id, ja, zh } from './i18n';
import {
  actorInitial,
  actorLabel,
  changedFieldLabels,
  dayLabel,
  describeActivity,
  groupByDay,
  mergeActivityPages,
  parseActivityDetails,
  timeLabel,
} from './activity';
import { ProjectActivityItem } from '../types/activity';

const t = (key: string, fallback?: string) => translate(key, 'en', fallback);

const item = (over: Partial<ProjectActivityItem>): ProjectActivityItem => ({
  id: 'a1',
  project_id: 'p1',
  workspace_id: 'w1',
  entity_type: 'request',
  entity_id: 'e1',
  action: 'created',
  entity_name: 'Login',
  actor_id: 'u2',
  actor_name: 'Bob',
  occurred_at: '2026-09-01T10:00:00.000Z',
  ...over,
});

const details = (obj: unknown) => JSON.stringify(obj);

describe('parseActivityDetails', () => {
  it('parses JSON and tolerates empty or broken input', () => {
    expect(parseActivityDetails(details({ folders: 2 }))).toEqual({ folders: 2 });
    expect(parseActivityDetails('')).toEqual({});
    expect(parseActivityDetails(undefined)).toEqual({});
    expect(parseActivityDetails('not json')).toEqual({});
    expect(parseActivityDetails('null')).toEqual({});
    expect(parseActivityDetails('42')).toEqual({});
  });
});

describe('describeActivity', () => {
  it('describes creation and deletion of each entity type', () => {
    expect(describeActivity(item({ action: 'created' }), t)).toBe('created request "Login"');
    expect(describeActivity(item({ action: 'created', entity_type: 'folder', entity_name: 'Auth' }), t)).toBe('created folder "Auth"');
    expect(describeActivity(item({ action: 'created', entity_type: 'environment', entity_name: 'Prod' }), t)).toBe('created environment "Prod"');
    expect(describeActivity(item({ action: 'deleted' }), t)).toBe('deleted request "Login"');
    expect(describeActivity(item({ action: 'deleted', entity_type: 'environment', entity_name: 'Prod' }), t)).toBe('deleted environment "Prod"');
  });

  it('mentions what a deleted folder took with it', () => {
    const a = item({ action: 'deleted', entity_type: 'folder', entity_name: 'Legacy', details: details({ deleted_folders: 2, deleted_requests: 7 }) });
    expect(describeActivity(a, t)).toBe('deleted folder "Legacy" (with 2 sub-folders and 7 requests)');
    const empty = item({ action: 'deleted', entity_type: 'folder', entity_name: 'Empty', details: details({}) });
    expect(describeActivity(empty, t)).toBe('deleted folder "Empty"');
  });

  it('describes a rename with the old and new name', () => {
    const a = item({ action: 'updated', entity_name: 'Sign in', details: details({ changes: [{ field: 'name', old: 'Login', new: 'Sign in' }] }) });
    expect(describeActivity(a, t)).toBe('renamed request "Login" to "Sign in"');
  });

  it('describes a move and names the project root when there is no parent', () => {
    const a = item({
      action: 'updated', entity_type: 'folder', entity_name: 'Users',
      details: details({ changes: [{ field: 'folder', old: 'Auth', new: '' }] }),
    });
    expect(describeActivity(a, t)).toBe('moved folder "Users" from "Auth" to the project root');
    const b = item({ action: 'updated', details: details({ changes: [{ field: 'folder', old: '', new: 'Auth' }] }) });
    expect(describeActivity(b, t)).toBe('moved request "Login" from the project root to "Auth"');
  });

  it('lists the changed fields when several things changed', () => {
    const a = item({
      action: 'updated',
      details: details({ changes: [{ field: 'url', old: 'a', new: 'b' }, { field: 'headers', items: [] }, { field: 'pre_request_script', old: '', new: 'x' }] }),
    });
    expect(describeActivity(a, t)).toBe('changed URL, headers, pre-request script of request "Login"');
  });

  it('does not call a rename plus another change a rename', () => {
    const a = item({
      action: 'updated',
      details: details({ changes: [{ field: 'name', old: 'A', new: 'B' }, { field: 'method', old: 'GET', new: 'POST' }] }),
    });
    expect(describeActivity(a, t)).toBe('changed name, method of request "Login"');
  });

  it('falls back to a plain sentence when an update has no details', () => {
    expect(describeActivity(item({ action: 'updated' }), t)).toBe('updated request "Login"');
  });

  it('describes an import by its counts', () => {
    const a = item({ action: 'imported', entity_type: 'collection', entity_name: '', details: details({ folders: 3, requests: 12 }) });
    expect(describeActivity(a, t)).toBe('imported a collection (3 folders, 12 requests)');
  });

  it('copes with a missing name', () => {
    expect(describeActivity(item({ entity_name: '' }), t)).toBe('created request "untitled"');
  });

  it('is translated for every supported language and never leaves a raw key or placeholder', () => {
    const langs = ['en', 'id', 'ja', 'zh'] as const;
    const samples: ProjectActivityItem[] = [
      item({ action: 'created' }),
      item({ action: 'deleted', entity_type: 'folder', details: details({ deleted_folders: 1, deleted_requests: 2 }) }),
      item({ action: 'updated', details: details({ changes: [{ field: 'name', old: 'A', new: 'B' }] }) }),
      item({ action: 'updated', entity_type: 'folder', details: details({ changes: [{ field: 'folder', old: 'X', new: '' }] }) }),
      item({ action: 'updated', details: details({ changes: [{ field: 'url', old: 'a', new: 'b' }, { field: 'auth', items: [] }] }) }),
      item({ action: 'imported', entity_type: 'collection', details: details({ folders: 1, requests: 2 }) }),
    ];
    for (const lang of langs) {
      const tr = (key: string, fb?: string) => translate(key, lang, fb);
      for (const s of samples) {
        const text = describeActivity(s, tr);
        expect(text, `${lang}: ${text}`).not.toMatch(/activity\./);
        expect(text, `${lang}: ${text}`).not.toMatch(/\{\w+\}/);
      }
    }
  });
});

describe('activity translations', () => {
  it('defines the same activity keys in every language', () => {
    const keys = (d: Record<string, string>) => Object.keys(d).filter((k) => k.startsWith('activity.')).sort();
    expect(keys(id)).toEqual(keys(en));
    expect(keys(ja)).toEqual(keys(en));
    expect(keys(zh)).toEqual(keys(en));
    expect(keys(en).length).toBeGreaterThan(40);
  });

  it('keeps the same placeholders in every language', () => {
    const placeholders = (s: string) => (s.match(/\{\w+\}/g) || []).sort().join(',');
    for (const key of Object.keys(en).filter((k) => k.startsWith('activity.'))) {
      for (const d of [id, ja, zh]) {
        expect(placeholders(d[key]), key).toBe(placeholders(en[key]));
      }
    }
  });
});

describe('changedFieldLabels', () => {
  it('translates known fields and keeps unknown ones as they are', () => {
    expect(changedFieldLabels({ changes: [{ field: 'url' }, { field: 'something_new' }] }, t)).toBe('URL, something_new');
    expect(changedFieldLabels({}, t)).toBe('');
  });
});

describe('actorLabel and actorInitial', () => {
  it('shows "You" for the current user and the name for everyone else', () => {
    expect(actorLabel(item({ actor_id: 'me' }), 'me', t)).toBe('You');
    expect(actorLabel(item({ actor_id: 'u2', actor_name: 'Bob' }), 'me', t)).toBe('Bob');
    expect(actorLabel(item({ actor_id: '', actor_name: '' }), 'me', t)).toBe('Someone');
    expect(actorLabel(item({ actor_id: 'u2', actor_name: 'Bob' }), undefined, t)).toBe('Bob');
  });

  it('takes the first character, including non-latin ones', () => {
    expect(actorInitial('bob')).toBe('B');
    expect(actorInitial('  alice')).toBe('A');
    expect(actorInitial('田中')).toBe('田');
    expect(actorInitial('')).toBe('?');
  });
});

describe('dayLabel and groupByDay', () => {
  const now = new Date(2026, 8, 10, 15, 0, 0); // 10 Sep 2026, local time
  const at = (d: number, h = 12) => new Date(2026, 8, d, h, 0, 0).toISOString();

  it('labels today and yesterday', () => {
    expect(dayLabel(at(10, 8), t, now)).toBe('Today');
    expect(dayLabel(at(9, 23), t, now)).toBe('Yesterday');
    expect(dayLabel(at(5), t, now, 'en')).toContain('5');
    expect(dayLabel('garbage', t, now)).toBe('');
  });

  it('groups consecutive entries of the same local day and keeps their order', () => {
    const items = [
      item({ id: '1', occurred_at: at(10, 14) }),
      item({ id: '2', occurred_at: at(10, 9) }),
      item({ id: '3', occurred_at: at(9, 20) }),
      item({ id: '4', occurred_at: at(2, 11) }),
    ];
    const groups = groupByDay(items, t, now, 'en');
    expect(groups.map((g) => g.items.map((i) => i.id).join(''))).toEqual(['12', '3', '4']);
    expect(groups[0].label).toBe('Today');
    expect(groups[1].label).toBe('Yesterday');
  });

  it('returns no groups for no entries', () => {
    expect(groupByDay([], t, now)).toEqual([]);
  });

  it('formats the time of day', () => {
    expect(timeLabel(new Date(2026, 8, 10, 14, 5).toISOString(), 'en-GB')).toBe('14:05');
    expect(timeLabel('garbage')).toBe('');
  });
});

describe('mergeActivityPages', () => {
  it('adds new entries on top, keeps older ones, and removes duplicates', () => {
    const existing = [item({ id: 'b', occurred_at: '2026-09-01T10:00:00.000Z' }), item({ id: 'a', occurred_at: '2026-09-01T09:00:00.000Z' })];
    const fresh = [item({ id: 'c', occurred_at: '2026-09-01T11:00:00.000Z' }), item({ id: 'b', occurred_at: '2026-09-01T10:00:00.000Z', actor_name: 'Fresh' })];
    const merged = mergeActivityPages(fresh, existing);
    expect(merged.map((i) => i.id)).toEqual(['c', 'b', 'a']);
    expect(merged[1].actor_name).toBe('Fresh');
  });

  it('orders entries with the same timestamp by id, newest id first', () => {
    const same = '2026-09-01T10:00:00.000Z';
    const merged = mergeActivityPages([item({ id: 'a', occurred_at: same })], [item({ id: 'b', occurred_at: same })]);
    expect(merged.map((i) => i.id)).toEqual(['b', 'a']);
  });
});
