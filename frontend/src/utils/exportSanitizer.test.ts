import { describe, it, expect } from 'vitest';
import { sanitizeRequestsForExport, sanitizeEnvironmentsForExport } from './exportSanitizer';
import { ApiRequestItem, Environment } from '../types/request';

describe('exportSanitizer', () => {
  it('strips sensitive headers and auth credentials without mutating original requests', () => {
    const original: ApiRequestItem[] = [
      {
        id: 'req-1',
        name: 'Auth Endpoint',
        method: 'POST',
        url: 'https://api.example.com/login',
        params: [],
        headers: [
          { id: 'h-1', key: 'Authorization', value: 'Bearer super-secret', enabled: true },
          { id: 'h-2', key: 'X-Api-Key', value: 'key-123', enabled: true },
          { id: 'h-3', key: 'Content-Type', value: 'application/json', enabled: true },
        ],
        authType: 'bearer',
        authData: {
          bearerToken: 'secret-bearer',
          password: 'secret-password',
          apiKeyValue: 'secret-apikey',
        },
        auth: {
          type: 'oauth2',
          token: 'top-secret',
          bearer: { token: 'bearer-tok' },
          basic: { username: 'admin', password: 'pw' },
          oauth2: {
            grantType: 'client_credentials',
            accessToken: 'oauth-access',
            clientSecret: 'oauth-secret',
            password: 'oauth-password',
          },
        },
      },
    ];

    const sanitized = sanitizeRequestsForExport(original);

    expect(sanitized[0].headers[0].value).toBe('');
    expect(sanitized[0].headers[1].value).toBe('');
    expect(sanitized[0].headers[2].value).toBe('application/json');
    expect(sanitized[0].authData?.bearerToken).toBe('');
    expect(sanitized[0].authData?.password).toBe('');
    expect(sanitized[0].authData?.apiKeyValue).toBe('');
    expect(sanitized[0].auth?.token).toBe('');
    expect(sanitized[0].auth?.bearer?.token).toBe('');
    expect(sanitized[0].auth?.basic?.password).toBe('');
    expect(sanitized[0].auth?.basic?.username).toBe('admin');
    expect(sanitized[0].auth?.oauth2?.accessToken).toBe('');
    expect(sanitized[0].auth?.oauth2?.clientSecret).toBe('');
    expect(sanitized[0].auth?.oauth2?.password).toBe('');

    // Original remains untouched
    expect(original[0].headers[0].value).toBe('Bearer super-secret');
    expect(original[0].auth?.oauth2?.clientSecret).toBe('oauth-secret');
  });

  it('strips environment variable values while preserving keys and enabled flags', () => {
    const envs: Environment[] = [
      {
        id: 'env-1',
        name: 'Prod',
        color: '#00d85e',
        variables: [
          { id: 'v-1', key: 'API_KEY', value: 'sk-12345', enabled: true },
          { id: 'v-2', key: 'BASE_URL', value: 'https://api.example.com', enabled: false },
        ],
      },
    ];

    const sanitized = sanitizeEnvironmentsForExport(envs);

    expect(sanitized[0].variables).toEqual([
      { id: 'v-1', key: 'API_KEY', value: '', enabled: true },
      { id: 'v-2', key: 'BASE_URL', value: '', enabled: false },
    ]);
    expect(envs[0].variables[0].value).toBe('sk-12345');
  });
});
