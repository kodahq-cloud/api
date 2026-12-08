import { describe, it, expect } from 'vitest';
import { buildBackendAuthPayload } from './authPayload';

describe('buildBackendAuthPayload', () => {
  const sub = (s: string) => s.replace('{{KEY}}', 'resolved-key');

  it('returns undefined for frontend-handled auth types', () => {
    expect(buildBackendAuthPayload({ type: 'bearer', token: 'abc' }, sub)).toBeUndefined();
    expect(buildBackendAuthPayload({ type: 'none' }, sub)).toBeUndefined();
  });

  it('builds awsv4 payload with variable substitution', () => {
    const res = buildBackendAuthPayload(
      {
        type: 'awsv4',
        awsv4: {
          accessKeyId: '{{KEY}}',
          secretAccessKey: 'sec',
          region: 'ap-southeast-1',
          service: 's3',
        },
      },
      sub
    );
    expect(res).toEqual({
      type: 'awsv4',
      awsv4: {
        access_key_id: 'resolved-key',
        secret_access_key: 'sec',
        region: 'ap-southeast-1',
        service: 's3',
        session_token: '',
      },
    });
  });

  it('builds digest, ntlm, hawk, and oauth1 payloads', () => {
    expect(buildBackendAuthPayload({ type: 'digest', digest: { username: 'u', password: 'p' } }, sub)?.type).toBe('digest');
    expect(buildBackendAuthPayload({ type: 'ntlm', ntlm: { username: 'u', password: 'p', domain: 'D' } }, sub)?.type).toBe('ntlm');
    expect(buildBackendAuthPayload({ type: 'hawk', hawk: { authId: 'id', authKey: 'k' } }, sub)?.type).toBe('hawk');
    expect(buildBackendAuthPayload({ type: 'oauth1', oauth1: { consumerKey: 'ck', consumerSecret: 'cs' } }, sub)?.type).toBe('oauth1');
  });
});
