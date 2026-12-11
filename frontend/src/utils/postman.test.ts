import { describe, it, expect } from 'vitest';
import { parsePostmanCollection, parseKodaCollection, parseAnyCollection, exportToPostmanCollection, parseCurlCommand } from './postman';
import { ApiFolder, ApiRequestItem } from '../types/request';

describe('Postman & cURL Utilities', () => {
  describe('parsePostmanCollection', () => {
    it('parses a valid Postman Collection v2.1 with folders, requests, query params, and path variables', () => {
      const postmanJson = {
        info: {
          name: 'Payment Gateway API',
          schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
        },
        item: [
          {
            name: 'Transactions Folder',
            item: [
              {
                name: 'Create Payment',
                request: {
                  method: 'POST',
                  header: [
                    { key: 'Content-Type', value: 'application/json' },
                    { key: 'X-Signature', value: 'abc123sig' },
                  ],
                  url: {
                    raw: 'https://api.example.com/v1/payments?sandbox=true',
                    query: [{ key: 'sandbox', value: 'true' }],
                  },
                  auth: {
                    type: 'bearer',
                    bearer: [{ key: 'token', value: 'secret_jwt_token' }],
                  },
                  body: {
                    mode: 'raw',
                    raw: '{"amount": 150000, "currency": "IDR"}',
                    options: { raw: { language: 'json' } },
                  },
                },
              },
              {
                name: 'Get Transaction by ID',
                request: {
                  method: 'GET',
                  url: {
                    raw: 'https://api.example.com/v1/payments/:txnId?verbose=1',
                    query: [{ key: 'verbose', value: '1' }],
                    variable: [{ key: 'txnId', value: 'txn_99999', description: 'Transaction Identifier' }],
                  },
                },
              },
            ],
          },
          {
            name: 'Health Check',
            request: {
              method: 'GET',
              url: 'https://api.example.com/health',
            },
          },
        ],
      };

      const result = parsePostmanCollection(postmanJson, 'proj-101');

      expect(result.projectName).toBe('Payment Gateway API');
      expect(result.folders).toHaveLength(1);
      expect(result.folders[0].name).toBe('Transactions Folder');
      expect(result.requests).toHaveLength(3);

      const paymentReq = result.requests.find((r) => r.name === 'Create Payment')!;
      expect(paymentReq).toBeDefined();
      expect(paymentReq.method).toBe('POST');
      expect(paymentReq.url).toBe('https://api.example.com/v1/payments?sandbox=true');
      expect(paymentReq.params.some((p) => p.key === 'sandbox' && p.value === 'true')).toBe(true);
      expect(paymentReq.headers.some((h) => h.key === 'X-Signature')).toBe(true);
      expect(paymentReq.authType).toBe('bearer');
      expect(paymentReq.authData?.bearerToken).toBe('secret_jwt_token');
      expect(paymentReq.bodyType).toBe('json');
      expect(paymentReq.body?.json).toContain('150000');
      expect(paymentReq.folderId).toBe(result.folders[0].id);

      const getTxnReq = result.requests.find((r) => r.name === 'Get Transaction by ID')!;
      expect(getTxnReq).toBeDefined();
      expect(getTxnReq.url).toBe('https://api.example.com/v1/payments/:txnId?verbose=1');
      expect(getTxnReq.params.some((p) => p.key === 'verbose' && p.value === '1')).toBe(true);
      expect(getTxnReq.pathParams).toBeDefined();
      expect(getTxnReq.pathParams).toHaveLength(1);
      expect(getTxnReq.pathParams![0].key).toBe('txnId');
      expect(getTxnReq.pathParams![0].value).toBe('txn_99999');
      expect(getTxnReq.pathParams![0].description).toBe('Transaction Identifier');

      const healthReq = result.requests.find((r) => r.name === 'Health Check')!;
      expect(healthReq).toBeDefined();
      expect(healthReq.method).toBe('GET');
      expect(healthReq.url).toBe('https://api.example.com/health');
      expect(healthReq.folderId).toBeUndefined();
    });

    it('throws error for invalid format', () => {
      expect(() => parsePostmanCollection({}, 'proj-1')).toThrow('Invalid Postman Collection format');
    });
  });

  describe('exportToPostmanCollection', () => {
    it('exports folders and requests to standard Postman v2.1 collection format', () => {
      const folders: ApiFolder[] = [
        { id: 'f-1', name: 'Users', project_id: 'proj-1', sort: 0 },
      ];
      const requests: ApiRequestItem[] = [
        {
          id: 'r-1',
          name: 'Get User List',
          method: 'GET',
          url: 'https://api.test.com/users/:id?page=1',
          folderId: 'f-1',
          folder_id: 'f-1',
          params: [{ id: 'p-1', key: 'page', value: '1', enabled: true }],
          pathParams: [{ id: 'pp-1', key: 'id', value: 'u123', description: 'User ID', enabled: true }],
          headers: [{ id: 'h-1', key: 'Accept', value: 'application/json', enabled: true }],
          authType: 'bearer',
          authData: { bearerToken: 'token_123' },
          params_count: 1,
        } as any,
        {
          id: 'r-2',
          name: 'Ping Root',
          method: 'GET',
          url: 'https://api.test.com/ping',
          params: [],
          headers: [],
        },
      ];

      const exported = exportToPostmanCollection('My Great API', folders, requests, 'API for Testing');

      expect(exported.info.name).toBe('My Great API');
      expect(exported.info.schema).toBe('https://schema.getpostman.com/json/collection/v2.1.0/collection.json');
      expect(exported.item).toHaveLength(2); // 1 folder and 1 root request

      const folderItem = exported.item.find((i) => i.name === 'Users')!;
      expect(folderItem.item).toHaveLength(1);
      expect(folderItem.item![0].name).toBe('Get User List');
      expect(folderItem.item![0].request?.method).toBe('GET');
      const reqUrl = folderItem.item![0].request?.url as any;
      expect(reqUrl?.variable).toBeDefined();
      expect(reqUrl?.variable![0].key).toBe('id');
      expect(reqUrl?.variable![0].value).toBe('u123');

      const rootReqItem = exported.item.find((i) => i.name === 'Ping Root')!;
      expect(rootReqItem.request?.method).toBe('GET');
    });
  });

  describe('parseCurlCommand', () => {
    it('parses cURL command with method, headers, and JSON body while omitting redundant default Content-Type', () => {
      const curl = `curl -X POST https://api.example.com/v1/auth/login \\
        -H "Content-Type: application/json" \\
        -H "Accept: application/json" \\
        -d '{"email":"user@example.com","password":"secretpassword"}'`;

      const req = parseCurlCommand(curl, 'proj-1');

      expect(req.method).toBe('POST');
      expect(req.url).toBe('https://api.example.com/v1/auth/login');
      expect(req.headers.some((h) => h.key.toLowerCase() === 'content-type')).toBe(false);
      expect(req.headers.some((h) => h.key === 'Accept' && h.value === 'application/json')).toBe(true);
      expect(req.bodyType).toBe('json');
      expect(req.body?.json).toContain('user@example.com');
    });

    it('preserves full multiline JSON payload containing escaped single quotes (\\x27\\x27) and flags like -i', () => {
      const curl = `curl -i -X POST "https://api.kodahq.cloud/releases/publish" \\
  -H "Content-Type: application/json" \\
  -H "X-Release-Secret: <RELEASE_PUBLISH_SECRET>" \\
  -d '{
    "version": "0.1.0",
    "title": "Koda API Desktop v0.1.0",
    "changelog": "### What'\\''s New in v0.1.0\\n\\n- Initial app version of Koda API Desktop",
    "is_latest": true,
    "downloads": [
      {
        "platform": "linux",
        "arch": "x64",
        "package_type": "deb",
        "file_name": "koda-api_0.1.0_linux_amd64.deb"
      },
      {
        "platform": "windows",
        "arch": "arm64",
        "package_type": "exe",
        "file_name": "koda-api-0.1.0-windows-arm64-installer.exe"
      }
    ]
  }'`;

      const req = parseCurlCommand(curl, 'proj-1');

      expect(req.method).toBe('POST');
      expect(req.url).toBe('https://api.kodahq.cloud/releases/publish');
      expect(req.headers.some((h) => h.key === 'X-Release-Secret' && h.value === '<RELEASE_PUBLISH_SECRET>')).toBe(true);
      expect(req.headers.some((h) => h.key.toLowerCase() === 'content-type')).toBe(false);
      expect(req.bodyType).toBe('json');
      expect(req.bodyContent).toContain("What's New in v0.1.0");
      expect(req.bodyContent).toContain('koda-api-0.1.0-windows-arm64-installer.exe');
      const parsedBody = JSON.parse(req.bodyContent || '{}');
      expect(parsedBody.version).toBe('0.1.0');
      expect(parsedBody.downloads).toHaveLength(2);
    });

    it('keeps manual Content-Type when it differs from the default body Content-Type', () => {
      const curl = `curl -X POST https://api.example.com/v1/items \\
        -H "Content-Type: application/vnd.api+json" \\
        -d '{"data":{"type":"items"}}'`;

      const req = parseCurlCommand(curl, 'proj-1');

      expect(req.bodyType).toBe('json');
      expect(req.headers.some((h) => h.key === 'Content-Type' && h.value === 'application/vnd.api+json')).toBe(true);
    });

    it('parses double-quoted JSON payloads with escaped quotes', () => {
      const curl = `curl -X POST https://api.example.com/items -d "{\\"name\\":\\"test\\"}"`;

      const req = parseCurlCommand(curl, 'proj-1');

      expect(req.bodyType).toBe('json');
      expect(JSON.parse(req.bodyContent || '{}')).toEqual({ name: 'test' });
    });

    it('parses cURL with Basic Auth, query parameters, and path variables', () => {
      const curl = `curl -u "admin:secret123" "https://api.example.com/items/:itemId?q=koda&limit=10"`;

      const req = parseCurlCommand(curl, 'proj-1');

      expect(req.method).toBe('GET');
      expect(req.url).toBe('https://api.example.com/items/:itemId?q=koda&limit=10');
      expect(req.params.some((p) => p.key === 'q' && p.value === 'koda')).toBe(true);
      expect(req.params.some((p) => p.key === 'limit' && p.value === '10')).toBe(true);
      expect(req.pathParams).toHaveLength(1);
      expect(req.pathParams![0].key).toBe('itemId');
      expect(req.authType).toBe('basic');
      expect(req.authData?.username).toBe('admin');
      expect(req.authData?.password).toBe('secret123');
    });

    it('parses cURL with Bearer token header', () => {
      const curl = `curl -H "Authorization: Bearer my_jwt_token_xyz" https://api.example.com/me`;

      const req = parseCurlCommand(curl, 'proj-1');

      expect(req.method).toBe('GET');
      expect(req.authType).toBe('bearer');
      expect(req.authData?.bearerToken).toBe('my_jwt_token_xyz');
    });

    it('throws error for invalid cURL command', () => {
      expect(() => parseCurlCommand('invalid command', 'proj-1')).toThrow('Input is not a valid cURL command');
    });
  });

  describe('parseKodaCollection & parseAnyCollection', () => {
    it('parses native Koda API backup file (.koda.json)', () => {
      const kodaJson = {
        version: '1.0',
        exportedAt: '2026-09-03T10:00:00.000Z',
        project: {
          name: 'My Koda API Project',
        },
        folders: [
          { id: 'old-f1', name: 'Users Folder', parent_id: '', sort: 0 },
          { id: 'old-f2', name: 'Sub Folder', parent_id: 'old-f1', sort: 1 },
        ],
        requests: [
          {
            id: 'old-r1',
            name: 'Get Users',
            method: 'GET',
            url: 'https://api.kodahq.cloud/users',
            folder_id: 'old-f1',
            protocol: 'rest',
          },
          {
            id: 'old-r2',
            name: 'Root Health',
            method: 'GET',
            url: 'https://api.kodahq.cloud/health',
            protocol: 'rest',
          },
        ],
        environments: [
          {
            id: 'old-env-1',
            name: 'local',
            color: '#00d85e',
            variables: [
              { id: 'old-var-1', key: 'url', value: 'http://localhost:5000/v1', enabled: true },
            ],
          },
        ],
      };

      const result = parseKodaCollection(kodaJson, 'proj-dest-100');

      expect(result.projectName).toBe('My Koda API Project');
      expect(result.folders).toHaveLength(2);
      expect(result.requests).toHaveLength(2);
      expect(result.environments).toHaveLength(1);
      expect(result.environments[0].id).not.toBe('old-env-1');
      expect(result.environments[0].project_id).toBe('proj-dest-100');
      expect(result.environments[0].name).toBe('local');
      expect(result.environments[0].variables[0].id).not.toBe('old-var-1');
      expect(result.environments[0].variables[0].key).toBe('url');
      expect(result.environments[0].variables[0].value).toBe('http://localhost:5000/v1');

      // Verify IDs are regenerated to prevent collision
      expect(result.folders[0].id).not.toBe('old-f1');
      expect(result.folders[1].id).not.toBe('old-f2');
      // Sub folder parentId correctly remapped
      expect(result.folders[1].parentId).toBe(result.folders[0].id);

      // Request folder_id correctly remapped
      const userReq = result.requests.find((r) => r.name === 'Get Users')!;
      expect(userReq.folder_id).toBe(result.folders[0].id);

      const healthReq = result.requests.find((r) => r.name === 'Root Health')!;
      expect(healthReq.folder_id).toBeUndefined();
    });

    it('parseAnyCollection auto-detects Koda API format vs Postman format', () => {
      const kodaBackup = {
        version: '1.0',
        project: { name: 'Auto Koda API' },
        folders: [{ id: 'f-1', name: 'Auth' }],
        requests: [{ id: 'r-1', name: 'Login', method: 'POST', url: 'https://api.com/login' }],
      };
      const postmanBackup = {
        info: { name: 'Auto Postman' },
        item: [{ name: 'Test Req', request: { method: 'GET', url: 'https://api.com' } }],
      };

      const parsedKoda = parseAnyCollection(kodaBackup, 'proj-1');
      expect(parsedKoda.format).toBe('koda');
      expect(parsedKoda.projectName).toBe('Auto Koda API');
      expect(parsedKoda.folders).toHaveLength(1);

      const parsedPostman = parseAnyCollection(postmanBackup, 'proj-1');
      expect(parsedPostman.format).toBe('postman');
      expect(parsedPostman.projectName).toBe('Auto Postman');
      expect(parsedPostman.requests).toHaveLength(1);

      expect(() => parseAnyCollection({ invalid: true }, 'proj-1')).toThrow(
        'Unrecognized format'
      );
    });
  });
});
