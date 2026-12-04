import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import {
  isWorkspaceExpired,
  parseSubscriptionEnd,
  useWorkspaceReadOnly,
  useWorkspaceAccess,
  WorkspaceAccessProvider,
} from './WorkspaceAccess';

describe('parseSubscriptionEnd', () => {
  it('parses RFC3339 and SQLite style timestamps', () => {
    expect(parseSubscriptionEnd('2026-09-01T10:00:00Z')).toBe(Date.parse('2026-09-01T10:00:00Z'));
    expect(parseSubscriptionEnd('2026-09-01 10:00:00+00:00')).toBe(Date.parse('2026-09-01T10:00:00+00:00'));
  });

  it('returns null for empty or invalid values', () => {
    expect(parseSubscriptionEnd(undefined)).toBeNull();
    expect(parseSubscriptionEnd('')).toBeNull();
    expect(parseSubscriptionEnd('not-a-date')).toBeNull();
  });
});

describe('isWorkspaceExpired', () => {
  const now = Date.parse('2026-09-01T12:00:00Z');

  it('is true only for a Pro workspace whose end date has passed', () => {
    expect(isWorkspaceExpired({ type: 'pro', subscription_end_at: '2026-08-31T12:00:00Z' }, now)).toBe(true);
    expect(isWorkspaceExpired({ type: 'pro', subscription_end_at: '2026-09-02T12:00:00Z' }, now)).toBe(false);
  });

  it('never expires Free workspaces or workspaces without an end date', () => {
    expect(isWorkspaceExpired({ type: 'free', subscription_end_at: '2020-01-01T00:00:00Z' }, now)).toBe(false);
    expect(isWorkspaceExpired({ type: 'pro', subscription_end_at: null }, now)).toBe(false);
    expect(isWorkspaceExpired({ subscription_end_at: '2020-01-01T00:00:00Z' }, now)).toBe(false);
    expect(isWorkspaceExpired(null, now)).toBe(false);
  });
});

describe('useWorkspaceReadOnly', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const Probe: React.FC<{ ws: { type?: string; subscription_end_at?: string | null } }> = ({ ws }) => {
    const readOnly = useWorkspaceReadOnly(ws);
    return <span data-testid="state">{readOnly ? 'read-only' : 'writable'}</span>;
  };

  it('starts read-only for an expired workspace', () => {
    render(<Probe ws={{ type: 'pro', subscription_end_at: new Date(Date.now() - 60_000).toISOString() }} />);
    expect(screen.getByTestId('state')).toHaveTextContent('read-only');
  });

  it('flips to read-only at the moment the subscription ends', () => {
    vi.useFakeTimers();
    const end = new Date(Date.now() + 5_000).toISOString();
    render(<Probe ws={{ type: 'pro', subscription_end_at: end }} />);
    expect(screen.getByTestId('state')).toHaveTextContent('writable');
    act(() => {
      vi.advanceTimersByTime(6_000);
    });
    expect(screen.getByTestId('state')).toHaveTextContent('read-only');
  });

  it('becomes writable again once the end date is extended', () => {
    const past = new Date(Date.now() - 60_000).toISOString();
    const future = new Date(Date.now() + 30 * 24 * 3600_000).toISOString();
    const { rerender } = render(<Probe ws={{ type: 'pro', subscription_end_at: past }} />);
    expect(screen.getByTestId('state')).toHaveTextContent('read-only');
    rerender(<Probe ws={{ type: 'pro', subscription_end_at: future }} />);
    expect(screen.getByTestId('state')).toHaveTextContent('writable');
  });
});

describe('WorkspaceAccessProvider', () => {
  const Reader: React.FC = () => {
    const { readOnly } = useWorkspaceAccess();
    return <span data-testid="value">{String(readOnly)}</span>;
  };

  it('defaults to writable without a provider', () => {
    render(<Reader />);
    expect(screen.getByTestId('value')).toHaveTextContent('false');
  });

  it('exposes the read-only flag to descendants', () => {
    render(
      <WorkspaceAccessProvider readOnly>
        <Reader />
      </WorkspaceAccessProvider>
    );
    expect(screen.getByTestId('value')).toHaveTextContent('true');
  });
});
