import { ApiRequestItem, AuthConfig, Environment } from '../types/request';

const SENSITIVE_HEADER_NAMES = new Set([
  'authorization',
  'proxy-authorization',
  'x-api-key',
  'api-key',
  'x-auth-token',
  'cookie',
  'set-cookie',
]);

function sanitizeAuthConfig(auth?: AuthConfig): AuthConfig | undefined {
  if (!auth) return undefined;

  return {
    ...auth,
    ...(auth.token !== undefined ? { token: '' } : {}),
    ...(auth.password !== undefined ? { password: '' } : {}),
    ...(auth.apiValue !== undefined ? { apiValue: '' } : {}),
    ...(auth.bearer ? { bearer: { ...auth.bearer, token: '' } } : {}),
    ...(auth.basic ? { basic: { ...auth.basic, password: '' } } : {}),
    ...(auth.oauth2
      ? {
          oauth2: {
            ...auth.oauth2,
            accessToken: '',
            clientSecret: '',
            ...(auth.oauth2.password !== undefined ? { password: '' } : {}),
          },
        }
      : {}),
  };
}

/**
 * Returns cloned requests with sensitive auth credentials and auth headers redacted.
 */
export function sanitizeRequestsForExport(requests: ApiRequestItem[]): ApiRequestItem[] {
  return requests.map((req) => ({
    ...req,
    headers: (req.headers || []).map((h) =>
      SENSITIVE_HEADER_NAMES.has((h.key || '').trim().toLowerCase())
        ? { ...h, value: '' }
        : { ...h }
    ),
    ...(req.authData
      ? {
          authData: {
            ...req.authData,
            ...(req.authData.bearerToken !== undefined ? { bearerToken: '' } : {}),
            ...(req.authData.password !== undefined ? { password: '' } : {}),
            ...(req.authData.apiKeyValue !== undefined ? { apiKeyValue: '' } : {}),
          },
        }
      : {}),
    ...(req.auth ? { auth: sanitizeAuthConfig(req.auth) } : {}),
  }));
}

/**
 * Returns cloned environments with all variable values cleared.
 */
export function sanitizeEnvironmentsForExport(environments: Environment[]): Environment[] {
  return environments.map((env) => ({
    ...env,
    variables: (env.variables || []).map((v) => ({
      ...v,
      value: '',
    })),
  }));
}
