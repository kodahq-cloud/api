import {
  ApiFolder,
  ApiRequestItem,
  AuthConfig,
  AuthType,
  BodyConfig,
  BodyType,
  Environment,
  HttpMethod,
  KeyValuePair,
  RequestProtocol,
} from '../types/request';
import { generateUUID } from './uuid';

const VALID_METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'QUERY', 'DELETE', 'HEAD', 'OPTIONS'];

export function parseInsomniaExport(
  data: any,
  projectId: string
): {
  projectName: string;
  folders: ApiFolder[];
  requests: ApiRequestItem[];
  environments: Environment[];
} {
  const resources: any[] = data?.resources;
  if (!Array.isArray(resources)) {
    throw new Error('Invalid Insomnia export: missing resources array.');
  }

  const workspace = resources.find((r) => r._type === 'workspace');
  const projectName = workspace?.name || 'Insomnia Import';

  const groupIdMap = new Map<string, string>();
  const folders: ApiFolder[] = [];
  const rawGroups = resources.filter((r) => r._type === 'request_group');
  for (const g of rawGroups) {
    groupIdMap.set(g._id, generateUUID());
  }

  rawGroups.forEach((g, idx) => {
    const mappedId = groupIdMap.get(g._id)!;
    const parentMapped = g.parentId && groupIdMap.has(g.parentId) ? groupIdMap.get(g.parentId) : undefined;
    folders.push({
      id: mappedId,
      name: g.name || 'Folder',
      project_id: projectId,
      parentId: parentMapped,
      sort: typeof g.metaSortKey === 'number' ? idx : idx,
    });
  });

  const rawRequests = resources.filter((r) => r._type === 'request');
  const requests: ApiRequestItem[] = rawRequests.map((r, idx) => {
    const rawMethod = String(r.method || 'GET').toUpperCase();
    const method: HttpMethod = VALID_METHODS.includes(rawMethod as HttpMethod) ? (rawMethod as HttpMethod) : 'GET';
    const folderId = r.parentId && groupIdMap.has(r.parentId) ? groupIdMap.get(r.parentId) : undefined;

    const params: KeyValuePair[] = Array.isArray(r.parameters)
      ? r.parameters.map((p: any) => ({
          id: generateUUID(),
          key: String(p.name || ''),
          value: String(p.value || ''),
          enabled: p.disabled !== true,
        }))
      : [];

    const headers: KeyValuePair[] = Array.isArray(r.headers)
      ? r.headers.map((h: any) => ({
          id: generateUUID(),
          key: String(h.name || ''),
          value: String(h.value || ''),
          enabled: h.disabled !== true,
        }))
      : [];

    let authType: AuthType = 'none';
    const auth: AuthConfig = { type: 'none' };
    if (r.authentication?.type === 'bearer') {
      authType = 'bearer';
      auth.type = 'bearer';
      auth.bearer = { token: r.authentication.token || '' };
    } else if (r.authentication?.type === 'basic') {
      authType = 'basic';
      auth.type = 'basic';
      auth.basic = {
        username: r.authentication.username || '',
        password: r.authentication.password || '',
      };
    } else if (r.authentication?.type === 'apikey') {
      authType = 'apikey';
      auth.type = 'apikey';
      auth.apiKey = r.authentication.key || '';
      auth.apiValue = r.authentication.value || '';
      auth.addTo = r.authentication.addTo === 'queryParams' ? 'query' : 'header';
    }

    let protocol: RequestProtocol = 'rest';
    let bodyType: BodyType = 'none';
    let bodyContent = '';
    const bodyConfig: BodyConfig = { type: 'none' };

    const b = r.body;
    if (b) {
      const mime = String(b.mimeType || '').toLowerCase();
      if (mime.includes('graphql')) {
        protocol = 'graphql';
        bodyType = 'graphql';
        bodyConfig.type = 'graphql';
        try {
          const parsedGql = JSON.parse(b.text || '{}');
          bodyConfig.graphql = {
            query: parsedGql.query || '',
            variables: parsedGql.variables ? JSON.stringify(parsedGql.variables, null, 2) : '',
          };
        } catch {
          bodyConfig.graphql = { query: b.text || '', variables: '' };
        }
      } else if (mime.includes('x-www-form-urlencoded') && Array.isArray(b.params)) {
        bodyType = 'x-www-form-urlencoded';
        bodyConfig.type = 'x-www-form-urlencoded';
        bodyConfig.urlEncoded = b.params.map((p: any) => ({
          id: generateUUID(),
          key: String(p.name || ''),
          value: String(p.value || ''),
          enabled: p.disabled !== true,
        }));
      } else if (mime.includes('multipart/form-data') && Array.isArray(b.params)) {
        bodyType = 'form-data';
        bodyConfig.type = 'form-data';
        bodyConfig.formData = b.params.map((p: any) => ({
          id: generateUUID(),
          key: String(p.name || ''),
          value: String(p.value || ''),
          enabled: p.disabled !== true,
        }));
      } else if (typeof b.text === 'string' && b.text.length > 0) {
        bodyContent = b.text;
        if (mime.includes('json')) {
          bodyType = 'json';
          bodyConfig.type = 'json';
          bodyConfig.json = b.text;
        } else if (mime.includes('xml')) {
          bodyType = 'xml';
          bodyConfig.type = 'xml';
          bodyConfig.raw = b.text;
        } else {
          bodyType = 'raw';
          bodyConfig.type = 'raw';
          bodyConfig.raw = b.text;
        }
      }
    }

    return {
      id: generateUUID(),
      name: r.name || r.url || 'Untitled Request',
      project_id: projectId,
      protocol,
      type: protocol,
      method,
      url: String(r.url || ''),
      folderId,
      folder_id: folderId,
      params: params.length > 0 ? params : [{ id: generateUUID(), key: '', value: '', enabled: true }],
      headers: headers.length > 0 ? headers : [{ id: generateUUID(), key: '', value: '', enabled: true }],
      authType,
      auth,
      bodyType,
      bodyContent,
      body: bodyConfig,
      sort: idx,
    };
  });

  const rawEnvs = resources.filter((r) => r._type === 'environment' && r.data && typeof r.data === 'object');
  const environments: Environment[] = rawEnvs.map((e) => ({
    id: generateUUID(),
    name: e.name || 'Insomnia Environment',
    color: '#3b82f6',
    project_id: projectId,
    variables: Object.entries(e.data).map(([key, value]) => ({
      id: generateUUID(),
      key,
      value: typeof value === 'string' ? value : JSON.stringify(value),
      enabled: true,
    })),
  }));

  return {
    projectName,
    folders,
    requests,
    environments,
  };
}
