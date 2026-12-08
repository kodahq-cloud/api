import {
  ApiRequestItem,
  MockMatchMode,
  MockMatchOperator,
  MockMatchRule,
  MockMatchTarget,
  MockResponse,
} from '../types/request';
import { generateUUID } from './uuid';

/** Protocols the HTTP mock server can serve. */
export const MOCKABLE_PROTOCOLS = ['rest', 'graphql'];

export const isMockable = (req: Pick<ApiRequestItem, 'protocol' | 'type'>): boolean =>
  MOCKABLE_PROTOCOLS.includes(req.protocol || req.type || 'rest');

export const MOCK_STATUS_PRESETS: Array<{ status: number; name: string; body: string }> = [
  { status: 200, name: 'Success', body: '{\n  "success": true,\n  "data": {}\n}' },
  { status: 201, name: 'Created', body: '{\n  "success": true,\n  "id": "1"\n}' },
  { status: 204, name: 'No Content', body: '' },
  { status: 400, name: 'Bad Request', body: '{\n  "error": "Bad Request",\n  "message": "Invalid input"\n}' },
  { status: 401, name: 'Unauthorized', body: '{\n  "error": "Unauthorized"\n}' },
  { status: 403, name: 'Forbidden', body: '{\n  "error": "Forbidden"\n}' },
  { status: 404, name: 'Not Found', body: '{\n  "error": "Not Found"\n}' },
  { status: 422, name: 'Unprocessable Entity', body: '{\n  "error": "Validation failed",\n  "fields": {}\n}' },
  { status: 500, name: 'Server Error', body: '{\n  "error": "Internal Server Error"\n}' },
];

const VALID_TARGETS: MockMatchTarget[] = ['query', 'header', 'path', 'body_json', 'body_text'];
const VALID_OPERATORS: MockMatchOperator[] = [
  'equals',
  'not_equals',
  'contains',
  'not_contains',
  'regex',
  'exists',
  'not_exists',
];

export function createMatchRule(partial?: Partial<MockMatchRule>): MockMatchRule {
  return {
    id: generateUUID(),
    enabled: true,
    target: 'query',
    key: '',
    operator: 'equals',
    value: '',
    ...partial,
  };
}

export function createMockResponse(status = 200): MockResponse {
  const preset = MOCK_STATUS_PRESETS.find((p) => p.status === status);
  return {
    id: generateUUID(),
    name: preset?.name || `Status ${status}`,
    enabled: true,
    status,
    headers: [],
    body: preset?.body ?? '',
    delayMs: 0,
    matchMode: 'all',
    matchRules: [],
  };
}

function normalizeMatchMode(input: unknown): MockMatchMode {
  return input === 'any' ? 'any' : 'all';
}

function normalizeMatchRules(input: unknown): MockMatchRule[] {
  if (!Array.isArray(input)) return [];
  return input
    .filter((r) => r && typeof r === 'object')
    .map((r: any) => ({
      id: typeof r.id === 'string' && r.id ? r.id : generateUUID(),
      enabled: r.enabled !== false,
      target: VALID_TARGETS.includes(r.target) ? r.target : 'query',
      key: typeof r.key === 'string' ? r.key : String(r.key ?? ''),
      operator: VALID_OPERATORS.includes(r.operator) ? r.operator : 'equals',
      value: typeof r.value === 'string' ? r.value : String(r.value ?? ''),
    }));
}

/** Cleans mock responses read from storage so the UI and server always see valid values. */
export function normalizeMockResponses(input: unknown): MockResponse[] {
  if (!Array.isArray(input)) return [];
  return input
    .filter((m) => m && typeof m === 'object')
    .map((m: any) => {
      const status = Number(m.status);
      const delay = Number(m.delayMs);
      return {
        id: typeof m.id === 'string' && m.id ? m.id : generateUUID(),
        name: typeof m.name === 'string' ? m.name : '',
        enabled: m.enabled !== false,
        status: Number.isInteger(status) && status >= 100 && status <= 599 ? status : 200,
        headers: Array.isArray(m.headers)
          ? m.headers
              .filter((h: any) => h && typeof h === 'object')
              .map((h: any) => ({ key: String(h.key ?? ''), value: String(h.value ?? ''), enabled: h.enabled !== false }))
          : [],
        body: typeof m.body === 'string' ? m.body : '',
        delayMs: Number.isFinite(delay) && delay > 0 ? Math.min(Math.round(delay), 60000) : 0,
        matchMode: normalizeMatchMode(m.matchMode),
        matchRules: normalizeMatchRules(m.matchRules),
      };
    });
}

/** Path the mock server matches for a request URL (mirrors internal/mockserver.ExtractPath). */
export function mockPathFromUrl(raw: string): string {
  let s = (raw || '').trim();
  const q = s.search(/[?#]/);
  if (q !== -1) s = s.slice(0, q);
  const scheme = s.indexOf('://');
  if (scheme !== -1) {
    s = s.slice(scheme + 3);
    const slash = s.indexOf('/');
    s = slash !== -1 ? s.slice(slash) : '/';
  }
  while (s.startsWith('{{')) {
    const end = s.indexOf('}}');
    if (end === -1) break;
    s = s.slice(end + 2);
  }
  if (!s.startsWith('/')) {
    const slash = s.indexOf('/');
    const first = slash === -1 ? s : s.slice(0, slash);
    const looksLikeHost =
      first === 'localhost' || first.startsWith('localhost:') || (!first.includes('{{') && /[.:]/.test(first));
    if (looksLikeHost) s = slash === -1 ? '/' : s.slice(slash);
    else s = '/' + s;
  }
  if (s.length > 1) s = s.replace(/\/$/, '');
  return s;
}

export function statusColorClass(status: number): string {
  if (status >= 500) return 'text-error bg-error/10 border-error/30';
  if (status >= 400) return 'text-amber-500 bg-amber-500/10 border-amber-500/30';
  if (status >= 300) return 'text-sky-400 bg-sky-400/10 border-sky-400/30';
  return 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30';
}
