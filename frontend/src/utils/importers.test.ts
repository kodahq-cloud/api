import { describe, it, expect } from 'vitest';
import { parseHarArchive } from './har';
import { parseInsomniaExport } from './insomnia';

describe('HAR & Insomnia Importers', () => {
  it('parses HAR 1.2 log entries into folders and requests', () => {
    const har = {
      log: {
        version: '1.2',
        pages: [{ title: 'Checkout Flow' }],
        entries: [
          {
            request: {
              method: 'POST',
              url: 'https://api.shop.test/v1/orders?currency=IDR',
              headers: [
                { name: ':method', value: 'POST' },
                { name: 'Authorization', value: 'Bearer tok' },
              ],
              queryString: [{ name: 'currency', value: 'IDR' }],
              postData: { mimeType: 'application/json', text: '{"qty":2}' },
            },
          },
        ],
      },
    };

    const res = parseHarArchive(har, 'proj-1');
    expect(res.projectName).toBe('Checkout Flow');
    expect(res.folders).toHaveLength(1);
    expect(res.requests).toHaveLength(1);
    expect(res.requests[0].method).toBe('POST');
    expect(res.requests[0].headers).toHaveLength(1);
    expect(res.requests[0].bodyType).toBe('json');
    expect(res.requests[0].bodyContent).toBe('{"qty":2}');
  });

  it('parses Insomnia v4 export with folders, requests, auth, and environments', () => {
    const insomnia = {
      _type: 'export',
      __export_format: 4,
      resources: [
        { _id: 'wrk_1', _type: 'workspace', name: 'My Service' },
        { _id: 'fld_1', _type: 'request_group', parentId: 'wrk_1', name: 'Users' },
        {
          _id: 'req_1',
          _type: 'request',
          parentId: 'fld_1',
          name: 'Get Profile',
          method: 'GET',
          url: '{{base_url}}/me',
          authentication: { type: 'bearer', token: 'secret' },
          headers: [{ name: 'Accept', value: 'application/json' }],
        },
        {
          _id: 'env_1',
          _type: 'environment',
          parentId: 'wrk_1',
          name: 'Prod',
          data: { base_url: 'https://api.example.com' },
        },
      ],
    };

    const res = parseInsomniaExport(insomnia, 'proj-1');
    expect(res.projectName).toBe('My Service');
    expect(res.folders).toHaveLength(1);
    expect(res.requests).toHaveLength(1);
    expect(res.requests[0].folderId).toBe(res.folders[0].id);
    expect(res.requests[0].authType).toBe('bearer');
    expect(res.environments).toHaveLength(1);
    expect(res.environments[0].variables[0].key).toBe('base_url');
  });
});
