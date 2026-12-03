import { KeyValuePair } from '../types/request';
import { generateUUID } from './uuid';

/**
 * Extracts path variable names from a URL string.
 * Path variables start with a colon followed by a letter or underscore, e.g. :userId, :id, :xxxx.
 * Excludes port numbers like :8080 or :3000 and excludes query strings after '?'.
 */
export const extractPathVariables = (url: string): string[] => {
  if (!url) return [];
  const urlPath = url.split('?')[0] || '';
  // Match :paramName where paramName starts with a letter or underscore
  const re = /(?:^|[\/\s]):([a-zA-Z_][a-zA-Z0-9_]*)/g;
  const result: string[] = [];
  let match;
  while ((match = re.exec(urlPath)) !== null) {
    const varName = match[1];
    if (!result.includes(varName)) {
      result.push(varName);
    }
  }
  return result;
};

/**
 * Synchronizes an array of path parameter KeyValuePairs with variables found in a URL.
 * Preserves existing values and descriptions for variables that remain in the URL.
 */
export const syncPathParamsWithUrl = (
  url: string,
  currentPathParams: KeyValuePair[] = []
): KeyValuePair[] => {
  const extractedKeys = extractPathVariables(url);
  if (extractedKeys.length === 0) {
    return [];
  }

  const existingMap = new Map<string, KeyValuePair>();
  for (const item of currentPathParams) {
    if (item.key) {
      existingMap.set(item.key, item);
    }
  }

  return extractedKeys.map((key) => {
    const existing = existingMap.get(key);
    if (existing) {
      return { ...existing };
    }
    return {
      id: generateUUID(),
      key,
      value: '',
      description: '',
      enabled: true,
    };
  });
};
