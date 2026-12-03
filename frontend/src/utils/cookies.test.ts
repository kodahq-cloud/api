import { describe, it, expect } from 'vitest';
import {
  parseSetCookieHeader,
  matchCookiesForUrl,
  formatMatchedCookiesHeader,
  splitSetCookieString,
} from './cookies';

describe('Cookie Utilities', () => {
  it('parses multiple cookies separated by newlines', () => {
    const raw = [
      'session_id=abc12345; Path=/; HttpOnly; SameSite=Lax',
      'auth_token=jwt.token.here; Path=/; Secure',
      'user_pref=dark_mode; Path=/api; Expires=Wed, 21-Oct-2030 07:28:00 GMT',
    ].join('\n');

    const parsed = parseSetCookieHeader(raw, 'example.com', '/');
    expect(parsed).toHaveLength(3);
    expect(parsed[0].name).toBe('session_id');
    expect(parsed[0].value).toBe('abc12345');
    expect(parsed[0].httpOnly).toBe(true);

    expect(parsed[1].name).toBe('auth_token');
    expect(parsed[1].value).toBe('jwt.token.here');
    expect(parsed[1].secure).toBe(true);

    expect(parsed[2].name).toBe('user_pref');
    expect(parsed[2].value).toBe('dark_mode');
    expect(parsed[2].path).toBe('/api');
  });

  it('parses 3 cookies even when joined with comma (with commas inside Expires date)', () => {
    const raw =
      'session_id=abc12345; Path=/; HttpOnly, auth_token=jwt.token.here; Path=/, user_pref=dark; Expires=Wed, 21-Oct-2030 07:28:00 GMT; Path=/';

    const parsed = parseSetCookieHeader(raw, 'localhost', '/');
    expect(parsed).toHaveLength(3);
    expect(parsed[0].name).toBe('session_id');
    expect(parsed[0].value).toBe('abc12345');
    expect(parsed[1].name).toBe('auth_token');
    expect(parsed[1].value).toBe('jwt.token.here');
    expect(parsed[2].name).toBe('user_pref');
    expect(parsed[2].value).toBe('dark');
  });

  it('defaults cookie path to root / when not specified by server', () => {
    const raw = 'my_cookie=12345';
    const parsed = parseSetCookieHeader(raw, 'api.example.com', '/');
    expect(parsed[0].path).toBe('/');
  });

  it('matches cookies across different API endpoints on the same domain', () => {
    const cookies = parseSetCookieHeader(
      'token=xyz123; Path=/\nsession=sess999; Path=/',
      'localhost',
      '/'
    );

    // Login was on /api/v1/auth/login, next request is on /api/v1/users/profile
    const matched = matchCookiesForUrl(cookies, 'http://localhost:8080/api/v1/users/profile');
    expect(matched).toHaveLength(2);
    expect(formatMatchedCookiesHeader(cookies, 'http://localhost:8080/api/v1/users/profile')).toBe(
      'token=xyz123; session=sess999'
    );
  });

  it('matches localhost and 127.0.0.1 interchangeably', () => {
    const cookies = parseSetCookieHeader('token=xyz123; Path=/', 'localhost', '/');
    const matched = matchCookiesForUrl(cookies, 'http://127.0.0.1:8080/api/test');
    expect(matched).toHaveLength(1);
    expect(matched[0].name).toBe('token');
  });
});
