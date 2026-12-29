import { HeaderSuggestion, HttpMethod, ApiFolder, ApiRequestItem, HistoryItem } from '../types/request';

import { APP_VERSION } from '../version';
export { APP_VERSION };
export const DEFAULT_USER_AGENT = `KodaAPIRuntime/${APP_VERSION}`;

export const ENV_COLOR_PRESETS = ['#10b981', '#38bdf8', '#3b82f6', '#f59e0b', '#8b5cf6', '#ef4444', '#06b6d4', '#6b7280'];

export const COMMON_HEADER_KEYS: HeaderSuggestion[] = [
  { value: 'Accept', description: 'Media types acceptable for response' },
  { value: 'Accept-Charset', description: 'Character sets acceptable for response' },
  { value: 'Accept-Encoding', description: 'Acceptable content encoding (gzip, br, etc.)' },
  { value: 'Accept-Language', description: 'Acceptable human language for response' },
  { value: 'Access-Control-Allow-Credentials', description: 'Allows credentials in CORS request' },
  { value: 'Access-Control-Allow-Headers', description: 'CORS allowed request headers' },
  { value: 'Access-Control-Allow-Methods', description: 'CORS allowed HTTP methods' },
  { value: 'Access-Control-Allow-Origin', description: 'CORS allowed origin (* or specific)' },
  { value: 'Access-Control-Expose-Headers', description: 'CORS response headers browser can access' },
  { value: 'Access-Control-Max-Age', description: 'CORS preflight caching duration' },
  { value: 'Authorization', description: 'Authentication credentials for HTTP auth' },
  { value: 'Cache-Control', description: 'Directives for caching mechanisms' },
  { value: 'Connection', description: 'Controls network connection persistence' },
  { value: 'Content-Disposition', description: 'Inline or attachment filename disposition' },
  { value: 'Content-Encoding', description: 'The compression encoding of payload' },
  { value: 'Content-Language', description: 'Intended language of payload' },
  { value: 'Content-Length', description: 'Length of request body in octets' },
  { value: 'Content-Type', description: 'MIME type of the request body' },
  { value: 'Cookie', description: 'HTTP cookies sent to server' },
  { value: 'Date', description: 'Date and time message originated' },
  { value: 'ETag', description: 'Unique identifier for specific resource version' },
  { value: 'Host', description: 'Domain name of the target host' },
  { value: 'If-Match', description: 'Conditional request if ETag matches' },
  { value: 'If-Modified-Since', description: 'Conditional request if modified since date' },
  { value: 'If-None-Match', description: 'Conditional request if ETag does not match' },
  { value: 'Origin', description: 'Origin of cross-site request' },
  { value: 'Pragma', description: 'Implementation-specific directives (e.g. no-cache)' },
  { value: 'Range', description: 'Request only part of a resource' },
  { value: 'Referer', description: 'Address of previous web page' },
  { value: 'Sec-Fetch-Dest', description: 'Request destination mode' },
  { value: 'Sec-Fetch-Mode', description: 'Request mode (cors, navigate, etc.)' },
  { value: 'Sec-Fetch-Site', description: 'Request relationship to server' },
  { value: 'User-Agent', description: 'Client software identification string' },
  { value: 'X-API-Key', description: 'Custom API access key' },
  { value: 'X-Auth-Token', description: 'Custom authentication token' },
  { value: 'X-Correlation-ID', description: 'Distributed tracing identifier' },
  { value: 'X-Forwarded-For', description: 'Originating client IP via proxy' },
  { value: 'X-Forwarded-Proto', description: 'Originating protocol (http/https)' },
  { value: 'X-Request-ID', description: 'Unique request identifier' },
  { value: 'X-Requested-With', description: 'Identifies Ajax requests' },
];

export const COMMON_HEADER_VALUES: Record<string, string[]> = {
  'content-type': [
    'application/json',
    'application/xml',
    'application/x-www-form-urlencoded',
    'multipart/form-data',
    'text/plain',
    'text/html',
    'application/octet-stream',
    'application/graphql',
    'application/grpc+proto',
    'application/pdf',
    'image/png',
    'image/jpeg',
  ],
  'accept': [
    'application/json',
    '*/*',
    'application/json, text/plain, */*',
    'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'application/xml',
    'text/plain',
    'application/octet-stream',
  ],
  'authorization': [
    'Bearer {{token}}',
    'Bearer ',
    'Basic {{credentials}}',
    'Basic ',
    'ApiKey {{api_key}}',
    'Token {{token}}',
  ],
  'cache-control': [
    'no-cache',
    'no-store',
    'no-cache, no-store, must-revalidate',
    'max-age=0',
    'max-age=3600',
    'public, max-age=31536000',
    'private',
    'must-revalidate',
  ],
  'accept-encoding': [
    'gzip, deflate, br',
    'gzip, deflate, br, zstd',
    'gzip, deflate',
    'gzip',
    'br',
    'identity',
    '*',
  ],
  'accept-language': [
    'en-US,en;q=0.9',
    'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
    'en-GB,en;q=0.9',
    '*',
  ],
  'connection': [
    'keep-alive',
    'close',
    'Upgrade',
  ],
  'access-control-allow-origin': [
    '*',
    '{{origin}}',
    'null',
  ],
  'access-control-allow-methods': [
    'GET, POST, PUT, DELETE, OPTIONS, PATCH',
    'GET, POST, OPTIONS',
    'GET, POST, PUT, DELETE',
    '*',
  ],
  'access-control-allow-headers': [
    'Content-Type, Authorization, X-Requested-With',
    'Content-Type, Authorization',
    '*',
  ],
  'sec-fetch-mode': [
    'cors',
    'navigate',
    'no-cors',
    'same-origin',
  ],
  'sec-fetch-site': [
    'cross-site',
    'same-origin',
    'same-site',
    'none',
  ],
  'sec-fetch-dest': [
    'empty',
    'document',
    'image',
    'script',
    'style',
  ],
  'x-requested-with': [
    'XMLHttpRequest',
  ],
};

export const METHOD_COLORS: Record<HttpMethod, { text: string; bg: string; border: string }> = {
  GET: { text: 'text-success dark:text-success', bg: 'bg-success/15', border: 'border-success/30' },
  POST: { text: 'text-method-put dark:text-method-put', bg: 'bg-method-put/15', border: 'border-method-put/30' },
  PUT: { text: 'text-warning dark:text-warning', bg: 'bg-warning/15', border: 'border-warning/30' },
  PATCH: { text: 'text-method-patch dark:text-method-patch', bg: 'bg-method-patch/15', border: 'border-proto-grpc/30' },
  QUERY: { text: 'text-method-head dark:text-proto-sse', bg: 'bg-method-head/10', border: 'border-method-head/30' },
  DELETE: { text: 'text-destructive dark:text-destructive', bg: 'bg-destructive/15', border: 'border-destructive/30' },
  HEAD: { text: 'text-method-options', bg: 'bg-method-options/15', border: 'border-method-options/30' },
  OPTIONS: { text: 'text-method-options', bg: 'bg-method-options/15', border: 'border-method-options/30' },
};

export const getMethodColor = (method?: string): { text: string; bg: string; border: string } => {
  const m = (method?.toUpperCase() || 'GET') as HttpMethod;
  return METHOD_COLORS[m] || { text: 'text-on-surface-variant', bg: 'bg-surface-container', border: 'border-outline-variant' };
};

export const INITIAL_FOLDERS: ApiFolder[] = [];
export const INITIAL_REQUESTS: ApiRequestItem[] = [];
export const INITIAL_HISTORY: HistoryItem[] = [];

