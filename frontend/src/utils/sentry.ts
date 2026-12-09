import * as Sentry from '@sentry/react';
import { APP_VERSION } from '../version';
import type { User } from '../../bindings/github.com/kodahq-cloud/api/internal/domain/models';

/**
 * Initializes Sentry for crash and error reporting.
 * Automatically disabled if VITE_SENTRY_DSN is not configured.
 */
export function initSentry() {
  const dsn = import.meta.env.VITE_SENTRY_DSN;
  const environment = import.meta.env.VITE_APP_ENV || import.meta.env.MODE || 'development';
  const release = APP_VERSION;

  if (!dsn || dsn.trim() === '') {
    // Sentry DSN not provided - gracefully skip initialization
    return;
  }

  Sentry.init({
    dsn: dsn.trim(),
    environment,
    release,
    tracesSampleRate: environment === 'production' ? 0.2 : 1.0,
    // Filter out expected or noise errors
    beforeSend(event, hint) {
      const error = hint.originalException;
      if (error && typeof error === 'object' && 'message' in error) {
        const msg = String((error as any).message);
        // Ignore aborted user network fetches
        if (msg.includes('AbortError') || msg.includes('cancelled')) {
          return null;
        }
      }
      return event;
    },
  });
}

/**
 * Configures the authenticated user context in Sentry.
 * Associates crash reports with user ID, email, display name, and timezone.
 */
export function setSentryUser(user: User | null | undefined) {
  if (!user || !user.email) {
    Sentry.setUser(null);
    return;
  }

  Sentry.setUser({
    id: user.id,
    email: user.email,
    username: user.name || user.email.split('@')[0],
  });

  Sentry.setContext('user_profile', {
    timezone: user.timezone || 'UTC',
    language: user.language || 'en',
    theme: user.theme || 'system',
    email_verified: user.email_verified,
  });
}

/**
 * Clears user context upon sign out.
 */
export function clearSentryUser() {
  Sentry.setUser(null);
}

/**
 * Helper to manually capture an exception with optional extra context.
 */
export function captureException(error: unknown, context?: Record<string, any>) {
  if (context) {
    Sentry.withScope((scope) => {
      scope.setExtras(context);
      Sentry.captureException(error);
    });
  } else {
    Sentry.captureException(error);
  }
}

export { Sentry };

