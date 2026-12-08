/**
 * Safely opens an external HTTP/HTTPS URL in a new tab/window with noopener,noreferrer.
 * Rejects non-HTTP(S) schemes such as javascript: or data:.
 */
export function safeWindowOpen(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    window.open(parsed.toString(), '_blank', 'noopener,noreferrer');
    return true;
  } catch {
    return false;
  }
}
