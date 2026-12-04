import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

/** Minimal workspace shape needed to decide whether it is read-only. */
export interface WorkspaceSubscriptionInfo {
  type?: string | null;
  subscription_end_at?: string | null;
}

export interface WorkspaceAccess {
  /** True when the Pro subscription has ended: nothing can be edited or run until it is renewed. */
  readOnly: boolean;
}

const WorkspaceAccessContext = createContext<WorkspaceAccess>({ readOnly: false });

export const WorkspaceAccessProvider: React.FC<{ readOnly: boolean; children: React.ReactNode }> = ({
  readOnly,
  children,
}) => {
  const value = useMemo(() => ({ readOnly }), [readOnly]);
  return <WorkspaceAccessContext.Provider value={value}>{children}</WorkspaceAccessContext.Provider>;
};

export const useWorkspaceAccess = (): WorkspaceAccess => useContext(WorkspaceAccessContext);

/** Parses an end date coming from the server (RFC3339) or SQLite ("2026-09-01 10:00:00+00:00"). */
export function parseSubscriptionEnd(raw?: string | null): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const normalized = /^\d{4}-\d{2}-\d{2} \d/.test(trimmed) ? trimmed.replace(' ', 'T') : trimmed;
  const ms = Date.parse(normalized);
  return Number.isNaN(ms) ? null : ms;
}

/** Free workspaces never expire. A Pro workspace is read-only once its end date has passed. */
export function isWorkspaceExpired(ws?: WorkspaceSubscriptionInfo | null, now: number = Date.now()): boolean {
  if (!ws) return false;
  const type = (ws.type || '').toLowerCase();
  if (type === '' || type === 'free') return false;
  const end = parseSubscriptionEnd(ws.subscription_end_at);
  if (end === null) return false;
  return now > end;
}

const MAX_TIMER_MS = 2_147_483_647; // setTimeout upper bound (~24.8 days)

/**
 * Returns whether the workspace is read-only, flipping automatically when the end date passes
 * while the app is open, and again when a renewal updates the workspace record.
 */
export function useWorkspaceReadOnly(ws?: WorkspaceSubscriptionInfo | null): boolean {
  const type = ws?.type;
  const endAt = ws?.subscription_end_at;
  const [readOnly, setReadOnly] = useState<boolean>(() => isWorkspaceExpired({ type, subscription_end_at: endAt }));

  useEffect(() => {
    const info = { type, subscription_end_at: endAt };
    setReadOnly(isWorkspaceExpired(info));

    const end = parseSubscriptionEnd(endAt);
    if (end === null || (type || '').toLowerCase() === 'free') return;
    const remaining = end - Date.now();
    if (remaining <= 0) return;

    // Re-check at expiry; long waits are re-armed in chunks because of the setTimeout limit.
    const timer = window.setTimeout(() => setReadOnly(isWorkspaceExpired(info)), Math.min(remaining + 500, MAX_TIMER_MS));
    return () => window.clearTimeout(timer);
  }, [type, endAt]);

  return readOnly;
}
