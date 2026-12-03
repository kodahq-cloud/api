import { ApiRequestItem, BodyConfig, KeyValuePair } from '../types/request';

export type FindMatchField =
  | 'url'
  | 'paramKey'
  | 'paramValue'
  | 'paramDesc'
  | 'pathParamValue'
  | 'headerKey'
  | 'headerValue'
  | 'headerDesc'
  | 'bodyRaw'
  | 'bodyFormKey'
  | 'bodyFormValue'
  | 'bodyUrlKey'
  | 'bodyUrlValue'
  | 'bodyGraphqlQuery'
  | 'bodyGraphqlVars'
  | 'preRequestScript'
  | 'testScript';

export type RequestSubtab = 'params' | 'authorization' | 'headers' | 'body' | 'prerequest' | 'tests';

export interface FindMatch {
  id: string;
  requestId: string;
  requestName: string;
  field: FindMatchField;
  fieldLabel: string;
  subTab: RequestSubtab | null;
  rowIndex?: number;
  start: number;
  end: number;
  matchText: string;
  preview: string;
  previewBefore: string;
  previewMatch: string;
  previewAfter: string;
}

export interface FindOptions {
  caseSensitive?: boolean;
  useRegex?: boolean;
}

export function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const platform = navigator.platform || navigator.userAgent || '';
  return /Mac|iPod|iPhone|iPad/i.test(platform);
}

export function isPrimaryShortcutModifier(e: { ctrlKey: boolean; metaKey: boolean; altKey?: boolean }): boolean {
  if (e.altKey) return false;
  return isMacPlatform() ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
}

function buildSearchRegex(query: string, options: FindOptions): RegExp | null {
  if (!query) return null;
  const flags = options.caseSensitive ? 'g' : 'gi';
  try {
    const pattern = options.useRegex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(pattern, flags);
  } catch {
    return null;
  }
}

function makePreviewParts(text: string, start: number, end: number) {
  const ctx = 28;
  const from = Math.max(0, start - ctx);
  const to = Math.min(text.length, end + ctx);
  const prefix = from > 0 ? '…' : '';
  const suffix = to < text.length ? '…' : '';
  const previewBefore = `${prefix}${text.slice(from, start).replace(/\s+/g, ' ')}`;
  const previewMatch = text.slice(start, end).replace(/\s+/g, ' ');
  const previewAfter = `${text.slice(end, to).replace(/\s+/g, ' ')}${suffix}`;
  return {
    preview: `${previewBefore}${previewMatch}${previewAfter}`,
    previewBefore,
    previewMatch,
    previewAfter,
  };
}

function collectStringMatches(
  text: string | undefined,
  regex: RegExp,
  meta: Omit<
    FindMatch,
    'id' | 'start' | 'end' | 'matchText' | 'preview' | 'previewBefore' | 'previewMatch' | 'previewAfter'
  >
): FindMatch[] {
  if (!text) return [];
  const results: FindMatch[] = [];
  regex.lastIndex = 0;
  let m: RegExpExecArray | null;
  let occ = 0;
  while ((m = regex.exec(text)) !== null) {
    if (m[0].length === 0) {
      regex.lastIndex += 1;
      continue;
    }
    const start = m.index;
    const end = start + m[0].length;
    results.push({
      ...meta,
      id: `${meta.requestId}:${meta.field}:${meta.rowIndex ?? -1}:${occ++}:${start}`,
      start,
      end,
      matchText: m[0],
      ...makePreviewParts(text, start, end),
    });
  }
  return results;
}

function getEffectiveBodyText(req: ApiRequestItem): string {
  return req.body?.raw ?? req.body?.json ?? req.bodyContent ?? '';
}

function getBodyRawLabel(req: ApiRequestItem): string {
  const bType = req.body?.type || req.bodyType || 'none';
  if (bType === 'json' || req.body?.rawType === 'json') return 'Body (JSON)';
  if (bType === 'xml' || req.body?.rawType === 'xml') return 'Body (XML)';
  return 'Body (Raw)';
}

export function findMatchesInRequest(
  req: ApiRequestItem,
  query: string,
  options: FindOptions = {}
): FindMatch[] {
  const regex = buildSearchRegex(query, options);
  if (!regex) return [];

  const matches: FindMatch[] = [];
  const base = { requestId: req.id, requestName: req.name || 'Untitled Request' };

  // 1. URL
  matches.push(
    ...collectStringMatches(req.url, regex, {
      ...base,
      field: 'url',
      fieldLabel: 'URL',
      subTab: null,
    })
  );

  // 2. Query Params
  (req.params || []).forEach((p, idx) => {
    matches.push(
      ...collectStringMatches(p.key, regex, {
        ...base,
        field: 'paramKey',
        fieldLabel: 'Param Key',
        subTab: 'params',
        rowIndex: idx,
      }),
      ...collectStringMatches(p.value, regex, {
        ...base,
        field: 'paramValue',
        fieldLabel: `Param (${p.key || `#${idx + 1}`})`,
        subTab: 'params',
        rowIndex: idx,
      }),
      ...collectStringMatches(p.description, regex, {
        ...base,
        field: 'paramDesc',
        fieldLabel: 'Param Desc',
        subTab: 'params',
        rowIndex: idx,
      })
    );
  });

  // 3. Path Params
  (req.pathParams || []).forEach((pp, idx) => {
    matches.push(
      ...collectStringMatches(pp.value, regex, {
        ...base,
        field: 'pathParamValue',
        fieldLabel: `Path Var (:${pp.key})`,
        subTab: 'params',
        rowIndex: idx,
      })
    );
  });

  // 4. Headers
  (req.headers || []).forEach((h, idx) => {
    matches.push(
      ...collectStringMatches(h.key, regex, {
        ...base,
        field: 'headerKey',
        fieldLabel: 'Header Key',
        subTab: 'headers',
        rowIndex: idx,
      }),
      ...collectStringMatches(h.value, regex, {
        ...base,
        field: 'headerValue',
        fieldLabel: `Header (${h.key || `#${idx + 1}`})`,
        subTab: 'headers',
        rowIndex: idx,
      }),
      ...collectStringMatches(h.description, regex, {
        ...base,
        field: 'headerDesc',
        fieldLabel: 'Header Desc',
        subTab: 'headers',
        rowIndex: idx,
      })
    );
  });

  // 5. Body
  const bType = req.body?.type || req.bodyType || 'none';
  if (bType === 'json' || bType === 'raw' || bType === 'xml') {
    matches.push(
      ...collectStringMatches(getEffectiveBodyText(req), regex, {
        ...base,
        field: 'bodyRaw',
        fieldLabel: getBodyRawLabel(req),
        subTab: 'body',
      })
    );
  } else if (bType === 'form-data') {
    (req.body?.formData || []).forEach((f, idx) => {
      matches.push(
        ...collectStringMatches(f.key, regex, {
          ...base,
          field: 'bodyFormKey',
          fieldLabel: 'Form Key',
          subTab: 'body',
          rowIndex: idx,
        }),
        ...collectStringMatches(f.value, regex, {
          ...base,
          field: 'bodyFormValue',
          fieldLabel: `Form (${f.key || `#${idx + 1}`})`,
          subTab: 'body',
          rowIndex: idx,
        })
      );
    });
  } else if (bType === 'x-www-form-urlencoded') {
    const list = req.body?.urlencoded || req.body?.urlEncoded || [];
    list.forEach((u, idx) => {
      matches.push(
        ...collectStringMatches(u.key, regex, {
          ...base,
          field: 'bodyUrlKey',
          fieldLabel: 'Form Key',
          subTab: 'body',
          rowIndex: idx,
        }),
        ...collectStringMatches(u.value, regex, {
          ...base,
          field: 'bodyUrlValue',
          fieldLabel: `Form (${u.key || `#${idx + 1}`})`,
          subTab: 'body',
          rowIndex: idx,
        })
      );
    });
  } else if (bType === 'graphql') {
    const q = req.body?.graphql?.query ?? req.body?.graphqlQuery ?? '';
    const v = req.body?.graphql?.variables ?? req.body?.graphqlVariables ?? '';
    matches.push(
      ...collectStringMatches(q, regex, {
        ...base,
        field: 'bodyGraphqlQuery',
        fieldLabel: 'GraphQL Query',
        subTab: 'body',
      }),
      ...collectStringMatches(v, regex, {
        ...base,
        field: 'bodyGraphqlVars',
        fieldLabel: 'GraphQL Variables',
        subTab: 'body',
      })
    );
  }

  // 6. Scripts
  matches.push(
    ...collectStringMatches(req.preRequestScript, regex, {
      ...base,
      field: 'preRequestScript',
      fieldLabel: 'Pre-request Script',
      subTab: 'prerequest',
    }),
    ...collectStringMatches(req.testScript, regex, {
      ...base,
      field: 'testScript',
      fieldLabel: 'Test Script',
      subTab: 'tests',
    })
  );

  return matches;
}

function replaceSlice(text: string, start: number, end: number, replacement: string): string {
  return text.slice(0, start) + replacement + text.slice(end);
}

function updateKvRow(
  list: KeyValuePair[] | undefined,
  index: number | undefined,
  key: 'key' | 'value' | 'description',
  updater: (cur: string) => string
): KeyValuePair[] {
  const arr = [...(list || [])];
  if (index === undefined || index < 0 || index >= arr.length) return arr;
  arr[index] = { ...arr[index], [key]: updater(arr[index][key] || '') };
  return arr;
}

function updateRawBody(req: ApiRequestItem, nextText: string): Partial<ApiRequestItem> {
  const bType = req.body?.type || req.bodyType || 'raw';
  const isJson = bType === 'json' || req.body?.rawType === 'json';
  const nextBody: BodyConfig = {
    ...(req.body || { type: bType }),
    raw: nextText,
    ...(isJson ? { json: nextText } : {}),
  };
  return {
    body: nextBody,
    bodyType: nextBody.type,
    bodyContent: nextText,
  };
}

export function replaceMatchInRequest(
  req: ApiRequestItem,
  match: FindMatch,
  replacement: string
): ApiRequestItem {
  const applySlice = (text: string | undefined) =>
    replaceSlice(text || '', match.start, match.end, replacement);

  switch (match.field) {
    case 'url':
      return { ...req, url: applySlice(req.url) };
    case 'paramKey':
      return { ...req, params: updateKvRow(req.params, match.rowIndex, 'key', applySlice) };
    case 'paramValue':
      return { ...req, params: updateKvRow(req.params, match.rowIndex, 'value', applySlice) };
    case 'paramDesc':
      return { ...req, params: updateKvRow(req.params, match.rowIndex, 'description', applySlice) };
    case 'pathParamValue':
      return { ...req, pathParams: updateKvRow(req.pathParams, match.rowIndex, 'value', applySlice) };
    case 'headerKey':
      return { ...req, headers: updateKvRow(req.headers, match.rowIndex, 'key', applySlice) };
    case 'headerValue':
      return { ...req, headers: updateKvRow(req.headers, match.rowIndex, 'value', applySlice) };
    case 'headerDesc':
      return { ...req, headers: updateKvRow(req.headers, match.rowIndex, 'description', applySlice) };
    case 'bodyRaw':
      return { ...req, ...updateRawBody(req, applySlice(getEffectiveBodyText(req))) };
    case 'bodyFormKey':
      return {
        ...req,
        body: {
          ...(req.body || { type: 'form-data' }),
          formData: updateKvRow(req.body?.formData, match.rowIndex, 'key', applySlice),
        },
      };
    case 'bodyFormValue':
      return {
        ...req,
        body: {
          ...(req.body || { type: 'form-data' }),
          formData: updateKvRow(req.body?.formData, match.rowIndex, 'value', applySlice),
        },
      };
    case 'bodyUrlKey': {
      const updated = updateKvRow(req.body?.urlencoded || req.body?.urlEncoded, match.rowIndex, 'key', applySlice);
      return {
        ...req,
        body: { ...(req.body || { type: 'x-www-form-urlencoded' }), urlencoded: updated, urlEncoded: updated },
      };
    }
    case 'bodyUrlValue': {
      const updated = updateKvRow(req.body?.urlencoded || req.body?.urlEncoded, match.rowIndex, 'value', applySlice);
      return {
        ...req,
        body: { ...(req.body || { type: 'x-www-form-urlencoded' }), urlencoded: updated, urlEncoded: updated },
      };
    }
    case 'bodyGraphqlQuery': {
      const nextQ = applySlice(req.body?.graphql?.query ?? req.body?.graphqlQuery);
      const vars = req.body?.graphql?.variables ?? req.body?.graphqlVariables ?? '';
      return {
        ...req,
        body: {
          ...(req.body || { type: 'graphql' }),
          graphqlQuery: nextQ,
          graphql: { query: nextQ, variables: vars },
        },
      };
    }
    case 'bodyGraphqlVars': {
      const q = req.body?.graphql?.query ?? req.body?.graphqlQuery ?? '';
      const nextV = applySlice(req.body?.graphql?.variables ?? req.body?.graphqlVariables);
      return {
        ...req,
        body: {
          ...(req.body || { type: 'graphql' }),
          graphqlVariables: nextV,
          graphql: { query: q, variables: nextV },
        },
      };
    }
    case 'preRequestScript':
      return { ...req, preRequestScript: applySlice(req.preRequestScript) };
    case 'testScript':
      return { ...req, testScript: applySlice(req.testScript) };
    default:
      return req;
  }
}

export function replaceAllInRequest(
  req: ApiRequestItem,
  query: string,
  replacement: string,
  options: FindOptions = {}
): { updated: ApiRequestItem; count: number } {
  const regex = buildSearchRegex(query, options);
  if (!regex) return { updated: req, count: 0 };

  let count = 0;
  const replaceStr = (text: string | undefined): string => {
    if (!text) return text || '';
    regex.lastIndex = 0;
    const matches = text.match(regex);
    if (!matches || matches.length === 0) return text;
    count += matches.length;
    regex.lastIndex = 0;
    return text.replace(regex, replacement);
  };

  const replaceKv = (list: KeyValuePair[] | undefined, fields: ('key' | 'value' | 'description')[]) =>
    (list || []).map((item) => {
      const next = { ...item };
      for (const f of fields) {
        if (next[f]) next[f] = replaceStr(next[f]);
      }
      return next;
    });

  let updated: ApiRequestItem = {
    ...req,
    url: replaceStr(req.url),
    params: replaceKv(req.params, ['key', 'value', 'description']),
    pathParams: replaceKv(req.pathParams, ['value']),
    headers: replaceKv(req.headers, ['key', 'value', 'description']),
    preRequestScript: req.preRequestScript ? replaceStr(req.preRequestScript) : req.preRequestScript,
    testScript: req.testScript ? replaceStr(req.testScript) : req.testScript,
  };

  const bType = req.body?.type || req.bodyType || 'none';
  if (bType === 'json' || bType === 'raw' || bType === 'xml') {
    const rawText = getEffectiveBodyText(req);
    const nextText = replaceStr(rawText);
    updated = { ...updated, ...updateRawBody(updated, nextText) };
  } else if (bType === 'form-data' && req.body?.formData) {
    updated = {
      ...updated,
      body: { ...req.body, formData: replaceKv(req.body.formData, ['key', 'value']) },
    };
  } else if (bType === 'x-www-form-urlencoded') {
    const list = req.body?.urlencoded || req.body?.urlEncoded;
    if (list) {
      const nextList = replaceKv(list, ['key', 'value']);
      updated = {
        ...updated,
        body: { ...(req.body || { type: 'x-www-form-urlencoded' }), urlencoded: nextList, urlEncoded: nextList },
      };
    }
  } else if (bType === 'graphql' && req.body) {
    const nextQ = replaceStr(req.body.graphql?.query ?? req.body.graphqlQuery);
    const nextV = replaceStr(req.body.graphql?.variables ?? req.body.graphqlVariables);
    updated = {
      ...updated,
      body: {
        ...req.body,
        graphqlQuery: nextQ,
        graphqlVariables: nextV,
        graphql: { query: nextQ, variables: nextV },
      },
    };
  }

  return { updated, count };
}

export function replaceSelectedMatchesInRequest(
  req: ApiRequestItem,
  selectedMatches: FindMatch[],
  replacement: string
): { updated: ApiRequestItem; count: number } {
  const reqMatches = selectedMatches.filter((m) => m.requestId === req.id);
  if (reqMatches.length === 0) return { updated: req, count: 0 };

  // Sort descending by start offset so replacing from end to start preserves earlier indices
  const sorted = [...reqMatches].sort((a, b) => b.start - a.start);
  let updated = req;
  for (const match of sorted) {
    updated = replaceMatchInRequest(updated, match, replacement);
  }
  return { updated, count: sorted.length };
}
