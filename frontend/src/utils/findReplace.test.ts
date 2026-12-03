import { describe, it, expect, afterEach } from 'vitest';
import {
  findMatchesInRequest,
  replaceMatchInRequest,
  replaceAllInRequest,
  replaceSelectedMatchesInRequest,
  isPrimaryShortcutModifier,
} from './findReplace';
import { ApiRequestItem } from '../types/request';

const baseRequest: ApiRequestItem = {
  id: 'req-1',
  name: 'Create User',
  protocol: 'rest',
  method: 'POST',
  url: 'https://localhost:8080/api/v1/users',
  params: [{ id: 'p1', key: 'host', value: 'localhost:8080', enabled: true }],
  pathParams: [],
  headers: [{ id: 'h1', key: 'X-Origin', value: 'https://localhost:8080', enabled: true }],
  bodyType: 'json',
  bodyContent: '{\n  "callback": "https://localhost:8080/cb",\n  "name": "Alice"\n}',
  body: {
    type: 'json',
    raw: '{\n  "callback": "https://localhost:8080/cb",\n  "name": "Alice"\n}',
    json: '{\n  "callback": "https://localhost:8080/cb",\n  "name": "Alice"\n}',
  },
  preRequestScript: '',
  testScript: '',
};

describe('findReplace utilities', () => {
  const originalPlatform = navigator.platform;

  afterEach(() => {
    Object.defineProperty(navigator, 'platform', {
      value: originalPlatform,
      configurable: true,
    });
  });

  it('finds matches across URL, params, headers, and body JSON', () => {
    const matches = findMatchesInRequest(baseRequest, 'localhost:8080');
    expect(matches).toHaveLength(4);
    expect(matches.map((m) => m.field)).toEqual(['url', 'paramValue', 'headerValue', 'bodyRaw']);
    expect(matches[3].fieldLabel).toBe('Body (JSON)');
    expect(matches[3].subTab).toBe('body');
  });

  it('replaces a single match in URL and body JSON cleanly', () => {
    const matches = findMatchesInRequest(baseRequest, 'localhost:8080');
    const afterUrl = replaceMatchInRequest(baseRequest, matches[0], '{{baseUrl}}');
    expect(afterUrl.url).toBe('https://{{baseUrl}}/api/v1/users');

    const bodyMatches = findMatchesInRequest(afterUrl, 'localhost:8080');
    const bodyMatch = bodyMatches.find((m) => m.field === 'bodyRaw')!;
    const afterBody = replaceMatchInRequest(afterUrl, bodyMatch, '{{baseUrl}}');
    expect(afterBody.body?.raw).toContain('https://{{baseUrl}}/cb');
    expect(afterBody.body?.json).toContain('https://{{baseUrl}}/cb');
    expect(afterBody.bodyContent).toContain('https://{{baseUrl}}/cb');
  });

  it('replaces all occurrences across URL, params, headers, and body JSON', () => {
    const { updated, count } = replaceAllInRequest(baseRequest, 'localhost:8080', 'api.prod.com');
    expect(count).toBe(4);
    expect(updated.url).toBe('https://api.prod.com/api/v1/users');
    expect(updated.params?.[0].value).toBe('api.prod.com');
    expect(updated.headers?.[0].value).toBe('https://api.prod.com');
    expect(updated.body?.json).toContain('https://api.prod.com/cb');
  });

  it('replaces selected matches accurately from back to front', () => {
    const multiReq: ApiRequestItem = {
      ...baseRequest,
      body: {
        type: 'json',
        raw: '{"a":"foo","b":"foo"}',
        json: '{"a":"foo","b":"foo"}',
      },
      bodyContent: '{"a":"foo","b":"foo"}',
    };
    const matches = findMatchesInRequest(multiReq, 'foo');
    expect(matches).toHaveLength(2);
    const { updated, count } = replaceSelectedMatchesInRequest(multiReq, matches, 'longer_bar');
    expect(count).toBe(2);
    expect(updated.body?.json).toBe('{"a":"longer_bar","b":"longer_bar"}');
  });

  it('uses Cmd on Mac and Ctrl on non-Mac for primary shortcut modifier', () => {
    Object.defineProperty(navigator, 'platform', { value: 'MacIntel', configurable: true });
    expect(isPrimaryShortcutModifier({ metaKey: true, ctrlKey: false })).toBe(true);
    expect(isPrimaryShortcutModifier({ metaKey: false, ctrlKey: true })).toBe(false);

    Object.defineProperty(navigator, 'platform', { value: 'Win32', configurable: true });
    expect(isPrimaryShortcutModifier({ metaKey: false, ctrlKey: true })).toBe(true);
    expect(isPrimaryShortcutModifier({ metaKey: true, ctrlKey: false })).toBe(false);
  });
});
