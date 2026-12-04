import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { ActivityRailPanel } from './ActivityRailPanel';
import { GetProjectActivities } from '../../../bindings/github.com/kodahq-cloud/api/app';

vi.mock('../../../bindings/github.com/kodahq-cloud/api/app', () => ({
  GetProjectActivities: vi.fn(),
}));

const eventHandlers: Record<string, () => void> = {};
const unsubscribe = vi.fn();
vi.mock('../../lib/wails', () => ({
  EventsOn: vi.fn((name: string, cb: () => void) => {
    eventHandlers[name] = cb;
    return unsubscribe;
  }),
}));

const now = Date.now();
const iso = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();

const entry = (over: Record<string, unknown>) => ({
  id: 'a1',
  project_id: 'proj-1',
  workspace_id: 'ws-1',
  entity_type: 'request',
  entity_id: 'req-1',
  action: 'created',
  entity_name: 'Login',
  details: '',
  actor_id: 'u-bob',
  actor_name: 'Bob',
  occurred_at: iso(5),
  synced_at: iso(4),
  ...over,
});

const page = (items: unknown[], next = '') => ({ items, next_cursor: next });

const mockGet = GetProjectActivities as unknown as ReturnType<typeof vi.fn>;

const renderPanel = (props: Partial<React.ComponentProps<typeof ActivityRailPanel>> = {}) =>
  render(<ActivityRailPanel projectId="proj-1" retentionDays={60} currentUserId="u-me" {...props} />);

describe('ActivityRailPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const k of Object.keys(eventHandlers)) delete eventHandlers[k];
    mockGet.mockResolvedValue(page([]));
  });

  it('shows an empty state and the retention window', async () => {
    renderPanel({ retentionDays: 7 });
    expect(await screen.findByTestId('activity-empty')).toBeInTheDocument();
    expect(screen.getByText(/Kept for 7 days/i)).toBeInTheDocument();
    expect(mockGet).toHaveBeenCalledWith('proj-1', '', '', 50);
  });

  it('renders entries as sentences with the actor, grouped by day', async () => {
    mockGet.mockResolvedValue(
      page([
        entry({ id: 'a3', action: 'updated', entity_name: 'Sign in', details: JSON.stringify({ changes: [{ field: 'name', old: 'Login', new: 'Sign in' }] }), occurred_at: iso(1) }),
        entry({ id: 'a2', action: 'deleted', entity_type: 'folder', entity_name: 'Legacy', actor_id: 'u-me', actor_name: 'Me', occurred_at: iso(2) }),
        entry({ id: 'a1', action: 'created', occurred_at: iso(60 * 30) }),
      ])
    );
    renderPanel();

    const rows = await screen.findAllByTestId('activity-item');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('Bob');
    expect(rows[0]).toHaveTextContent('renamed request "Login" to "Sign in"');
    expect(rows[1]).toHaveTextContent('You'); // the current user is shown as "You", not by name
    expect(rows[1]).toHaveTextContent('deleted folder "Legacy"');
    expect(rows[2]).toHaveTextContent('created request "Login"');
    expect(screen.getByText('Today')).toBeInTheDocument();
  });

  it('flags entries that are not on the server yet', async () => {
    mockGet.mockResolvedValue(page([entry({ id: 'local', synced_at: '' }), entry({ id: 'remote' })]));
    renderPanel();
    await screen.findAllByTestId('activity-item');
    expect(screen.getAllByTestId('activity-unsynced')).toHaveLength(1);
  });

  it('expands an update to show old and new values, item changes, and diffs', async () => {
    mockGet.mockResolvedValue(
      page([
        entry({
          id: 'upd',
          action: 'updated',
          details: JSON.stringify({
            changes: [
              { field: 'url', old: 'https://a/x', new: 'https://a/v2/x' },
              { field: 'headers', items: [
                { op: 'added', key: 'X-Trace', new: '1' },
                { op: 'changed', key: 'Authorization', old: 'Bearer ab…cd', new: 'Bearer ef…gh' },
                { op: 'changed', key: 'Accept', old_enabled: true, new_enabled: false },
              ] },
              { field: 'body', old_type: 'json', new_type: 'raw', diff: '@@ -1,1 +1,1 @@\n-{"a":1}\n+{"a":2}' },
              { field: 'test_script', truncated: true },
            ],
          }),
        }),
      ])
    );
    renderPanel();
    await screen.findByTestId('activity-item');
    expect(screen.queryByTestId('activity-details')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Show changes' }));
    const details = await screen.findByTestId('activity-details');

    const url = within(within(details).getByTestId('activity-change-url').parentElement as HTMLElement).getByTestId('activity-change-url');
    expect(url).toHaveTextContent('https://a/x');
    expect(url).toHaveTextContent('https://a/v2/x');

    const headers = within(details).getByTestId('activity-change-headers');
    expect(headers).toHaveTextContent('X-Trace');
    expect(headers).toHaveTextContent('Bearer ab…cd');
    expect(headers).toHaveTextContent('Bearer ef…gh');
    expect(headers).toHaveTextContent('Disabled');

    const body = within(details).getByTestId('activity-change-body');
    expect(body).toHaveTextContent('json → raw');
    expect(body).toHaveTextContent('+{"a":2}');
    expect(body).toHaveTextContent('-{"a":1}');

    expect(within(details).getByTestId('activity-change-test_script')).toHaveTextContent('too large to show');

    fireEvent.click(screen.getByRole('button', { name: 'Show changes' }));
    expect(screen.queryByTestId('activity-details')).not.toBeInTheDocument();
  });

  it('has no expand button for entries without details', async () => {
    mockGet.mockResolvedValue(page([entry({})]));
    renderPanel();
    await screen.findByTestId('activity-item');
    expect(screen.queryByRole('button', { name: 'Show changes' })).not.toBeInTheDocument();
  });

  it('filters by entity type and reloads from the first page', async () => {
    mockGet.mockResolvedValue(page([entry({})]));
    renderPanel();
    await screen.findByTestId('activity-item');

    fireEvent.click(screen.getByRole('tab', { name: 'Folders' }));
    await waitFor(() => expect(mockGet).toHaveBeenLastCalledWith('proj-1', 'folder', '', 50));
    expect(screen.getByRole('tab', { name: 'Folders' })).toHaveAttribute('aria-selected', 'true');

    fireEvent.click(screen.getByRole('tab', { name: 'All' }));
    await waitFor(() => expect(mockGet).toHaveBeenLastCalledWith('proj-1', '', '', 50));
  });

  it('loads older entries with the cursor and hides the button at the end', async () => {
    mockGet.mockImplementation(async (_p: string, _t: string, cursor: string) =>
      cursor === ''
        ? page([entry({ id: 'new', occurred_at: iso(1) })], 'cur-1')
        : page([entry({ id: 'old', entity_name: 'Older', occurred_at: iso(500) })])
    );
    renderPanel();
    await screen.findByTestId('activity-item');

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(screen.getAllByTestId('activity-item')).toHaveLength(2));
    expect(mockGet).toHaveBeenLastCalledWith('proj-1', '', 'cur-1', 50);
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('refreshes when the backend reports new activity for this project', async () => {
    mockGet.mockResolvedValueOnce(page([entry({ id: 'first', entity_name: 'First', occurred_at: iso(10) })]));
    renderPanel();
    await screen.findByTestId('activity-item');
    expect(eventHandlers['project:activity:proj-1']).toBeTypeOf('function');

    mockGet.mockResolvedValue(
      page([entry({ id: 'second', entity_name: 'Second', occurred_at: iso(1) }), entry({ id: 'first', entity_name: 'First', occurred_at: iso(10) })])
    );
    await act(async () => {
      eventHandlers['project:activity:proj-1']();
    });
    await waitFor(() => expect(screen.getAllByTestId('activity-item')).toHaveLength(2));
    expect(screen.getAllByTestId('activity-item')[0]).toHaveTextContent('Second');
  });

  it('stops listening when it unmounts', async () => {
    const { unmount } = renderPanel();
    await screen.findByTestId('activity-empty');
    unmount();
    expect(unsubscribe).toHaveBeenCalled();
  });

  it('shows an error and retries', async () => {
    mockGet.mockRejectedValueOnce(new Error('boom'));
    renderPanel();
    expect(await screen.findByRole('alert')).toHaveTextContent('boom');

    mockGet.mockResolvedValue(page([entry({})]));
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByTestId('activity-item');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('ignores a slow response of a previous project after switching', async () => {
    let resolveSlow: (v: unknown) => void = () => undefined;
    mockGet.mockImplementation((projectId: string) =>
      projectId === 'slow'
        ? new Promise((resolve) => { resolveSlow = resolve; })
        : Promise.resolve(page([entry({ id: 'fast', entity_name: 'From fast project' })]))
    );
    const { rerender } = render(<ActivityRailPanel projectId="slow" retentionDays={60} />);
    rerender(<ActivityRailPanel projectId="fast" retentionDays={60} />);
    await screen.findByText(/From fast project/);

    await act(async () => {
      resolveSlow(page([entry({ id: 'stale', entity_name: 'From slow project' })]));
    });
    expect(screen.queryByText(/From slow project/)).not.toBeInTheDocument();
    expect(screen.getByText(/From fast project/)).toBeInTheDocument();
  });

  it('offers to open entities that still exist, but never deleted ones', async () => {
    mockGet.mockResolvedValue(
      page([
        entry({ id: 'exists', entity_id: 'req-1' }),
        entry({ id: 'gone', entity_id: 'req-gone', entity_name: 'Gone' }),
        entry({ id: 'deleted', action: 'deleted', entity_id: 'req-1', entity_name: 'Deleted' }),
      ])
    );
    const onOpenEntity = vi.fn();
    renderPanel({ onOpenEntity, canOpenEntity: (a) => a.entity_id === 'req-1' });
    await screen.findAllByTestId('activity-item');

    const openButtons = screen.getAllByRole('button', { name: 'Open' });
    expect(openButtons).toHaveLength(1);
    fireEvent.click(openButtons[0]);
    expect(onOpenEntity).toHaveBeenCalledWith(expect.objectContaining({ id: 'exists' }));
  });
});
