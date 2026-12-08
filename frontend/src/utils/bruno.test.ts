import { describe, it, expect } from 'vitest';
import {
  isBruContent,
  parseBruRequest,
  isGitYamlCollection,
  parseGitYamlCollection,
  exportToGitYaml,
} from './bruno';

describe('Bruno & Git-friendly YAML import/export', () => {
  it('parses .bru DSL request', () => {
    const bru = `
meta {
  name: Get User
  type: http
  seq: 1
}

get {
  url: https://api.example.com/users/1
}

headers {
  Accept: application/json
}

auth:bearer {
  token: my-jwt
}

body:json {
  {"hello": "world"}
}
`;
    expect(isBruContent(bru)).toBe(true);
    const req = parseBruRequest(bru, 'proj-1');
    expect(req.name).toBe('Get User');
    expect(req.method).toBe('GET');
    expect(req.url).toBe('https://api.example.com/users/1');
    expect(req.authType).toBe('bearer');
    expect(req.auth?.bearer?.token).toBe('my-jwt');
    expect(req.bodyType).toBe('json');
  });

  it('round-trips Git-friendly YAML export and import', () => {
    const yaml = exportToGitYaml(
      'Payments API',
      [{ id: 'f1', name: 'Charges', project_id: 'p1', sort: 0 }],
      [
        {
          id: 'r1',
          name: 'Create Charge',
          project_id: 'p1',
          protocol: 'rest',
          method: 'POST',
          url: 'https://api.pay.test/charges',
          folderId: 'f1',
          params: [],
          headers: [{ id: 'h1', key: 'Content-Type', value: 'application/json', enabled: true }],
          bodyType: 'json',
          bodyContent: '{"amount": 1000}',
        },
      ]
    );

    expect(isGitYamlCollection(yaml)).toBe(true);
    const parsed = parseGitYamlCollection(yaml, 'p2');
    expect(parsed.projectName).toBe('Payments API');
    expect(parsed.folders).toHaveLength(1);
    expect(parsed.folders[0].name).toBe('Charges');
    expect(parsed.requests).toHaveLength(1);
    expect(parsed.requests[0].method).toBe('POST');
    expect(parsed.requests[0].bodyContent).toBe('{"amount": 1000}');
  });
});
