import { LocalWorkspace, LocalProject } from './workspace';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'QUERY' | 'DELETE' | 'HEAD' | 'OPTIONS';

export type RequestProtocol = 'rest' | 'graphql' | 'grpc' | 'websocket' | 'sse' | 'socketio' | 'mqtt';

export type RailTabType = 'request' | 'history' | 'activity' | 'import';

export type AuthType =
  | 'none'
  | 'bearer'
  | 'basic'
  | 'apikey'
  | 'oauth2'
  | 'awsv4'
  | 'digest'
  | 'ntlm'
  | 'hawk'
  | 'oauth1';

export type BodyType = 'none' | 'json' | 'xml' | 'form-data' | 'x-www-form-urlencoded' | 'raw' | 'graphql' | 'binary';

export interface KeyValuePair {
  id: string;
  key: string;
  value: string;
  type?: 'text' | 'file';
  fileName?: string;
  fileData?: string;
  description?: string;
  enabled: boolean;
}

export type OAuth2GrantType = 'client_credentials' | 'password' | 'authorization_code' | 'implicit';

export interface OAuth2Config {
  grantType: OAuth2GrantType;
  accessToken?: string;
  headerPrefix?: string;
  authUrl?: string;
  tokenUrl?: string;
  clientId?: string;
  clientSecret?: string;
  scope?: string;
  state?: string;
  username?: string;
  password?: string;
  pkce?: boolean;
  codeChallengeMethod?: 'S256' | 'plain';
}

export interface AuthConfig {
  type: AuthType;
  token?: string;
  username?: string;
  password?: string;
  apiKey?: any;
  apiValue?: string;
  addTo?: 'header' | 'query';
  headerPrefix?: string;
  bearer?: {
    token: string;
  };
  basic?: {
    username: string;
    password: string;
  };
  oauth2?: OAuth2Config;
  awsv4?: {
    accessKeyId: string;
    secretAccessKey: string;
    region: string;
    service: string;
    sessionToken?: string;
  };
  digest?: {
    username: string;
    password: string;
  };
  ntlm?: {
    username: string;
    password: string;
    domain?: string;
    workstation?: string;
  };
  hawk?: {
    authId: string;
    authKey: string;
    algorithm?: 'sha256' | 'sha1';
    ext?: string;
    app?: string;
    dlg?: string;
  };
  oauth1?: {
    consumerKey: string;
    consumerSecret: string;
    token?: string;
    tokenSecret?: string;
    signatureMethod?: 'HMAC-SHA1' | 'HMAC-SHA256' | 'PLAINTEXT';
    realm?: string;
  };
}

export interface BodyConfig {
  type: BodyType;
  raw?: string;
  rawType?: 'json' | 'text' | 'xml' | 'html' | 'javascript';
  json?: string;
  formData?: KeyValuePair[];
  urlEncoded?: KeyValuePair[];
  urlencoded?: KeyValuePair[];
  graphqlQuery?: string;
  graphqlVariables?: string;
  graphql?: {
    query: string;
    variables: string;
    operationName?: string;
  };
  binary?: {
    fileName: string;
    fileData?: string;
    filePath?: string;
  };
}

export interface MockResponseHeader {
  key: string;
  value: string;
  enabled: boolean;
}

export type MockMatchTarget = 'query' | 'header' | 'path' | 'body_json' | 'body_text';

export type MockMatchOperator =
  | 'equals'
  | 'not_equals'
  | 'contains'
  | 'not_contains'
  | 'regex'
  | 'exists'
  | 'not_exists';

export type MockMatchMode = 'all' | 'any';

export interface MockMatchRule {
  id: string;
  enabled: boolean;
  target: MockMatchTarget;
  key: string;
  operator: MockMatchOperator;
  value: string;
}

export interface MockResponse {
  id: string;
  name: string;
  enabled: boolean;
  status: number;
  headers: MockResponseHeader[];
  body: string;
  delayMs: number;
  matchMode?: MockMatchMode;
  matchRules?: MockMatchRule[];
}

export interface ApiRequestItem {
  id: string;
  name: string;
  description?: string;
  project_id?: string;
  protocol?: RequestProtocol;
  type?: string;
  method: HttpMethod;
  url: string;
  folderId?: string;
  folder_id?: string;
  params: KeyValuePair[];
  pathParams?: KeyValuePair[];
  headers: KeyValuePair[];
  authType?: AuthType;
  authData?: {
    bearerToken?: string;
    username?: string;
    password?: string;
    apiKeyName?: string;
    apiKeyValue?: string;
    apiKeyAddTo?: 'header' | 'query';
  };
  auth?: AuthConfig;
  bodyType?: BodyType;
  bodyContent?: string;
  body?: BodyConfig;
  preRequestScript?: string;
  testScript?: string;
  /** Mock server responses, in priority order (first enabled one is served). */
  mockResponses?: MockResponse[];
  socketioConfig?: {
    namespace?: string;
    path?: string;
    authJson?: string;
    eventName?: string;
    payloadJson?: string;
  };
  mqttConfig?: {
    clientId?: string;
    username?: string;
    password?: string;
    subTopic?: string;
    pubTopic?: string;
    pubQos?: number;
    pubRetain?: boolean;
    pubPayload?: string;
  };
  sort?: number;
  isDraft?: boolean;
}

export interface ApiFolder {
  id: string;
  name: string;
  project_id?: string;
  parentId?: string;
  parent_id?: string;
  sort?: number;
  isExpanded?: boolean;
}

export interface EnvironmentVariable {
  id: string;
  key: string;
  value: string;
  enabled: boolean;
}

export interface Environment {
  id: string;
  name: string;
  color: string;
  project_id?: string;
  variables: EnvironmentVariable[];
  values?: any[];
}

export interface ApiResponseData {
  status: number;
  statusText: string;
  timeMs: number;
  sizeBytes: number;
  headers: Record<string, string>;
  cookies: Record<string, string>;
  body: string;
  isJson: boolean;
}

export type ApiResponseState = ApiResponseData;

export interface VariableHoverState {
  varName: string;
  editValue: string;
  anchorEl: HTMLElement;
  type?: 'env' | 'path';
}

export interface CookieItem {
  id: string;
  domain: string;
  name: string;
  value: string;
  path: string;
  expires?: string;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: 'Lax' | 'Strict' | 'None' | string;
  createdAt?: string;
}

export interface HistoryItem {
  id: string;
  projectId?: string;
  workspaceId?: string;
  requestId?: string;
  name: string;
  method: HttpMethod | string;
  url: string;
  status: number;
  statusText?: string;
  timeMs: number;
  sizeBytes?: number;
  requestData?: string;
  responseData?: string;
  timestamp?: string;
  createdAt?: string;
}

export interface HeaderSuggestion {
  value: string;
  description?: string;
  category?: string;
}

export type HeaderSuggestionItem = HeaderSuggestion | string;
