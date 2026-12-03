import { describe, it, expect } from 'vitest';
import { generateMarkdownDocs, generateHtmlDocs } from './apiDocsGenerator';
import { ApiFolder, ApiRequestItem } from '../types/request';

describe('apiDocsGenerator', () => {
  const folders: ApiFolder[] = [
    { id: 'f-1', name: 'Authentication', project_id: 'p-1', sort: 0 },
  ];

  const requests: ApiRequestItem[] = [
    {
      id: 'r-1',
      name: 'Login User',
      project_id: 'p-1',
      folderId: 'f-1',
      method: 'POST',
      url: 'https://api.example.com/login',
      headers: [{ id: '1', key: 'Content-Type', value: 'application/json', enabled: true }],
      params: [],
      pathParams: [],
      authType: 'none',
      auth: { type: 'none' },
      bodyType: 'json',
      body: { type: 'json', raw: '{"email":"test@example.com"}' },
      sort: 0,
    },
  ];

  it('generates markdown documentation with table of contents and request cards', () => {
    const md = generateMarkdownDocs('Test API', folders, requests, 'Sample documentation');
    expect(md).toContain('# Test API API Documentation');
    expect(md).toContain('Sample documentation');
    expect(md).toContain('## Table of Contents');
    expect(md).toContain('## Authentication');
    expect(md).toContain('### Login User');
    expect(md).toContain('`POST https://api.example.com/login`');
    expect(md).toContain('| `Content-Type` | `application/json` |');
  });

  it('generates standalone html document with responsive CSS styling', () => {
    const html = generateHtmlDocs('Test API', folders, requests);
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('<title>Test API - API Documentation</title>');
    expect(html).toContain('badge badge-POST');
    expect(html).toContain('https://api.example.com/login');
  });
});

