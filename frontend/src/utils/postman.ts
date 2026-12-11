import { ApiFolder, ApiRequestItem, Environment, HttpMethod, KeyValuePair, RequestProtocol } from '../types/request';
import { generateUUID } from './uuid';
import { toKaScript, toPostmanScript } from './scriptPrefix';
import { syncPathParamsWithUrl } from './pathVariables';
import { syncUrlWithQueryParams, syncQueryParamsWithUrl } from './queryParams';
import { parseOpenApi } from './openapi';
import { parseHarArchive } from './har';
import { parseInsomniaExport } from './insomnia';
import { isBruContent, parseBruRequest, isGitYamlCollection, parseGitYamlCollection } from './bruno';

export interface PostmanEvent {
  listen: 'prerequest' | 'test' | string;
  script?: {
    id?: string;
    type?: string;
    exec?: string | string[];
  };
}

// Postman Collection v2.1 Types
export interface PostmanHeader {
  key: string;
  value: string;
  disabled?: boolean;
  description?: string;
}

export interface PostmanQueryParam {
  key: string;
  value: string;
  disabled?: boolean;
  description?: string;
}

export interface PostmanUrl {
  raw?: string;
  protocol?: string;
  host?: string[];
  path?: string[];
  query?: PostmanQueryParam[];
  variable?: Array<{ key: string; value: string }>;
}

export interface PostmanAuth {
  type: string;
  bearer?: Array<{ key: string; value: any; type?: string }>;
  basic?: Array<{ key: string; value: any; type?: string }>;
  apikey?: Array<{ key: string; value: any; type?: string }>;
}

export interface PostmanBody {
  mode?: 'raw' | 'urlencoded' | 'formdata' | 'file' | 'graphql';
  raw?: string;
  urlencoded?: Array<{ key: string; value: string; disabled?: boolean }>;
  formdata?: Array<{ key: string; value: string; type?: string; disabled?: boolean }>;
  graphql?: { query: string; variables?: string };
  options?: {
    raw?: {
      language?: string;
    };
  };
}

export interface PostmanRequest {
  method?: string;
  header?: PostmanHeader[];
  url?: string | PostmanUrl;
  description?: string;
  auth?: PostmanAuth;
  body?: PostmanBody;
}

export interface PostmanItem {
  name: string;
  _postman_id?: string;
  id?: string;
  item?: PostmanItem[]; // Subfolders or requests
  request?: PostmanRequest;
  event?: PostmanEvent[];
  description?: string;
}

export interface PostmanCollectionV21 {
  info: {
    _postman_id?: string;
    name: string;
    description?: string;
    schema: string;
  };
  item: PostmanItem[];
  variable?: Array<{ key: string; value: string }>;
}

/**
 * Parse Postman Collection JSON (v2.0 or v2.1) into Koda API Folders and Requests
 */
export function parsePostmanCollection(
  jsonContent: string | object,
  projectId: string
): { projectName: string; folders: ApiFolder[]; requests: ApiRequestItem[]; environment?: Environment } {
  let data: any;
  if (typeof jsonContent === 'string') {
    data = JSON.parse(jsonContent);
  } else {
    data = jsonContent;
  }

  if (!data || !data.info || !Array.isArray(data.item)) {
    throw new Error('Invalid Postman Collection format. Missing "info" or "item" array.');
  }

  const projectName = data.info?.name || 'Imported Collection';
  const folders: ApiFolder[] = [];
  const requests: ApiRequestItem[] = [];

  let environment: Environment | undefined = undefined;
  if (Array.isArray(data.variable) && data.variable.length > 0) {
    environment = {
      id: generateUUID(),
      project_id: projectId,
      name: `${projectName} (Vars)`,
      color: '#10b981',
      variables: data.variable.map((v: any) => ({
        id: generateUUID(),
        key: v.key || '',
        value: v.value !== undefined ? String(v.value) : '',
        description: v.description || '',
        enabled: v.disabled !== true,
      })),
    };
  }

  let folderSortCounter = 0;
  let requestSortCounter = 0;

  function traverseItems(items: PostmanItem[], parentFolderId?: string) {
    for (const item of items) {
      if (item.item && Array.isArray(item.item)) {
        // This is a folder
        const folderId = generateUUID();
        const folder: ApiFolder = {
          id: folderId,
          name: item.name || 'Untitled Folder',
          project_id: projectId,
          parentId: parentFolderId,
          sort: folderSortCounter++,
        };
        folders.push(folder);

        // Recursively traverse children inside this folder
        traverseItems(item.item, folderId);
      } else if (item.request) {
        // This is a request
        const req = parsePostmanRequest(item, projectId, parentFolderId, requestSortCounter++);
        requests.push(req);
      }
    }
  }

  traverseItems(data.item);

  return { projectName, folders, requests, environment };
}

/**
 * Parse Koda API Backup JSON (.koda.json) into Koda API Folders and Requests
 */
export function parseKodaCollection(
  jsonContent: string | object,
  projectId: string
): { projectName: string; folders: ApiFolder[]; requests: ApiRequestItem[]; environments: Environment[] } {
  let data: any;
  if (typeof jsonContent === 'string') {
    data = JSON.parse(jsonContent);
  } else {
    data = jsonContent;
  }

  if (!data || (!Array.isArray(data.folders) && !Array.isArray(data.requests))) {
    throw new Error('Invalid Koda API Collection format. Missing "folders" or "requests" array.');
  }

  const projectName = data.project?.name || data.projectName || 'Imported Koda API Collection';
  const folderIdMap = new Map<string, string>();

  // Clone folders with new UUIDs to prevent collisions
  const folders: ApiFolder[] = (data.folders || []).map((f: any, idx: number) => {
    const newId = generateUUID();
    folderIdMap.set(f.id, newId);
    return {
      ...f,
      id: newId,
      project_id: projectId,
      sort: f.sort ?? idx,
    };
  });

  // Remap parentId / parent_id
  for (const f of folders) {
    const oldParentId = f.parentId || (f as any).parent_id;
    if (oldParentId && folderIdMap.has(oldParentId)) {
      f.parentId = folderIdMap.get(oldParentId);
      (f as any).parent_id = f.parentId;
    } else {
      f.parentId = undefined;
      (f as any).parent_id = '';
    }
  }

  // Clone requests with new UUIDs and remapped folder_id
  const requests: ApiRequestItem[] = (data.requests || []).map((r: any, idx: number) => {
    const newId = generateUUID();
    const oldFolderId = r.folder_id || r.folderId;
    const remappedFolderId = oldFolderId && folderIdMap.has(oldFolderId) ? folderIdMap.get(oldFolderId) : undefined;
    return {
      ...r,
      id: newId,
      project_id: projectId,
      folder_id: remappedFolderId,
      folderId: remappedFolderId,
      sort: r.sort ?? idx,
      isDraft: false,
    };
  });

  // Clone environments with new UUIDs to prevent collisions
  const environments: Environment[] = Array.isArray(data.environments)
    ? data.environments.map((env: any) => ({
        id: generateUUID(),
        project_id: projectId,
        name: env.name || 'Imported Environment',
        color: env.color || '#3b82f6',
        variables: (env.variables || env.values || []).map((v: any) => ({
          id: generateUUID(),
          key: v.key || v.name || '',
          value: v.value !== undefined && v.value !== null ? String(v.value) : '',
          enabled: v.enabled !== false,
        })),
      }))
    : [];

  return { projectName, folders, requests, environments };
}

/**
 * Parse a standalone Postman Environment JSON (v2.1) into a Koda Environment.
 */
export function parsePostmanEnvironment(
  jsonContent: string | object,
  projectId: string
): {
  projectName: string;
  folders: ApiFolder[];
  requests: ApiRequestItem[];
  environment: Environment;
  environments: Environment[];
} {
  const data = typeof jsonContent === 'string' ? JSON.parse(jsonContent) : jsonContent;
  const envName = data?.name || 'Imported Environment';
  const variables = Array.isArray(data?.values)
    ? data.values
        .filter((v: any) => v && typeof v.key === 'string' && v.key.trim() !== '')
        .map((v: any) => ({
          id: generateUUID(),
          key: v.key,
          value: v.value !== undefined && v.value !== null ? String(v.value) : '',
          enabled: v.enabled !== false,
        }))
    : [];

  const environment: Environment = {
    id: generateUUID(),
    name: envName,
    color: '#00d85e',
    project_id: projectId,
    variables,
  };

  return {
    projectName: envName,
    folders: [],
    requests: [],
    environment,
    environments: [environment],
  };
}

/**
 * Universal collection parser for Postman (v2.0, v2.1), Koda API (.koda.json), and OpenAPI 3.x / Swagger 2.0
 */
export function parseAnyCollection(
  jsonContent: string | object,
  projectId: string
): {
  format: 'postman' | 'koda' | 'openapi' | 'har' | 'insomnia' | 'bruno' | 'yaml';
  projectName: string;
  folders: ApiFolder[];
  requests: ApiRequestItem[];
  environment?: Environment;
  environments?: Environment[];
} {
  let data: any;
  if (typeof jsonContent === 'string') {
    if (isBruContent(jsonContent)) {
      const req = parseBruRequest(jsonContent, projectId);
      return {
        format: 'bruno',
        projectName: req.name,
        folders: [],
        requests: [req],
        environments: [],
      };
    }
    if (isGitYamlCollection(jsonContent)) {
      const yamlRes = parseGitYamlCollection(jsonContent, projectId);
      return {
        format: 'yaml',
        ...yamlRes,
      };
    }
    try {
      data = JSON.parse(jsonContent);
    } catch {
      // Might be OpenAPI YAML
      const openApiResult = parseOpenApi(jsonContent, projectId);
      return {
        format: 'openapi',
        ...openApiResult,
        environments: openApiResult.environment ? [openApiResult.environment] : [],
      };
    }
  } else {
    data = jsonContent;
  }

  if (!data || typeof data !== 'object') {
    throw new Error('Invalid collection file.');
  }

  // Check if HAR (HTTP Archive 1.2)
  if (data.log && Array.isArray(data.log.entries)) {
    const result = parseHarArchive(data, projectId);
    return {
      format: 'har',
      ...result,
      environments: [],
    };
  }

  // Check if Insomnia v4 export
  if ((data._type === 'export' || data.__export_format) && Array.isArray(data.resources)) {
    const result = parseInsomniaExport(data, projectId);
    return {
      format: 'insomnia',
      ...result,
      environment: result.environments[0],
    };
  }

  // Check if Koda API format
  if (Array.isArray(data.folders) || Array.isArray(data.requests) || (data.version && data.project)) {
    const result = parseKodaCollection(data, projectId);
    return {
      format: 'koda',
      ...result,
      environment: result.environments[0],
    };
  }

  // Check if Postman Environment format
  if (data._postman_variable_scope === 'environment' && Array.isArray(data.values)) {
    const result = parsePostmanEnvironment(data, projectId);
    return {
      format: 'postman',
      ...result,
    };
  }

  // Check if Postman format
  if (data.info && Array.isArray(data.item)) {
    const result = parsePostmanCollection(data, projectId);
    return {
      format: 'postman',
      ...result,
      environments: result.environment ? [result.environment] : [],
    };
  }

  // Check if OpenAPI 3.x or Swagger 2.0 format
  if (data.openapi || data.swagger || data.paths) {
    const result = parseOpenApi(data, projectId);
    return {
      format: 'openapi',
      ...result,
      environments: result.environment ? [result.environment] : [],
    };
  }

  throw new Error('Unrecognized format. Please provide a valid Postman Collection, OpenAPI/Swagger spec, or Koda API JSON file.');
}

function parsePostmanRequest(
  item: PostmanItem,
  projectId: string,
  folderId?: string,
  sort = 0
): ApiRequestItem {
  const req = item.request || {};
  const rawMethod = (req.method || 'GET').toUpperCase();
  const validMethods: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'QUERY', 'DELETE', 'HEAD', 'OPTIONS'];
  const method: HttpMethod = validMethods.includes(rawMethod as HttpMethod) ? (rawMethod as HttpMethod) : 'GET';

  // 1. Extract URL, Query Params & Path Variables
  let url = '';
  const params: KeyValuePair[] = [];

  if (typeof req.url === 'string') {
    url = req.url;
    if (url.includes('?')) {
      const qParams = syncQueryParamsWithUrl(url, []);
      params.push(...qParams);
    }
  } else if (req.url && typeof req.url === 'object') {
    const pUrl = req.url;
    if (pUrl.raw) {
      url = pUrl.raw;
    } else if (pUrl.host && Array.isArray(pUrl.host)) {
      const proto = pUrl.protocol ? `${pUrl.protocol}://` : 'https://';
      const host = pUrl.host.join('.');
      const path = pUrl.path && Array.isArray(pUrl.path) ? '/' + pUrl.path.join('/') : '';
      url = `${proto}${host}${path}`;
    }

    if (Array.isArray(pUrl.query)) {
      pUrl.query.forEach((q) => {
        params.push({
          id: generateUUID(),
          key: q.key || '',
          value: q.value || '',
          description: q.description,
          enabled: q.disabled !== true,
        });
      });
      // Synchronize full URL with query parameters
      url = syncUrlWithQueryParams(url, params);
    } else if (url.includes('?')) {
      const qParams = syncQueryParamsWithUrl(url, []);
      params.push(...qParams);
    }
  }

  // Extract Path Variables from URL and Postman url.variable
  const initialPathVariables: KeyValuePair[] = [];
  if (req.url && typeof req.url === 'object' && Array.isArray(req.url.variable)) {
    req.url.variable.forEach((v: any) => {
      if (v.key) {
        initialPathVariables.push({
          id: generateUUID(),
          key: v.key.startsWith(':') ? v.key.slice(1) : v.key,
          value: v.value || '',
          description: v.description || '',
          enabled: true,
        });
      }
    });
  }
  const pathParams = syncPathParamsWithUrl(url, initialPathVariables);

  // 2. Extract Headers
  const headers: KeyValuePair[] = [];
  if (Array.isArray(req.header)) {
    req.header.forEach((h) => {
      headers.push({
        id: generateUUID(),
        key: h.key || '',
        value: h.value || '',
        description: h.description,
        enabled: h.disabled !== true,
      });
    });
  }

  // 3. Extract Auth
  let authType: 'none' | 'bearer' | 'basic' | 'apikey' | 'oauth2' = 'none';
  let authData: any = {};

  if (req.auth) {
    const aType = req.auth.type?.toLowerCase();
    if (aType === 'bearer' && req.auth.bearer) {
      authType = 'bearer';
      const tokenObj = req.auth.bearer.find((b) => b.key === 'token');
      authData = { bearerToken: tokenObj?.value || '' };
    } else if (aType === 'basic' && req.auth.basic) {
      authType = 'basic';
      const userObj = req.auth.basic.find((b) => b.key === 'username');
      const passObj = req.auth.basic.find((b) => b.key === 'password');
      authData = { username: userObj?.value || '', password: passObj?.value || '' };
    } else if (aType === 'apikey' && req.auth.apikey) {
      authType = 'apikey';
      const keyObj = req.auth.apikey.find((k) => k.key === 'key');
      const valObj = req.auth.apikey.find((k) => k.key === 'value');
      const inObj = req.auth.apikey.find((k) => k.key === 'in');
      authData = {
        apiKeyName: keyObj?.value || '',
        apiKeyValue: valObj?.value || '',
        apiKeyAddTo: inObj?.value === 'query' ? 'query' : 'header',
      };
    }
  }

  // 4. Extract Body
  let bodyType: 'none' | 'json' | 'raw' | 'form-data' | 'x-www-form-urlencoded' | 'graphql' | 'binary' = 'none';
  let bodyContent = '';
  let bodyConfig: any = { type: 'none' };

  if (req.body) {
    const mode = req.body.mode;
    if (mode === 'raw') {
      bodyContent = req.body.raw || '';
      const lang = req.body.options?.raw?.language?.toLowerCase();
      if (lang === 'json' || (bodyContent.trim().startsWith('{') && bodyContent.trim().endsWith('}'))) {
        bodyType = 'json';
        bodyConfig = { type: 'json', raw: bodyContent, json: bodyContent };
      } else {
        bodyType = 'raw';
        bodyConfig = { type: 'raw', raw: bodyContent };
      }
    } else if (mode === 'urlencoded' && Array.isArray(req.body.urlencoded)) {
      bodyType = 'x-www-form-urlencoded';
      const kvList: KeyValuePair[] = req.body.urlencoded.map((u) => ({
        id: generateUUID(),
        key: u.key || '',
        value: u.value || '',
        enabled: u.disabled !== true,
      }));
      bodyConfig = { type: 'x-www-form-urlencoded', urlEncoded: kvList, urlencoded: kvList };
    } else if (mode === 'formdata' && Array.isArray(req.body.formdata)) {
      bodyType = 'form-data';
      const kvList: KeyValuePair[] = req.body.formdata.map((f) => ({
        id: generateUUID(),
        key: f.key || '',
        value: f.value || '',
        enabled: f.disabled !== true,
      }));
      bodyConfig = { type: 'form-data', formData: kvList };
    } else if (mode === 'graphql' && req.body.graphql) {
      bodyType = 'graphql';
      bodyContent = req.body.graphql.query || '';
      bodyConfig = {
        type: 'graphql',
        graphql: {
          query: req.body.graphql.query || '',
          variables: req.body.graphql.variables || '',
        },
      };
    }
  }

  let protocol: RequestProtocol = 'rest';
  if (bodyType === 'graphql' || url.includes('/graphql')) {
    protocol = 'graphql';
  } else if (url.startsWith('ws://') || url.startsWith('wss://')) {
    protocol = 'websocket';
  } else if (url.startsWith('grpc://')) {
    protocol = 'grpc';
  }

  // Extract Pre-request & Test scripts from item.event
  let preRequestScript = '';
  let testScript = '';
  if (Array.isArray(item.event)) {
    for (const ev of item.event) {
      const scriptCode = Array.isArray(ev.script?.exec)
        ? ev.script.exec.join('\n')
        : (ev.script?.exec || '');
      if (ev.listen === 'prerequest') {
        preRequestScript = toKaScript(scriptCode);
      } else if (ev.listen === 'test') {
        testScript = toKaScript(scriptCode);
      }
    }
  }

  const dedupedHeaders = stripRedundantDefaultContentType(headers, bodyType, bodyConfig.rawType);

  return {
    id: generateUUID(),
    name: item.name || 'Untitled Request',
    project_id: projectId,
    protocol,
    type: protocol,
    method,
    url,
    folderId,
    folder_id: folderId,
    params: params.length > 0 ? params : [{ id: generateUUID(), key: '', value: '', enabled: true }],
    pathParams,
    headers: dedupedHeaders.length > 0 ? dedupedHeaders : [{ id: generateUUID(), key: '', value: '', enabled: true }],
    authType,
    authData,
    auth: {
      type: authType,
      bearer: authType === 'bearer' ? { token: authData.bearerToken || '' } : undefined,
      basic: authType === 'basic' ? { username: authData.username || '', password: authData.password || '' } : undefined,
      apiKey: authType === 'apikey' ? { key: authData.apiKeyName || '', value: authData.apiKeyValue || '', addTo: authData.apiKeyAddTo } : undefined,
    },
    bodyType,
    bodyContent,
    body: bodyConfig,
    preRequestScript,
    testScript,
    sort,
  };
}

/**
 * Export Koda API Project (folders & requests) into Postman Collection v2.1.0 JSON format
 */
export function exportToPostmanCollection(
  projectName: string,
  folders: ApiFolder[],
  requests: ApiRequestItem[],
  description?: string
): PostmanCollectionV21 {
  const sortedFolders = [...folders].sort((a, b) => (a.sort || 0) - (b.sort || 0));
  const sortedRequests = [...requests].sort((a, b) => (a.sort || 0) - (b.sort || 0));

  // Build folder hierarchy tree
  const folderMap = new Map<string, PostmanItem>();
  const rootItems: PostmanItem[] = [];

  // Create folder objects
  sortedFolders.forEach((f) => {
    folderMap.set(f.id, {
      name: f.name,
      _postman_id: f.id,
      item: [],
    });
  });

  // Link child folders to parent folders or root
  sortedFolders.forEach((f) => {
    const pItem = folderMap.get(f.id)!;
    const parentId = f.parentId;
    if (parentId && folderMap.has(parentId)) {
      folderMap.get(parentId)!.item!.push(pItem);
    } else {
      rootItems.push(pItem);
    }
  });

  // Convert requests to Postman requests and add to their folders or root
  sortedRequests.forEach((req) => {
    const postmanReqItem = convertToPostmanRequestItem(req);
    const fId = req.folder_id || req.folderId;
    if (fId && folderMap.has(fId)) {
      folderMap.get(fId)!.item!.push(postmanReqItem);
    } else {
      rootItems.push(postmanReqItem);
    }
  });

  return {
    info: {
      _postman_id: generateUUID(),
      name: projectName || 'Koda API Collection',
      description: description || 'Exported from Koda API',
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    item: rootItems,
  };
}

function convertToPostmanRequestItem(req: ApiRequestItem): PostmanItem {
  // Query parameters
  const queryParams: PostmanQueryParam[] = (req.params || [])
    .filter((p) => p.key)
    .map((p) => ({
      key: p.key,
      value: p.value,
      disabled: !p.enabled,
      description: p.description,
    }));

  // Headers
  const postmanHeaders: PostmanHeader[] = (req.headers || [])
    .filter((h) => h.key)
    .map((h) => ({
      key: h.key,
      value: h.value,
      disabled: !h.enabled,
      description: h.description,
    }));

  // URL reconstruction
  const urlObj: PostmanUrl = {
    raw: req.url || '',
    query: queryParams.length > 0 ? queryParams : undefined,
    variable: (req.pathParams || [])
      .filter((p) => p.key)
      .map((p) => ({
        key: p.key.startsWith(':') ? p.key.slice(1) : p.key,
        value: p.value || '',
        description: p.description,
      })),
  };

  // Auth reconstruction
  let auth: PostmanAuth | undefined;
  const aType = req.auth?.type || req.authType;
  if (aType === 'bearer') {
    const token = req.auth?.bearer?.token || req.authData?.bearerToken || '';
    auth = {
      type: 'bearer',
      bearer: [{ key: 'token', value: token, type: 'string' }],
    };
  } else if (aType === 'basic') {
    const username = req.auth?.basic?.username || req.authData?.username || '';
    const password = req.auth?.basic?.password || req.authData?.password || '';
    auth = {
      type: 'basic',
      basic: [
        { key: 'username', value: username, type: 'string' },
        { key: 'password', value: password, type: 'string' },
      ],
    };
  } else if (aType === 'apikey') {
    const key = req.auth?.apiKey?.key || req.authData?.apiKeyName || '';
    const value = req.auth?.apiKey?.value || req.authData?.apiKeyValue || '';
    const inVal = req.auth?.apiKey?.addTo || req.authData?.apiKeyAddTo || 'header';
    auth = {
      type: 'apikey',
      apikey: [
        { key: 'key', value: key, type: 'string' },
        { key: 'value', value: value, type: 'string' },
        { key: 'in', value: inVal, type: 'string' },
      ],
    };
  }

  // Body reconstruction
  let body: PostmanBody | undefined;
  const bType = req.body?.type || req.bodyType;
  if (bType === 'json') {
    const content = req.body?.json || req.body?.raw || req.bodyContent || '';
    body = {
      mode: 'raw',
      raw: content,
      options: { raw: { language: 'json' } },
    };
  } else if (bType === 'raw') {
    const content = req.body?.raw || req.bodyContent || '';
    body = {
      mode: 'raw',
      raw: content,
    };
  } else if (bType === 'x-www-form-urlencoded') {
    const list = req.body?.urlEncoded || req.body?.urlencoded || [];
    body = {
      mode: 'urlencoded',
      urlencoded: list.map((u) => ({
        key: u.key,
        value: u.value,
        disabled: !u.enabled,
      })),
    };
  } else if (bType === 'form-data') {
    const list = req.body?.formData || [];
    body = {
      mode: 'formdata',
      formdata: list.map((f) => ({
        key: f.key,
        value: f.value,
        type: 'text',
        disabled: !f.enabled,
      })),
    };
  } else if (bType === 'graphql') {
    const q = req.body?.graphql?.query || req.body?.graphqlQuery || req.bodyContent || '';
    const v = req.body?.graphql?.variables || req.body?.graphqlVariables || '';
    body = {
      mode: 'graphql',
      graphql: { query: q, variables: v },
    };
  }

  // Scripts (Pre-request & Tests)
  const events: PostmanEvent[] = [];
  if (req.preRequestScript && req.preRequestScript.trim().length > 0) {
    events.push({
      listen: 'prerequest',
      script: {
        type: 'text/javascript',
        exec: toPostmanScript(req.preRequestScript).split('\n'),
      },
    });
  }
  if (req.testScript && req.testScript.trim().length > 0) {
    events.push({
      listen: 'test',
      script: {
        type: 'text/javascript',
        exec: toPostmanScript(req.testScript).split('\n'),
      },
    });
  }

  return {
    name: req.name || 'Request',
    _postman_id: req.id,
    event: events.length > 0 ? events : undefined,
    request: {
      method: req.method || 'GET',
      header: postmanHeaders,
      url: urlObj,
      auth,
      body,
    },
  };
}

function getDefaultContentType(
  bodyType: 'none' | 'json' | 'raw' | 'form-data' | 'x-www-form-urlencoded' | 'graphql' | 'binary',
  rawType?: 'json' | 'text' | 'xml' | 'html' | 'javascript'
): string | null {
  switch (bodyType) {
    case 'json':
    case 'graphql':
      return 'application/json';
    case 'raw': {
      const rt = rawType || 'json';
      if (rt === 'xml') return 'application/xml';
      if (rt === 'html') return 'text/html';
      if (rt === 'javascript') return 'application/javascript';
      if (rt === 'text') return 'text/plain';
      return 'application/json';
    }
    case 'form-data':
      return 'multipart/form-data';
    case 'x-www-form-urlencoded':
      return 'application/x-www-form-urlencoded';
    case 'binary':
      return 'application/octet-stream';
    case 'none':
    default:
      return null;
  }
}

function stripRedundantDefaultContentType(
  headers: KeyValuePair[],
  bodyType: 'none' | 'json' | 'raw' | 'form-data' | 'x-www-form-urlencoded' | 'graphql' | 'binary',
  rawType?: 'json' | 'text' | 'xml' | 'html' | 'javascript'
): KeyValuePair[] {
  const defaultContentType = getDefaultContentType(bodyType, rawType);
  if (!defaultContentType) return headers;

  const normalizedDefault = defaultContentType.toLowerCase();
  return headers.filter((h) => {
    if (h.enabled === false) return true;
    if (h.key.trim().toLowerCase() !== 'content-type') return true;
    return h.value.trim().toLowerCase() !== normalizedDefault;
  });
}

function tokenizeShellCommand(input: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let hasToken = false;
  let i = 0;

  while (i < input.length) {
    const ch = input[i];

    // Whitespace outside quotes separates tokens
    if (/\s/.test(ch)) {
      if (hasToken) {
        tokens.push(current);
        current = '';
        hasToken = false;
      }
      i++;
      continue;
    }

    // Line continuation outside quotes: \<newline>
    if (ch === '\\' && (input[i + 1] === '\n' || (input[i + 1] === '\r' && input[i + 2] === '\n'))) {
      i += input[i + 1] === '\r' ? 3 : 2;
      continue;
    }

    // ANSI-C quoting: $'...'
    if (ch === '$' && input[i + 1] === "'") {
      hasToken = true;
      i += 2;
      while (i < input.length && input[i] !== "'") {
        if (input[i] === '\\' && i + 1 < input.length) {
          const next = input[i + 1];
          if (next === 'n') current += '\n';
          else if (next === 'r') current += '\r';
          else if (next === 't') current += '\t';
          else if (next === "'" || next === '"' || next === '\\') current += next;
          else current += '\\' + next;
          i += 2;
        } else {
          current += input[i];
          i++;
        }
      }
      if (i < input.length && input[i] === "'") i++;
      continue;
    }

    // Single-quoted string: '...' (literal, no escapes)
    if (ch === "'") {
      hasToken = true;
      i++;
      while (i < input.length && input[i] !== "'") {
        current += input[i];
        i++;
      }
      if (i < input.length && input[i] === "'") i++;
      continue;
    }

    // Double-quoted string: "..."
    if (ch === '"') {
      hasToken = true;
      i++;
      while (i < input.length && input[i] !== '"') {
        if (input[i] === '\\' && i + 1 < input.length) {
          const next = input[i + 1];
          if (next === '\n' || (next === '\r' && input[i + 2] === '\n')) {
            i += next === '\r' ? 3 : 2;
            continue;
          }
          if (next === '"' || next === '\\' || next === '$' || next === '`') {
            current += next;
            i += 2;
            continue;
          }
        }
        current += input[i];
        i++;
      }
      if (i < input.length && input[i] === '"') i++;
      continue;
    }

    // Backslash escape outside quotes
    if (ch === '\\' && i + 1 < input.length) {
      hasToken = true;
      current += input[i + 1];
      i += 2;
      continue;
    }

    // Regular unquoted character
    hasToken = true;
    current += ch;
    i++;
  }

  if (hasToken) {
    tokens.push(current);
  }

  return tokens;
}

const CURL_FLAGS_WITH_VALUE = new Set([
  '-A', '--user-agent',
  '-b', '--cookie',
  '-c', '--cookie-jar',
  '-e', '--referer',
  '-o', '--output',
  '-m', '--max-time',
  '--connect-timeout',
  '-w', '--write-out',
  '-x', '--proxy',
  '--resolve',
  '--cacert',
  '--cert',
  '--key',
  '-F', '--form',
]);

/**
 * Parse a cURL command string into an ApiRequestItem
 */
export function parseCurlCommand(curlString: string, projectId: string): ApiRequestItem {
  const trimmed = curlString.trim();

  if (!trimmed.toLowerCase().startsWith('curl')) {
    throw new Error('Input is not a valid cURL command. Must start with "curl".');
  }

  const tokens = tokenizeShellCommand(trimmed);

  let method: HttpMethod = 'GET';
  let rawUrl = '';
  const headers: KeyValuePair[] = [];
  let bodyContent = '';
  let hasBody = false;

  for (let i = 1; i < tokens.length; i++) {
    const token = tokens[i];

    if (token === '-X' || token === '--request') {
      const next = tokens[++i];
      if (next) method = next.toUpperCase() as HttpMethod;
    } else if (token === '--url') {
      const next = tokens[++i];
      if (next) rawUrl = next;
    } else if (token === '-H' || token === '--header') {
      const next = tokens[++i];
      if (next) {
        const colonIdx = next.indexOf(':');
        if (colonIdx > 0) {
          const key = next.substring(0, colonIdx).trim();
          const value = next.substring(colonIdx + 1).trim();
          headers.push({
            id: generateUUID(),
            key,
            value,
            enabled: true,
          });
        }
      }
    } else if (
      token === '-d' ||
      token === '--data' ||
      token === '--data-raw' ||
      token === '--data-binary' ||
      token === '--data-ascii' ||
      token === '--data-urlencode'
    ) {
      const next = tokens[++i];
      if (next !== undefined) {
        bodyContent = hasBody ? `${bodyContent}&${next}` : next;
        hasBody = true;
      }
    } else if (token === '-u' || token === '--user') {
      const next = tokens[++i];
      if (next) {
        const creds = btoa(next);
        headers.push({
          id: generateUUID(),
          key: 'Authorization',
          value: `Basic ${creds}`,
          enabled: true,
        });
      }
    } else if (CURL_FLAGS_WITH_VALUE.has(token)) {
      i++;
    } else if (!token.startsWith('-') && !rawUrl) {
      rawUrl = token;
    }
  }

  if (!rawUrl) {
    throw new Error('No URL found in cURL command');
  }

  if (hasBody && method === 'GET') {
    method = 'POST';
  }

  // Extract query params from URL
  let url = rawUrl;
  const params: KeyValuePair[] = [];
  if (url.includes('?')) {
    const qParams = syncQueryParamsWithUrl(url, []);
    params.push(...qParams);
  }
  const pathParams = syncPathParamsWithUrl(url, []);

  // Extract auth from header if Authorization present
  let authType: 'none' | 'bearer' | 'basic' = 'none';
  let authData: any = {};
  const authHeader = headers.find((h) => h.key.toLowerCase() === 'authorization');
  if (authHeader) {
    const authVal = authHeader.value.trim();
    if (authVal.toLowerCase().startsWith('bearer ')) {
      authType = 'bearer';
      authData = { bearerToken: authVal.substring(7).trim() };
    } else if (authVal.toLowerCase().startsWith('basic ')) {
      authType = 'basic';
      try {
        const decoded = atob(authVal.substring(6).trim());
        const [u, p] = decoded.split(':');
        authData = { username: u || '', password: p || '' };
      } catch {}
    }
  }

  // Determine body type
  let bodyType: 'none' | 'json' | 'raw' = 'none';
  let bodyConfig: any = { type: 'none' };
  if (hasBody) {
    const contentTypeHeader = headers.find((h) => h.key.toLowerCase() === 'content-type')?.value.toLowerCase() || '';
    const isJson = contentTypeHeader.includes('application/json') ||
      (bodyContent.trim().startsWith('{') && bodyContent.trim().endsWith('}')) ||
      (bodyContent.trim().startsWith('[') && bodyContent.trim().endsWith(']'));

    if (isJson) {
      bodyType = 'json';
      bodyConfig = { type: 'json', json: bodyContent, raw: bodyContent };
    } else {
      let rawType: 'json' | 'text' | 'xml' | 'html' | 'javascript' = 'text';
      if (contentTypeHeader.includes('xml')) rawType = 'xml';
      else if (contentTypeHeader.includes('text/html')) rawType = 'html';
      else if (contentTypeHeader.includes('javascript')) rawType = 'javascript';
      bodyType = 'raw';
      bodyConfig = { type: 'raw', raw: bodyContent, rawType };
    }
  }

  const dedupedHeaders = stripRedundantDefaultContentType(headers, bodyType, bodyConfig.rawType);

  let requestName = 'cURL Request';
  try {
    const parsedUrl = new URL(rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`);
    requestName = `${method} ${parsedUrl.pathname || '/'}`;
  } catch {}

  return {
    id: generateUUID(),
    name: requestName,
    project_id: projectId,
    protocol: 'rest',
    type: 'rest',
    method,
    url,
    params: params.length > 0 ? params : [{ id: generateUUID(), key: '', value: '', enabled: true }],
    pathParams,
    headers: dedupedHeaders.length > 0 ? dedupedHeaders : [{ id: generateUUID(), key: '', value: '', enabled: true }],
    authType,
    authData,
    auth: {
      type: authType,
      bearer: authType === 'bearer' ? { token: authData.bearerToken } : undefined,
      basic: authType === 'basic' ? { username: authData.username, password: authData.password } : undefined,
    },
    bodyType,
    bodyContent,
    body: bodyConfig,
    sort: 0,
  };
}

/**
 * Postman Environment v2.1 schema
 */
export interface PostmanEnvironmentValue {
  key: string;
  value: string;
  type: 'default' | 'secret';
  enabled: boolean;
}

export interface PostmanEnvironment {
  id: string;
  name: string;
  values: PostmanEnvironmentValue[];
  _postman_variable_scope: 'environment';
  _postman_exported_at: string;
  _postman_exported_using: string;
}

/**
 * Exports a Koda Environment as a Postman Environment JSON object.
 */
export function exportToPostmanEnvironment(env: Environment): PostmanEnvironment {
  return {
    id: env.id || generateUUID(),
    name: env.name || 'Koda Environment',
    values: (env.variables || []).map((v) => ({
      key: v.key,
      value: v.value,
      type: 'default',
      enabled: v.enabled !== false,
    })),
    _postman_variable_scope: 'environment',
    _postman_exported_at: new Date().toISOString(),
    _postman_exported_using: 'Koda API',
  };
}

/**
 * Trigger client-side JSON file download
 */
export function downloadJsonFile(filename: string, data: object | string): void {
  const content = typeof data === 'string' ? data : JSON.stringify(data, null, 2);
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.json') ? filename : `${filename}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
