import { ApiFolder, ApiRequestItem, Environment, HttpMethod, KeyValuePair, RequestProtocol } from '../types/request';
import { generateUUID } from './uuid';
import { syncPathParamsWithUrl } from './pathVariables';

export interface OpenApiParseResult {
  projectName: string;
  description?: string;
  folders: ApiFolder[];
  requests: ApiRequestItem[];
  environment?: Environment;
}

/**
 * Lightweight JSON & YAML parser for OpenAPI/Swagger specs
 */
function parseSpecContent(content: string | object): any {
  if (typeof content === 'object' && content !== null) {
    return content;
  }

  const trimmed = content.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return JSON.parse(trimmed);
  }

  // Basic YAML to JSON parser for common OpenAPI YAML files
  // If standard JSON.parse fails, attempt a clean YAML line-based parsing
  try {
    return parseSimpleYaml(trimmed);
  } catch (err) {
    throw new Error('Failed to parse OpenAPI/Swagger file. Ensure it is valid JSON or YAML.');
  }
}

/**
 * Minimal YAML parser handling indentation, key-values, lists, and basic primitives
 */
function parseSimpleYaml(yamlStr: string): any {
  // If js-yaml or another parser isn't installed, a regex-based line parser works for clean specs
  const lines = yamlStr.split('\n');
  const root: any = {};
  const stack: { indent: number; obj: any; key?: string }[] = [{ indent: -1, obj: root }];

  for (let rawLine of lines) {
    // Strip comments
    const commentIdx = rawLine.indexOf('#');
    if (commentIdx >= 0) {
      rawLine = rawLine.slice(0, commentIdx);
    }
    if (!rawLine.trim()) continue;

    const indent = rawLine.search(/\S/);
    const line = rawLine.trim();

    while (stack.length > 1 && indent <= stack[stack.length - 1].indent) {
      stack.pop();
    }
    const current = stack[stack.length - 1].obj;

    if (line.startsWith('- ')) {
      // List item
      const itemVal = line.slice(2).trim();
      if (!Array.isArray(current)) continue;
      if (itemVal.includes(': ')) {
        const [k, ...v] = itemVal.split(': ');
        const newObj: any = { [k.trim()]: parsePrimitive(v.join(': ').trim()) };
        current.push(newObj);
        stack.push({ indent, obj: newObj });
      } else {
        current.push(parsePrimitive(itemVal));
      }
    } else if (line.includes(':')) {
      const colonIdx = line.indexOf(':');
      const key = line.slice(0, colonIdx).trim().replace(/^["']|["']$/g, '');
      const valStr = line.slice(colonIdx + 1).trim();

      if (valStr === '' || valStr === '|' || valStr === '>') {
        // Nested object or list
        const newObj: any = {};
        if (Array.isArray(current)) {
          const wrapper = { [key]: newObj };
          current.push(wrapper);
          stack.push({ indent, obj: newObj, key });
        } else {
          current[key] = newObj;
          stack.push({ indent, obj: newObj, key });
        }
      } else if (valStr.startsWith('[') && valStr.endsWith(']')) {
        // Inline list
        const items = valStr.slice(1, -1).split(',').map((s) => parsePrimitive(s.trim()));
        current[key] = items;
      } else {
        current[key] = parsePrimitive(valStr);
      }
    }
  }

  return root;
}

function parsePrimitive(val: string): any {
  if (val === 'true') return true;
  if (val === 'false') return false;
  if (val === 'null') return null;
  if (!isNaN(Number(val)) && val !== '') return Number(val);
  return val.replace(/^["']|["']$/g, '');
}

/**
 * Resolve a local JSON pointer $ref like "#/components/schemas/User"
 */
function resolveRef(ref: string, rootSpec: any): any {
  if (!ref || typeof ref !== 'string' || !ref.startsWith('#/')) return null;
  const parts = ref.slice(2).split('/').map((p) => p.replace(/~1/g, '/').replace(/~0/g, '~'));
  let cur = rootSpec;
  for (const part of parts) {
    if (cur && typeof cur === 'object' && part in cur) {
      cur = cur[part];
    } else {
      return null;
    }
  }
  return cur;
}

/**
 * Generate a mock JSON payload from an OpenAPI 3.0 / 3.1 / JSON Schema object
 */
function generateMockPayload(schema: any, depth = 0, rootSpec?: any): any {
  if (!schema || depth > 5) return {};

  if (schema.$ref && rootSpec) {
    const resolved = resolveRef(schema.$ref, rootSpec);
    if (resolved) {
      return generateMockPayload(resolved, depth + 1, rootSpec);
    }
  }

  if (schema.example !== undefined) return schema.example;
  if (schema.default !== undefined) return schema.default;

  const type = schema.type || (schema.properties ? 'object' : 'string');

  switch (type) {
    case 'string':
      if (schema.enum && schema.enum.length > 0) return schema.enum[0];
      if (schema.format === 'date-time') return new Date().toISOString();
      if (schema.format === 'email') return 'user@example.com';
      if (schema.format === 'uuid') return generateUUID();
      return 'string';
    case 'integer':
    case 'number':
      return 0;
    case 'boolean':
      return true;
    case 'array':
      if (schema.items) {
        return [generateMockPayload(schema.items, depth + 1, rootSpec)];
      }
      return [];
    case 'object':
      if (schema.properties) {
        const obj: Record<string, any> = {};
        for (const [propName, propSchema] of Object.entries(schema.properties)) {
          obj[propName] = generateMockPayload(propSchema, depth + 1, rootSpec);
        }
        return obj;
      }
      return {};
    default:
      return {};
  }
}

/**
 * Parse OpenAPI 3.x / Swagger 2.0 specifications
 */
export function parseOpenApi(
  content: string | object,
  projectId: string
): OpenApiParseResult {
  const spec = parseSpecContent(content);

  const isOpenApi3 = Boolean(spec.openapi);
  const isSwagger2 = Boolean(spec.swagger);

  if (!isOpenApi3 && !isSwagger2 && !spec.paths) {
    throw new Error('Invalid format: File is neither OpenAPI 3.x nor Swagger 2.0 specification.');
  }

  const projectName = spec.info?.title || (isSwagger2 ? 'Imported Swagger API' : 'Imported OpenAPI');
  const description = spec.info?.description || '';

  // 1. Base URL & Environment Extraction
  let baseUrl = '';
  if (isOpenApi3 && Array.isArray(spec.servers) && spec.servers.length > 0) {
    baseUrl = spec.servers[0].url || '';
  } else if (isSwagger2) {
    const scheme = (spec.schemes && spec.schemes[0]) || 'https';
    const host = spec.host || 'api.example.com';
    const basePath = spec.basePath || '';
    baseUrl = `${scheme}://${host}${basePath}`.replace(/\/$/, '');
  }

  const environment: Environment = {
    id: generateUUID(),
    project_id: projectId,
    name: `${projectName} (Env)`,
    color: '#10b981',
    variables: [
      {
        id: generateUUID(),
        key: 'baseUrl',
        value: baseUrl || 'https://api.example.com',
        enabled: true,
      },
    ],
  };

  const folders: ApiFolder[] = [];
  const requests: ApiRequestItem[] = [];
  const folderTagMap = new Map<string, string>(); // Tag name -> folderId

  // Create folders from tags declared in root
  if (Array.isArray(spec.tags)) {
    spec.tags.forEach((tag: any, idx: number) => {
      const folderId = generateUUID();
      folderTagMap.set(tag.name, folderId);
      folders.push({
        id: folderId,
        name: tag.name || `Folder ${idx + 1}`,
        project_id: projectId,
        sort: idx,
      });
    });
  }

  const paths = spec.paths || {};
  let reqSort = 0;
  const validMethods = ['get', 'post', 'put', 'delete', 'patch', 'options', 'head', 'trace'];

  for (const [pathKey, pathItem] of Object.entries<any>(paths)) {
    if (!pathItem || typeof pathItem !== 'object') continue;

    for (const [methodKey, op] of Object.entries<any>(pathItem)) {
      const lowerMethod = methodKey.toLowerCase();
      if (!validMethods.includes(lowerMethod)) continue;

      const method = lowerMethod.toUpperCase() as HttpMethod;
      const operationName = op.summary || op.operationId || `${method} ${pathKey}`;
      const tags = Array.isArray(op.tags) && op.tags.length > 0 ? op.tags : [];

      // Determine parent folder
      let folderId: string | undefined = undefined;
      if (tags.length > 0) {
        const firstTag = tags[0];
        if (folderTagMap.has(firstTag)) {
          folderId = folderTagMap.get(firstTag);
        } else {
          // Create new folder for this tag
          folderId = generateUUID();
          folderTagMap.set(firstTag, folderId);
          folders.push({
            id: folderId,
            name: firstTag,
            project_id: projectId,
            sort: folders.length,
          });
        }
      }

      // Format URL with {{baseUrl}}
      const cleanPath = pathKey.startsWith('/') ? pathKey : `/${pathKey}`;
      // Replace {param} with :param in Koda API path format
      const kodaPath = cleanPath.replace(/\{([^}]+)\}/g, ':$1');
      const url = `{{baseUrl}}${kodaPath}`;

      // Extract Parameters (query, path, headers)
      const allParams = [...(pathItem.parameters || []), ...(op.parameters || [])];
      const queryParams: KeyValuePair[] = [];
      const pathParams: KeyValuePair[] = [];
      const headers: KeyValuePair[] = [];

      for (const param of allParams) {
        if (!param || !param.name) continue;
        const kvItem: KeyValuePair = {
          id: generateUUID(),
          key: param.name,
          value: param.example !== undefined ? String(param.example) : (param.default !== undefined ? String(param.default) : ''),
          description: param.description || '',
          enabled: param.required !== false,
        };

        if (param.in === 'query') {
          queryParams.push(kvItem);
        } else if (param.in === 'path') {
          pathParams.push({ ...kvItem, key: param.name.replace(/^:/, '') });
        } else if (param.in === 'header') {
          headers.push(kvItem);
        }
      }

      // Sync path parameters with URL
      const syncedPathParams = syncPathParamsWithUrl(url, pathParams);

      // Extract Request Body
      let bodyType = 'none';
      let bodyConfig: any = { type: 'none' };
      let bodyContent = '';

      const resolvedRequestBody =
        op.requestBody?.$ref ? resolveRef(op.requestBody.$ref, spec) || op.requestBody : op.requestBody;

      if (isOpenApi3 && resolvedRequestBody?.content) {
        const content = resolvedRequestBody.content;
        const jsonMediaKey =
          content['application/json']
            ? 'application/json'
            : Object.keys(content).find((k) => k.toLowerCase().includes('json'));
        if (jsonMediaKey && content[jsonMediaKey]) {
          bodyType = 'json';
          const schema = content[jsonMediaKey].schema || {};
          const mock = generateMockPayload(schema, 0, spec);
          bodyContent = JSON.stringify(mock, null, 2);
          bodyConfig = { type: 'json', raw: bodyContent, json: bodyContent };
          if (!headers.some((h) => h.key.toLowerCase() === 'content-type')) {
            headers.push({
              id: generateUUID(),
              key: 'Content-Type',
              value: 'application/json',
              enabled: true,
            });
          }
        } else if (content['application/x-www-form-urlencoded']) {
          bodyType = 'x-www-form-urlencoded';
          const schema = content['application/x-www-form-urlencoded'].schema || {};
          const formKvs: KeyValuePair[] = [];
          if (schema.properties) {
            for (const [propKey, propVal] of Object.entries<any>(schema.properties)) {
              formKvs.push({
                id: generateUUID(),
                key: propKey,
                value: propVal.example !== undefined ? String(propVal.example) : (propVal.default !== undefined ? String(propVal.default) : ''),
                enabled: true,
              });
            }
          }
          bodyConfig = { type: 'x-www-form-urlencoded', urlEncoded: formKvs, urlencoded: formKvs };
        } else if (content['multipart/form-data']) {
          bodyType = 'form-data';
          const schema = content['multipart/form-data'].schema || {};
          const formKvs: KeyValuePair[] = [];
          if (schema.properties) {
            for (const [propKey, propVal] of Object.entries<any>(schema.properties)) {
              formKvs.push({
                id: generateUUID(),
                key: propKey,
                value: propVal.example !== undefined ? String(propVal.example) : '',
                enabled: true,
              });
            }
          }
          bodyConfig = { type: 'form-data', formData: formKvs };
        }
      } else if (isSwagger2) {
        const bodyParam = allParams.find((p: any) => p.in === 'body');
        if (bodyParam && bodyParam.schema) {
          bodyType = 'json';
          const mock = generateMockPayload(bodyParam.schema, 0, spec);
          bodyContent = JSON.stringify(mock, null, 2);
          bodyConfig = { type: 'json', raw: bodyContent, json: bodyContent };
          if (!headers.some((h) => h.key.toLowerCase() === 'content-type')) {
            headers.push({
              id: generateUUID(),
              key: 'Content-Type',
              value: 'application/json',
              enabled: true,
            });
          }
        } else {
          const formParams = allParams.filter((p: any) => p.in === 'formData');
          if (formParams.length > 0) {
            bodyType = 'form-data';
            const formKvs: KeyValuePair[] = formParams.map((p: any) => ({
              id: generateUUID(),
              key: p.name,
              value: p.default !== undefined ? String(p.default) : '',
              enabled: true,
            }));
            bodyConfig = { type: 'form-data', formData: formKvs };
          }
        }
      }

      requests.push({
        id: generateUUID(),
        name: operationName,
        project_id: projectId,
        protocol: 'rest',
        type: 'rest',
        method,
        url,
        folderId,
        folder_id: folderId,
        params: queryParams.length > 0 ? queryParams : [{ id: generateUUID(), key: '', value: '', enabled: true }],
        pathParams: syncedPathParams,
        headers: headers.length > 0 ? headers : [{ id: generateUUID(), key: '', value: '', enabled: true }],
        authType: 'none',
        auth: { type: 'none' },
        bodyType: bodyType as any,
        bodyContent,
        body: bodyConfig,
        sort: reqSort++,
      });
    }
  }

  return {
    projectName,
    description,
    folders,
    requests,
    environment,
  };
}

