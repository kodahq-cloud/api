import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

/** Minimal workspace shape needed to decide whether it is read-only. */
export interface WorkspaceSubscriptionInfo {
  type?: string | null;
  subscription_end_at?: string | null;
}

/** Minimal user shape needed to decide subscription access and lock state. */
export interface UserSubscriptionInfo {
  plan?: string | null;
  subscription_end_at?: string | null;
  is_guest?: boolean;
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

/** Returns true when a Pro user's subscription has passed its end date (all activities are locked). */
export function isUserExpired(user?: UserSubscriptionInfo | null, now: number = Date.now()): boolean {
  if (!user || user.is_guest) return false;
  const plan = (user.plan || 'free').toLowerCase();
  if (plan !== 'pro') return false;
  const end = parseSubscriptionEnd(user.subscription_end_at);
  if (end === null) return false;
  return now > end;
}

/** Returns true when the user has an active (non-expired) Pro subscription. */
export function isUserProActive(user?: UserSubscriptionInfo | null, now: number = Date.now()): boolean {
  if (!user || user.is_guest) return false;
  return (user.plan || 'free').toLowerCase() === 'pro' && !isUserExpired(user, now);
}

/**
 * Returns the number of whole days remaining (rounded up) for an active Pro subscription,
 * or null if the user is not an active Pro user or has no subscription_end_at.
 */
export function getSubscriptionDaysRemaining(
  user?: UserSubscriptionInfo | null,
  now: number = Date.now()
): number | null {
  if (!isUserProActive(user, now)) return null;
  const end = parseSubscriptionEnd(user?.subscription_end_at);
  if (end === null) return null;
  const diffMs = end - now;
  if (diffMs <= 0) return 0;
  return Math.ceil(diffMs / (1000 * 60 * 60 * 24));
}

/**
 * Returns whether all activities are locked because the user's Pro subscription has expired,
 * flipping automatically when the end date passes while the app is open.
 */
export function useUserReadOnly(user?: UserSubscriptionInfo | null): boolean {
  const plan = user?.plan;
  const endAt = user?.subscription_end_at;
  const isGuest = user?.is_guest;
  const [readOnly, setReadOnly] = useState<boolean>(() =>
    isUserExpired({ plan, subscription_end_at: endAt, is_guest: isGuest })
  );

  useEffect(() => {
    const info = { plan, subscription_end_at: endAt, is_guest: isGuest };
    setReadOnly(isUserExpired(info));

    const end = parseSubscriptionEnd(endAt);
    if (end === null || isGuest || (plan || 'free').toLowerCase() !== 'pro') return;
    const remaining = end - Date.now();
    if (remaining <= 0) return;

    const timer = window.setTimeout(() => setReadOnly(isUserExpired(info)), Math.min(remaining + 500, MAX_TIMER_MS));
    return () => window.clearTimeout(timer);
  }, [plan, endAt, isGuest]);

  return readOnly;
}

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
