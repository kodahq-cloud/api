import { describe, it, expect } from 'vitest';
import { generateCodeSnippet, SNIPPET_LANGUAGES } from './codeGenerator';

describe('codeGenerator', () => {
  const sampleRequest = {
    method: 'POST' as const,
    url: 'https://api.example.com/v1/users',
    headers: [
      { id: '1', key: 'Content-Type', value: 'application/json', enabled: true },
      { id: '2', key: 'X-Api-Key', value: 'secret123', enabled: true },
      { id: '3', key: 'Disabled-Header', value: 'ignore-me', enabled: false },
    ],
    queryParams: [
      { id: '1', key: 'page', value: '1', enabled: true },
      { id: '2', key: 'limit', value: '20', enabled: true },
    ],
    body: {
      type: 'json' as const,
      json: JSON.stringify({ name: 'Alice', email: 'alice@example.com' }),
    },
  };

  it('contains supported language IDs in SNIPPET_LANGUAGES list', () => {
    const ids = SNIPPET_LANGUAGES.map((l) => l.id);
    expect(ids).toContain('curl');
    expect(ids).toContain('javascript_fetch');
    expect(ids).toContain('javascript_axios');
    expect(ids).toContain('python_requests');
    expect(ids).toContain('go_native');
    expect(ids).toContain('rust_reqwest');
  });

  it('generates valid cURL snippet', () => {
    const snippet = generateCodeSnippet('curl', sampleRequest);
    expect(snippet).toContain('curl -X POST');
    expect(snippet).toContain('https://api.example.com/v1/users?page=1&limit=20');
    expect(snippet).toContain('-H "Content-Type: application/json"');
    expect(snippet).toContain('-H "X-Api-Key: secret123"');
    expect(snippet).not.toContain('Disabled-Header');
    expect(snippet).toContain('-d \'{"name":"Alice","email":"alice@example.com"}\'');
  });

  it('generates valid JavaScript Fetch snippet', () => {
    const snippet = generateCodeSnippet('javascript-fetch', sampleRequest);
    expect(snippet).toContain('fetch(url, options)');
    expect(snippet).toContain('method: "POST"');
    expect(snippet).toContain('"Content-Type": "application/json"');
    expect(snippet).toContain('https://api.example.com/v1/users?page=1&limit=20');
  });

  it('generates valid Python requests snippet', () => {
    const snippet = generateCodeSnippet('python-requests', sampleRequest);
    expect(snippet).toContain('import requests');
    expect(snippet).toContain('requests.request(');
    expect(snippet).toContain('"POST"');
    expect(snippet).toContain('headers=headers');
    expect(snippet).toContain('data=payload');
  });

  it('generates valid Go net/http snippet', () => {
    const snippet = generateCodeSnippet('go-http', sampleRequest);
    expect(snippet).toContain('package main');
    expect(snippet).toContain('http.NewRequest("POST"');
    expect(snippet).toContain('http.DefaultClient.Do(req)');
  });

  it('generates valid Rust reqwest snippet', () => {
    const snippet = generateCodeSnippet('rust-reqwest', sampleRequest);
    expect(snippet).toContain('use reqwest::Client;');
    expect(snippet).toContain('Client::new()');
    expect(snippet).toContain('"https://api.example.com/v1/users?page=1&limit=20"');
    expect(snippet).toContain('.header("Content-Type", "application/json")');
  });
});

