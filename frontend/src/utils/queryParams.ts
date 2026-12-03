import { KeyValuePair } from '../types/request';
import { generateUUID } from './uuid';

/**
 * Splits a URL into base URL, query string, and hash fragment.
 */
export const parseUrlParts = (url: string): { baseUrl: string; queryString: string; hash: string } => {
  if (!url) return { baseUrl: '', queryString: '', hash: '' };

  let remaining = url;
  let hash = '';
  const hashIdx = remaining.indexOf('#');
  if (hashIdx !== -1) {
    hash = remaining.substring(hashIdx);
    remaining = remaining.substring(0, hashIdx);
  }

  let baseUrl = remaining;
  let queryString = '';
  const qIdx = remaining.indexOf('?');
  if (qIdx !== -1) {
    baseUrl = remaining.substring(0, qIdx);
    queryString = remaining.substring(qIdx + 1);
  }

  return { baseUrl, queryString, hash };
};

/**
 * Parses a query string into KeyValuePair items.
 * Preserves template variables like {{var}} without corrupting them.
 */
export const parseQueryStringToParams = (
  queryString: string,
  existingParams: KeyValuePair[] = []
): KeyValuePair[] => {
  if (queryString === '') return [];

  const existingMap = new Map<string, KeyValuePair>();
  for (const item of existingParams) {
    if (item.key) {
      existingMap.set(item.key, item);
    }
  }

  const pairs = queryString.split('&');
  const result: KeyValuePair[] = [];

  for (const pair of pairs) {
    if (pair === '') continue;

    const eqIdx = pair.indexOf('=');
    let key = '';
    let value = '';

    if (eqIdx !== -1) {
      key = pair.substring(0, eqIdx);
      value = pair.substring(eqIdx + 1);
    } else {
      key = pair;
      value = '';
    }

    const existing = existingMap.get(key);
    result.push({
      id: existing?.id || generateUUID(),
      key,
      value,
      description: existing?.description || '',
      enabled: existing !== undefined ? existing.enabled : true,
    });
  }

  return result;
};

/**
 * Synchronizes URL query parameters with the URL string.
 * When URL changes (e.g. user edits URL input with ?page=1&limit=10),
 * this returns the updated params array matching the URL query string,
 * while preserving disabled params or descriptions if applicable.
 */
export const syncQueryParamsWithUrl = (
  url: string,
  currentParams: KeyValuePair[] = []
): KeyValuePair[] => {
  const { queryString } = parseUrlParts(url);
  const qIdx = url.indexOf('?');

  // If there is no '?' in the URL at all
  if (qIdx === -1) {
    // Keep only disabled params from currentParams if any, or empty
    const disabled = currentParams.filter((p) => p.enabled === false && (p.key || p.value));
    return disabled;
  }

  // Parse active params from query string
  const activeParams = parseQueryStringToParams(queryString, currentParams);

  // Preserve disabled params that exist in currentParams but were omitted from the active query string
  const disabledParams = currentParams.filter((p) => p.enabled === false && (p.key || p.value));

  return [...activeParams, ...disabledParams];
};

/**
 * Synchronizes the URL string with the query parameters table.
 * When user edits the params table (adds/removes rows, edits keys/values, toggles checkboxes),
 * this reconstructs the URL's query string while keeping base URL and hash intact.
 */
export const syncUrlWithQueryParams = (
  currentUrl: string,
  queryParams: KeyValuePair[] = []
): string => {
  const { baseUrl, hash } = parseUrlParts(currentUrl);

  const activePairs = queryParams
    .filter((p) => p.enabled !== false && (p.key || p.value))
    .map((p) => {
      if (p.key && p.value) {
        return `${p.key}=${p.value}`;
      }
      if (p.key && !p.value) {
        return `${p.key}=`;
      }
      return p.value;
    });

  if (activePairs.length === 0) {
    return `${baseUrl}${hash}`;
  }

  const newQueryString = activePairs.join('&');
  return `${baseUrl}?${newQueryString}${hash}`;
};
