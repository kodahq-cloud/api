/**
 * Extracts a clean, user-friendly error message from any error or exception.
 * Strips raw gRPC error wrappers (e.g., "rpc error: code = Unauthenticated desc = ...") and network dialing details.
 */

/**
 * Checks if an error is due to an invalid/expired token or unauthenticated session.
 */
export function isAuthExpiredError(err: unknown): boolean {
  if (!err) return false;
  const raw = typeof err === 'string' ? err : (err as any)?.message || String(err);
  const lower = raw.toLowerCase();

  // Exclude explicit login form credential failures
  if (
    lower.includes('invalid email or password') ||
    lower.includes('email or password incorrect') ||
    lower.includes('invalid credentials')
  ) {
    return false;
  }

  return (
    lower.includes('invalid or expired') ||
    lower.includes('unauthenticated') ||
    lower.includes('token expired') ||
    lower.includes('token has expired') ||
    lower.includes('jwt expired') ||
    lower.includes('session expired') ||
    lower.includes('session has expired') ||
    lower.includes('telah kadaluarsa')
  );
}

/**
 * Dispatches an auth-expired event if the error indicates an invalid/expired token or session.
 * Returns true if an auth-expired error was detected and handled.
 */
export function handleAuthErrorIfExpired(err: unknown): boolean {
  if (isAuthExpiredError(err)) {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('koda-api:auth-expired', { detail: { error: err } }));
    }
    return true;
  }
  return false;
}

export function getErrorMessage(err: unknown, defaultMessage = 'An unexpected error occurred.'): string {
  if (!err) return defaultMessage;

  // If error is auth expiration, broadcast logout event
  if (isAuthExpiredError(err)) {
    handleAuthErrorIfExpired(err);
  }

  let msg = typeof err === 'string' ? err : (err as any)?.message || String(err);

  // Extract clean message if it contains gRPC format "rpc error: code = ... desc = <message>"
  const rpcMatch = msg.match(/desc = (.+)$/);
  if (rpcMatch && rpcMatch[1]) {
    msg = rpcMatch[1].trim();
  }

  // Strip transport dialing / connection refused / IP details
  const lower = msg.toLowerCase();
  if (
    lower.includes('dial tcp') ||
    lower.includes('connection refused') ||
    lower.includes('actively refused') ||
    lower.includes('connectex') ||
    lower.includes('no such host') ||
    lower.includes('error while dialing') ||
    lower.includes('connection error') ||
    lower.includes('unavailable') ||
    lower.includes('transport:')
  ) {
    return 'Unable to connect to server, please check your network connection.';
  }

  return msg || defaultMessage;
}
