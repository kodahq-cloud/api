import { describe, it, expect } from 'vitest';
import { mockPathFromUrl, normalizeMockResponses, createMockResponse, isMockable } from './mockResponses';

describe('mockPathFromUrl (same rules as the Go mock server)', () => {
  it.each([
    ['{{url}}/manufacture-spec/config/master-template', '/manufacture-spec/config/master-template'],
    ['{{url}}/manufacture-spec?page=5&limit=10&search=', '/manufacture-spec'],
    ['https://api.example.com/v1/users?x=1', '/v1/users'],
    ['https://api.example.com', '/'],
    ['localhost:8080/users/', '/users'],
    ['users/list', '/users/list'],
    ['{{base_url}}', '/'],
    ['{{host}}{{prefix}}/items', '/items'],
    ['', '/'],
  ])('%s -> %s', (input, expected) => {
    expect(mockPathFromUrl(input)).toBe(expected);
  });
});

describe('normalizeMockResponses', () => {
  it('fills defaults and clamps invalid values', () => {
    const out = normalizeMockResponses([
      { name: 'A', status: 999, delayMs: 999999, headers: [{ key: 'X', value: 1 }], enabled: false },
      null,
      'bad',
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      name: 'A',
      status: 200,
      delayMs: 60000,
      enabled: false,
      headers: [{ key: 'X', value: '1', enabled: true }],
      body: '',
      matchMode: 'all',
      matchRules: [],
    });
    expect(out[0].id).toBeTruthy();
  });

  it('normalizes matchMode and matchRules', () => {
    const out = normalizeMockResponses([
      {
        name: 'Conditional',
        status: 200,
        matchMode: 'any',
        matchRules: [
          { target: 'body_json', key: 'user.role', operator: 'equals', value: 'admin' },
          { target: 'invalid', key: 123, operator: 'nope', enabled: false },
          null,
        ],
      },
    ]);
    expect(out[0].matchMode).toBe('any');
    expect(out[0].matchRules).toHaveLength(2);
    expect(out[0].matchRules![0]).toMatchObject({
      enabled: true,
      target: 'body_json',
      key: 'user.role',
      operator: 'equals',
      value: 'admin',
    });
    expect(out[0].matchRules![1]).toMatchObject({
      enabled: false,
      target: 'query',
      key: '123',
      operator: 'equals',
      value: '',
    });
  });

  it('returns an empty list for non-arrays', () => {
    expect(normalizeMockResponses(undefined)).toEqual([]);
    expect(normalizeMockResponses({})).toEqual([]);
  });
});

describe('helpers', () => {
  it('creates presets by status', () => {
    expect(createMockResponse(404)).toMatchObject({ status: 404, name: 'Not Found', enabled: true });
    expect(createMockResponse(418)).toMatchObject({ status: 418, name: 'Status 418', body: '' });
  });

  it('only HTTP protocols are mockable', () => {
    expect(isMockable({ protocol: 'rest' })).toBe(true);
    expect(isMockable({ protocol: 'graphql' })).toBe(true);
    expect(isMockable({ protocol: 'grpc' })).toBe(false);
    expect(isMockable({ protocol: 'websocket' })).toBe(false);
  });
});
