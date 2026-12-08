import { ApiFolder, ApiRequestItem, BodyConfig, BodyType, HttpMethod, KeyValuePair } from '../types/request';
import { generateUUID } from './uuid';

const VALID_METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'QUERY', 'DELETE', 'HEAD', 'OPTIONS'];

export function parseHarArchive(
  data: any,
  projectId: string
): {
  projectName: string;
  folders: ApiFolder[];
  requests: ApiRequestItem[];
} {
  const entries = data?.log?.entries;
  if (!Array.isArray(entries)) {
    throw new Error('Invalid HAR file: missing log.entries array.');
  }

  const folderId = generateUUID();
  const folderName = data?.log?.pages?.[0]?.title || 'HAR Import';
  const folders: ApiFolder[] = [
    {
      id: folderId,
      name: folderName,
      project_id: projectId,
      sort: 0,
    },
  ];

  const requests: ApiRequestItem[] = entries.map((entry: any, idx: number) => {
    const req = entry?.request || {};
    const rawMethod = String(req.method || 'GET').toUpperCase();
    const method: HttpMethod = VALID_METHODS.includes(rawMethod as HttpMethod) ? (rawMethod as HttpMethod) : 'GET';
    const rawUrl = String(req.url || '');

    let parsedPath = rawUrl;
    try {
      const u = new URL(rawUrl);
      parsedPath = u.pathname || '/';
    } catch {
      // keep rawUrl
    }

    const params: KeyValuePair[] = Array.isArray(req.queryString)
      ? req.queryString.map((q: any) => ({
          id: generateUUID(),
          key: String(q.name || ''),
          value: String(q.value || ''),
          enabled: true,
        }))
      : [];

    const headers: KeyValuePair[] = Array.isArray(req.headers)
      ? req.headers
          .filter((h: any) => h.name && !String(h.name).startsWith(':'))
          .map((h: any) => ({
            id: generateUUID(),
            key: String(h.name),
            value: String(h.value || ''),
            enabled: true,
          }))
      : [];

    let bodyType: BodyType = 'none';
    let bodyContent = '';
    const bodyConfig: BodyConfig = { type: 'none' };

    const postData = req.postData;
    if (postData) {
      const mime = String(postData.mimeType || '').toLowerCase();
      if (Array.isArray(postData.params) && postData.params.length > 0 && mime.includes('x-www-form-urlencoded')) {
        bodyType = 'x-www-form-urlencoded';
        bodyConfig.type = 'x-www-form-urlencoded';
        bodyConfig.urlEncoded = postData.params.map((p: any) => ({
          id: generateUUID(),
          key: String(p.name || ''),
          value: String(p.value || ''),
          enabled: true,
        }));
      } else if (typeof postData.text === 'string' && postData.text.length > 0) {
        bodyContent = postData.text;
        if (mime.includes('json')) {
          bodyType = 'json';
          bodyConfig.type = 'json';
          bodyConfig.json = postData.text;
        } else if (mime.includes('xml')) {
          bodyType = 'xml';
          bodyConfig.type = 'xml';
          bodyConfig.raw = postData.text;
        } else {
          bodyType = 'raw';
          bodyConfig.type = 'raw';
          bodyConfig.raw = postData.text;
        }
      }
    }

    return {
      id: generateUUID(),
      name: `${method} ${parsedPath}`,
      project_id: projectId,
      protocol: 'rest',
      type: 'rest',
      method,
      url: rawUrl,
      folderId,
      folder_id: folderId,
      params: params.length > 0 ? params : [{ id: generateUUID(), key: '', value: '', enabled: true }],
      headers: headers.length > 0 ? headers : [{ id: generateUUID(), key: '', value: '', enabled: true }],
      authType: 'none',
      auth: { type: 'none' },
      bodyType,
      bodyContent,
      body: bodyConfig,
      sort: idx,
    };
  });

  return {
    projectName: folderName,
    folders,
    requests,
  };
}
