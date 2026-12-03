import { CookieItem } from '../types/request';
import { generateUUID } from './uuid';
import { useUserStore } from '../stores/userStore';

export const getProjectCookiesStorageKey = (projId?: string) => {
  const userId = useUserStore.getState().user?.id;
  const userPrefix = userId ? `${userId}_` : '';
  return `koda_api_cookies_${userPrefix}${projId || 'default'}`;
};

/**
 * Normalizes a domain string by removing protocol, port, trailing slash, and leading dot.
 */
export const normalizeDomain = (d?: string): string => {
  if (!d) return '';
  let clean = d.trim().toLowerCase();
  clean = clean.replace(/^https?:\/\//, '');
  clean = clean.replace(/^\./, '');
  clean = clean.split(':')[0];
  clean = clean.split('/')[0];
  return clean;
};

/**
 * Split a raw Set-Cookie header value into individual cookie definition strings.
 * Handles both newline-separated and comma-separated strings (preserving commas in Expires dates).
 */
export const splitSetCookieString = (rawHeader: string): string[] => {
  if (!rawHeader) return [];

  // Split on newlines first
  const rawLines = rawHeader.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const result: string[] = [];

  for (const line of rawLines) {
    if (!line.includes(',')) {
      result.push(line);
      continue;
    }

    // Split on commas, but avoid splitting inside "Expires=Wed, 21-Oct-2025" or similar date patterns
    const cookieTokens: string[] = [];
    let currentToken = '';

    const parts = line.split(';');
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i].trim();
      const lower = part.toLowerCase();

      // If this attribute is an expires attribute, keep it together (e.g. Expires=Wed, 21-Oct-2025)
      if (lower.startsWith('expires=')) {
        currentToken = currentToken ? `${currentToken}; ${part}` : part;
      } else if (part.includes(',')) {
        // Look for pattern ", cookie_name=" where a new cookie definition starts
        const subParts = part.split(/,\s*(?=[a-zA-Z0-9_\-\.]+=[^;]*)/);
        if (subParts.length > 1) {
          currentToken = currentToken ? `${currentToken}; ${subParts[0]}` : subParts[0];
          cookieTokens.push(currentToken);
          currentToken = subParts.slice(1).join('; ');
        } else {
          currentToken = currentToken ? `${currentToken}; ${part}` : part;
        }
      } else {
        currentToken = currentToken ? `${currentToken}; ${part}` : part;
      }
    }

    if (currentToken) {
      cookieTokens.push(currentToken);
    }

    result.push(...cookieTokens.filter(Boolean));
  }

  return result;
};

export const parseSetCookieHeader = (
  rawHeader: string,
  defaultDomain: string,
  defaultPath: string = '/'
): CookieItem[] => {
  if (!rawHeader) return [];

  const lines = splitSetCookieString(rawHeader);
  const results: CookieItem[] = [];

  for (const line of lines) {
    const parts = line.split(';').map((p) => p.trim());
    if (parts.length === 0 || !parts[0]) continue;

    const firstEq = parts[0].indexOf('=');
    if (firstEq === -1) continue;

    const name = parts[0].substring(0, firstEq).trim();
    const value = parts[0].substring(firstEq + 1).trim();
    if (!name) continue;

    let domain = defaultDomain;
    let path = defaultPath || '/';
    let expires: string | undefined = undefined;
    let httpOnly = false;
    let secure = false;
    let sameSite: 'Lax' | 'Strict' | 'None' | string = 'Lax';

    for (let i = 1; i < parts.length; i++) {
      const part = parts[i];
      const eqIdx = part.indexOf('=');
      const attrName = (eqIdx === -1 ? part : part.substring(0, eqIdx)).trim().toLowerCase();
      const attrVal = eqIdx === -1 ? '' : part.substring(eqIdx + 1).trim();

      if (attrName === 'domain' && attrVal) {
        domain = attrVal.startsWith('.') ? attrVal.slice(1) : attrVal;
      } else if (attrName === 'path' && attrVal) {
        path = attrVal;
      } else if (attrName === 'expires' && attrVal) {
        expires = attrVal;
      } else if (attrName === 'max-age' && attrVal) {
        const seconds = parseInt(attrVal, 10);
        if (!isNaN(seconds)) {
          expires = new Date(Date.now() + seconds * 1000).toUTCString();
        }
      } else if (attrName === 'httponly') {
        httpOnly = true;
      } else if (attrName === 'secure') {
        secure = true;
      } else if (attrName === 'samesite' && attrVal) {
        sameSite = attrVal;
      }
    }

    results.push({
      id: generateUUID(),
      domain: normalizeDomain(domain || defaultDomain || 'localhost'),
      name,
      value,
      path: path || '/',
      expires,
      httpOnly,
      secure,
      sameSite,
      createdAt: new Date().toISOString(),
    });
  }

  return results;
};

export const matchCookiesForUrl = (
  first: CookieItem[] | string,
  second?: string | CookieItem[]
): CookieItem[] => {
  try {
    let cookies: CookieItem[] = [];
    let targetUrl = '';

    if (Array.isArray(first)) {
      cookies = first;
      targetUrl = (second as string) || '';
    } else {
      targetUrl = first || '';
      cookies = (second as CookieItem[]) || [];
    }

    if (!Array.isArray(cookies) || cookies.length === 0) return [];

    let urlToParse = (targetUrl || '').trim();
    if (!urlToParse) {
      // If no URL specified, return all cookies
      return cookies;
    }

    if (!/^https?:\/\//i.test(urlToParse)) {
      urlToParse = 'http://' + urlToParse;
    }

    let host = '';
    let pathname = '/';
    let isHttps = false;

    try {
      const parsed = new URL(urlToParse);
      host = normalizeDomain(parsed.hostname || parsed.host);
      pathname = parsed.pathname || '/';
      isHttps = parsed.protocol === 'https:';
    } catch {
      // Fallback regex for raw string, unresolved templates like {{base_url}}, or invalid URL chars
      const match = urlToParse.match(/^(?:https?:\/\/)?([^\/\?#]+)(\/[^\?#]*)?/i);
      if (match) {
        host = normalizeDomain(match[1]);
        pathname = match[2] || '/';
        isHttps = /^https:/i.test(urlToParse);
      }
    }

    if (!host) {
      return cookies;
    }

    return cookies.filter((c) => {
      // 1. Domain match
      const cDomain = normalizeDomain(c.domain);
      if (!cDomain) return true;

      // Allow localhost and 127.0.0.1 equivalence
      const isLocalHostMatch =
        (host === 'localhost' || host === '127.0.0.1') &&
        (cDomain === 'localhost' || cDomain === '127.0.0.1');

      const domainMatches =
        isLocalHostMatch || host === cDomain || host.endsWith('.' + cDomain);

      if (!domainMatches) return false;

      // 2. Path match (RFC 6265 Section 5.1.4 + API client cross-endpoint auth matching)
      const cPath = (c.path || '/').trim() || '/';
      const pathMatches =
        cPath === '/' ||
        pathname === cPath ||
        (pathname.startsWith(cPath) &&
          (cPath.endsWith('/') || pathname.charAt(cPath.length) === '/')) ||
        cPath.includes('/login') ||
        cPath.includes('/auth') ||
        cPath.includes('/signin') ||
        pathname.startsWith(cPath.split('/').slice(0, 2).join('/') || '/');

      if (!pathMatches) return false;

      // 3. Expiration check
      if (c.expires) {
        const expTime = Date.parse(c.expires);
        if (!isNaN(expTime) && expTime < Date.now()) {
          return false;
        }
      }

      // 4. Secure check: if cookie is secure, protocol must be https (localhost and 127.0.0.1 are treated as secure contexts)
      if (c.secure && !isHttps && !isLocalHostMatch) {
        return false;
      }

      return true;
    });
  } catch {
    return [];
  }
};

export const formatMatchedCookiesHeader = (
  cookies: CookieItem[] | string,
  targetUrl?: string | CookieItem[]
): string => {
  const matched = matchCookiesForUrl(cookies as any, targetUrl as any);
  return matched.map((c) => `${c.name}=${c.value}`).join('; ');
};
