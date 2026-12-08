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
} from '../types/request';
import { generateUUID } from './uuid';

const VALID_METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'QUERY', 'DELETE', 'HEAD', 'OPTIONS'];

function extractBlock(text: string, blockName: string): string | null {
  const regex = new RegExp(`^${blockName}\\s*\\{([\\s\\S]*?)^\\}`, 'm');
  const m = text.match(regex);
  return m ? m[1].trim() : null;
}

function parseKeyValueLines(block: string): { key: string; value: string; enabled: boolean }[] {
  return block
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && !l.startsWith('//'))
    .map((line) => {
      const enabled = !line.startsWith('~');
      const clean = enabled ? line : line.slice(1).trim();
      const colonIdx = clean.indexOf(':');
      if (colonIdx === -1) return { key: clean, value: '', enabled };
      return {
        key: clean.slice(0, colonIdx).trim(),
        value: clean.slice(colonIdx + 1).trim(),
        enabled,
      };
    });
}

export function isBruContent(text: string): boolean {
  return /\bmeta\s*\{[\s\S]*?\}/.test(text) && /\b(get|post|put|patch|delete|head|options|query)\s*\{[\s\S]*?\}/i.test(text);
}

export function parseBruRequest(text: string, projectId: string): ApiRequestItem {
  const metaBlock = extractBlock(text, 'meta') || '';
  const metaKv = parseKeyValueLines(metaBlock);
  const name = metaKv.find((x) => x.key === 'name')?.value || 'Bruno Request';

  let method: HttpMethod = 'GET';
  let url = '';
  for (const m of VALID_METHODS) {
    const blk = extractBlock(text, m.toLowerCase());
    if (blk !== null) {
      method = m;
      const kv = parseKeyValueLines(blk);
      url = kv.find((x) => x.key === 'url')?.value || '';
      break;
    }
  }

  const headersBlk = extractBlock(text, 'headers');
  const headers: KeyValuePair[] = headersBlk
    ? parseKeyValueLines(headersBlk).map((h) => ({
        id: generateUUID(),
        key: h.key,
        value: h.value,
        enabled: h.enabled,
      }))
    : [];

  const paramsBlk = extractBlock(text, 'params:query') || extractBlock(text, 'query');
  const params: KeyValuePair[] = paramsBlk
    ? parseKeyValueLines(paramsBlk).map((p) => ({
        id: generateUUID(),
        key: p.key,
        value: p.value,
        enabled: p.enabled,
      }))
    : [];

  let authType: AuthType = 'none';
  const auth: AuthConfig = { type: 'none' };
  const bearerBlk = extractBlock(text, 'auth:bearer');
  const basicBlk = extractBlock(text, 'auth:basic');
  if (bearerBlk !== null) {
    authType = 'bearer';
    auth.type = 'bearer';
    auth.bearer = { token: parseKeyValueLines(bearerBlk).find((x) => x.key === 'token')?.value || '' };
  } else if (basicBlk !== null) {
    authType = 'basic';
    auth.type = 'basic';
    const kv = parseKeyValueLines(basicBlk);
    auth.basic = {
      username: kv.find((x) => x.key === 'username')?.value || '',
      password: kv.find((x) => x.key === 'password')?.value || '',
    };
  }

  let bodyType: BodyType = 'none';
  let bodyContent = '';
  const bodyConfig: BodyConfig = { type: 'none' };
  const jsonBlk = extractBlock(text, 'body:json');
  const textBlk = extractBlock(text, 'body:text') || extractBlock(text, 'body:xml');
  if (jsonBlk !== null) {
    bodyType = 'json';
    bodyContent = jsonBlk;
    bodyConfig.type = 'json';
    bodyConfig.json = jsonBlk;
  } else if (textBlk !== null) {
    bodyType = 'raw';
    bodyContent = textBlk;
    bodyConfig.type = 'raw';
    bodyConfig.raw = textBlk;
  }

  const preScript = extractBlock(text, 'script:pre-request') || '';
  const testScript = extractBlock(text, 'tests') || '';

  return {
    id: generateUUID(),
    name,
    project_id: projectId,
    protocol: 'rest',
    type: 'rest',
    method,
    url,
    params: params.length > 0 ? params : [{ id: generateUUID(), key: '', value: '', enabled: true }],
    headers: headers.length > 0 ? headers : [{ id: generateUUID(), key: '', value: '', enabled: true }],
    authType,
    auth,
    bodyType,
    bodyContent,
    body: bodyConfig,
    preRequestScript: preScript,
    testScript,
    sort: 0,
  };
}

export function isGitYamlCollection(text: string): boolean {
  return /^\s*(koda_yaml|koda_version|collection)\s*:/m.test(text) && /^\s*requests\s*:/m.test(text);
}

export function parseGitYamlCollection(
  text: string,
  projectId: string
): {
  projectName: string;
  folders: ApiFolder[];
  requests: ApiRequestItem[];
  environments: Environment[];
} {
  const lines = text.split(/\r?\n/);
  let projectName = 'YAML Collection';
  const folders: ApiFolder[] = [];
  const requests: ApiRequestItem[] = [];
  const folderByName = new Map<string, string>();

  let section: 'root' | 'folders' | 'requests' | '' = 'root';
  let currentReq: Partial<ApiRequestItem> & { folderName?: string } | null = null;
  let subSection: 'headers' | 'params' | 'body' | '' = '';
  let bodyLines: string[] = [];

  const flushReq = () => {
    if (!currentReq) return;
    if (bodyLines.length > 0) {
      const joined = bodyLines.join('\n').trim();
      currentReq.bodyContent = joined;
      currentReq.bodyType = joined.startsWith('{') || joined.startsWith('[') ? 'json' : 'raw';
      currentReq.body = {
        type: currentReq.bodyType,
        ...(currentReq.bodyType === 'json' ? { json: joined } : { raw: joined }),
      };
    }
    let fId: string | undefined;
    if (currentReq.folderName) {
      fId = folderByName.get(currentReq.folderName);
      if (!fId) {
        fId = generateUUID();
        folderByName.set(currentReq.folderName, fId);
        folders.push({ id: fId, name: currentReq.folderName, project_id: projectId, sort: folders.length });
      }
    }
    requests.push({
      id: generateUUID(),
      name: currentReq.name || 'Untitled Request',
      project_id: projectId,
      protocol: 'rest',
      type: 'rest',
      method: (currentReq.method as HttpMethod) || 'GET',
      url: currentReq.url || '',
      folderId: fId,
      folder_id: fId,
      params:
        currentReq.params && currentReq.params.length > 0
          ? currentReq.params
          : [{ id: generateUUID(), key: '', value: '', enabled: true }],
      headers:
        currentReq.headers && currentReq.headers.length > 0
          ? currentReq.headers
          : [{ id: generateUUID(), key: '', value: '', enabled: true }],
      authType: 'none',
      auth: { type: 'none' },
      bodyType: currentReq.bodyType || 'none',
      bodyContent: currentReq.bodyContent || '',
      body: currentReq.body || { type: 'none' },
      sort: requests.length,
    });
    currentReq = null;
    subSection = '';
    bodyLines = [];
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    if (!rawLine.startsWith(' ') && trimmed.endsWith(':')) {
      flushReq();
      const key = trimmed.slice(0, -1);
      section = key === 'folders' ? 'folders' : key === 'requests' ? 'requests' : '';
      continue;
    }

    if (section === 'root' && !rawLine.startsWith(' ')) {
      const idx = trimmed.indexOf(':');
      if (idx > -1) {
        const k = trimmed.slice(0, idx).trim();
        const v = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
        if ((k === 'collection' || k === 'name') && v) projectName = v;
      }
      continue;
    }

    if (section === 'requests') {
      if (rawLine.startsWith('  - ')) {
        flushReq();
        currentReq = { headers: [], params: [] };
        const rest = rawLine.slice(4).trim();
        const idx = rest.indexOf(':');
        if (idx > -1) {
          const k = rest.slice(0, idx).trim();
          const v = rest.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
          if (k === 'name') currentReq.name = v;
        }
        continue;
      }
      if (!currentReq) continue;

      if (subSection === 'body' && rawLine.startsWith('      ')) {
        bodyLines.push(rawLine.slice(6));
        continue;
      }

      if (rawLine.startsWith('    ') && !rawLine.startsWith('      ')) {
        subSection = '';
        const idx = trimmed.indexOf(':');
        if (idx > -1) {
          const k = trimmed.slice(0, idx).trim();
          const v = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
          if (k === 'name') currentReq.name = v;
          else if (k === 'method') currentReq.method = (v.toUpperCase() as HttpMethod) || 'GET';
          else if (k === 'url') currentReq.url = v;
          else if (k === 'folder') currentReq.folderName = v;
          else if (k === 'headers') subSection = 'headers';
          else if (k === 'params') subSection = 'params';
          else if (k === 'body') subSection = 'body';
        }
        continue;
      }

      if (rawLine.startsWith('      ') && (subSection === 'headers' || subSection === 'params')) {
        const idx = trimmed.indexOf(':');
        if (idx > -1) {
          const k = trimmed.slice(0, idx).trim();
          const v = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
          const pair: KeyValuePair = { id: generateUUID(), key: k, value: v, enabled: true };
          if (subSection === 'headers') currentReq.headers!.push(pair);
          else currentReq.params!.push(pair);
        }
      }
    }
  }
  flushReq();

  return { projectName, folders, requests, environments: [] };
}

function escapeYamlScalar(s: string): string {
  if (/[:#{}[\],&*!|>'"%@`]/.test(s) || s.includes(' ')) {
    return JSON.stringify(s);
  }
  return s;
}

export function exportToGitYaml(
  projectName: string,
  folders: ApiFolder[],
  requests: ApiRequestItem[]
): string {
  const folderMap = new Map(folders.map((f) => [f.id, f.name]));
  const lines: string[] = [
    'koda_yaml: "1.0"',
    `collection: ${escapeYamlScalar(projectName || 'Koda API Collection')}`,
    'requests:',
  ];

  const sorted = [...requests].sort((a, b) => (a.sort || 0) - (b.sort || 0));
  for (const req of sorted) {
    lines.push(`  - name: ${escapeYamlScalar(req.name || 'Untitled')}`);
    lines.push(`    method: ${(req.method || 'GET').toUpperCase()}`);
    lines.push(`    url: ${escapeYamlScalar(req.url || '')}`);
    const fId = req.folderId || req.folder_id;
    if (fId && folderMap.has(fId)) {
      lines.push(`    folder: ${escapeYamlScalar(folderMap.get(fId)!)}`);
    }
    const enabledHeaders = (req.headers || []).filter((h) => h.enabled && h.key.trim());
    if (enabledHeaders.length > 0) {
      lines.push('    headers:');
      enabledHeaders.forEach((h) => {
        lines.push(`      ${h.key}: ${escapeYamlScalar(h.value || '')}`);
      });
    }
    const enabledParams = (req.params || []).filter((p) => p.enabled && p.key.trim());
    if (enabledParams.length > 0) {
      lines.push('    params:');
      enabledParams.forEach((p) => {
        lines.push(`      ${p.key}: ${escapeYamlScalar(p.value || '')}`);
      });
    }
    const rawBody = req.body?.json || req.body?.raw || req.bodyContent || '';
    if (rawBody.trim()) {
      lines.push('    body: |');
      rawBody.split(/\r?\n/).forEach((bl) => {
        lines.push(`      ${bl}`);
      });
    }
  }

  return lines.join('\n') + '\n';
}

export function parseBrunoDirectoryFiles(
  files: { path: string; content: string }[],
  projectId: string
): {
  projectName: string;
  folders: ApiFolder[];
  requests: ApiRequestItem[];
} {
  let projectName = 'Bruno Collection';
  const brunoJson = files.find((f) => f.path.endsWith('/bruno.json') || f.path === 'bruno.json');
  if (brunoJson) {
    try {
      const parsed = JSON.parse(brunoJson.content);
      if (parsed?.name) projectName = String(parsed.name);
    } catch {
      // ignore malformed bruno.json
    }
  }

  const folders: ApiFolder[] = [];
  const folderByPath = new Map<string, string>();

  const ensureFolder = (segments: string[]): string | undefined => {
    if (segments.length === 0) return undefined;
    let parentId: string | undefined = undefined;
    let accum = '';
    for (const seg of segments) {
      accum = accum ? `${accum}/${seg}` : seg;
      let id = folderByPath.get(accum);
      if (!id) {
        id = generateUUID();
        folderByPath.set(accum, id);
        folders.push({
          id,
          name: seg,
          project_id: projectId,
          parentId,
          sort: folders.length,
        });
      }
      parentId = id;
    }
    return parentId;
  };

  const requests: ApiRequestItem[] = [];
  for (const file of files) {
    if (!file.path.toLowerCase().endsWith('.bru')) continue;
    if (!isBruContent(file.content)) continue;

    const norm = file.path.replace(/\\/g, '/').replace(/^\/+/, '');
    const parts = norm.split('/');
    // Strip root directory name if all files share one (webkitRelativePath starts with root folder)
    const dirSegments = parts.length > 2 ? parts.slice(1, -1) : parts.length === 2 ? [] : [];
    const folderId = ensureFolder(dirSegments);
    const req = parseBruRequest(file.content, projectId);
    req.folderId = folderId;
    req.folder_id = folderId;
    req.sort = requests.length;
    requests.push(req);
  }

  return { projectName, folders, requests };
}
