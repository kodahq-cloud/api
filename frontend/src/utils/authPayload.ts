import { AuthConfig } from '../types/request';

export interface BackendAuthPayload {
  type: string;
  awsv4?: {
    access_key_id: string;
    secret_access_key: string;
    region: string;
    service: string;
    session_token: string;
  };
  digest?: {
    username: string;
    password: string;
  };
  ntlm?: {
    username: string;
    password: string;
    domain: string;
    workstation: string;
  };
  hawk?: {
    auth_id: string;
    auth_key: string;
    algorithm: string;
    ext: string;
    app: string;
    dlg: string;
  };
  oauth1?: {
    consumer_key: string;
    consumer_secret: string;
    token: string;
    token_secret: string;
    signature_method: string;
    realm: string;
  };
}

export function buildBackendAuthPayload(
  auth: AuthConfig | undefined,
  substitute: (val: string) => string
): BackendAuthPayload | undefined {
  if (!auth?.type) return undefined;
  const type = auth.type.toLowerCase();

  switch (type) {
    case 'awsv4':
      if (!auth.awsv4) return undefined;
      return {
        type: 'awsv4',
        awsv4: {
          access_key_id: substitute(auth.awsv4.accessKeyId || ''),
          secret_access_key: substitute(auth.awsv4.secretAccessKey || ''),
          region: substitute(auth.awsv4.region || 'us-east-1'),
          service: substitute(auth.awsv4.service || 'execute-api'),
          session_token: substitute(auth.awsv4.sessionToken || ''),
        },
      };
    case 'digest':
      return {
        type: 'digest',
        digest: {
          username: substitute(auth.digest?.username ?? auth.username ?? ''),
          password: substitute(auth.digest?.password ?? auth.password ?? ''),
        },
      };
    case 'ntlm':
      return {
        type: 'ntlm',
        ntlm: {
          username: substitute(auth.ntlm?.username ?? auth.username ?? ''),
          password: substitute(auth.ntlm?.password ?? auth.password ?? ''),
          domain: substitute(auth.ntlm?.domain || ''),
          workstation: substitute(auth.ntlm?.workstation || ''),
        },
      };
    case 'hawk':
      if (!auth.hawk) return undefined;
      return {
        type: 'hawk',
        hawk: {
          auth_id: substitute(auth.hawk.authId || ''),
          auth_key: substitute(auth.hawk.authKey || ''),
          algorithm: auth.hawk.algorithm || 'sha256',
          ext: substitute(auth.hawk.ext || ''),
          app: substitute(auth.hawk.app || ''),
          dlg: substitute(auth.hawk.dlg || ''),
        },
      };
    case 'oauth1':
      if (!auth.oauth1) return undefined;
      return {
        type: 'oauth1',
        oauth1: {
          consumer_key: substitute(auth.oauth1.consumerKey || ''),
          consumer_secret: substitute(auth.oauth1.consumerSecret || ''),
          token: substitute(auth.oauth1.token || ''),
          token_secret: substitute(auth.oauth1.tokenSecret || ''),
          signature_method: auth.oauth1.signatureMethod || 'HMAC-SHA1',
          realm: substitute(auth.oauth1.realm || ''),
        },
      };
    default:
      return undefined;
  }
}
