import { describe, it, expect } from 'vitest';
import {
  parseUrlParts,
  parseQueryStringToParams,
  syncQueryParamsWithUrl,
  syncUrlWithQueryParams,
} from './queryParams';

describe('queryParams utility', () => {
  it('parses URL into baseUrl, queryString, and hash', () => {
    const parts1 = parseUrlParts('https://api.example.com/v1/users?page=1&limit=10#details');
    expect(parts1.baseUrl).toBe('https://api.example.com/v1/users');
    expect(parts1.queryString).toBe('page=1&limit=10');
    expect(parts1.hash).toBe('#details');

    const parts2 = parseUrlParts('http://localhost:8080/api/items');
    expect(parts2.baseUrl).toBe('http://localhost:8080/api/items');
    expect(parts2.queryString).toBe('');
    expect(parts2.hash).toBe('');
  });

  it('parses query string with variables without mangling', () => {
    const params = parseQueryStringToParams('page={{page}}&limit=10&search=john%20doe&flag');
    expect(params).toHaveLength(4);
    expect(params[0].key).toBe('page');
    expect(params[0].value).toBe('{{page}}');
    expect(params[1].key).toBe('limit');
    expect(params[1].value).toBe('10');
    expect(params[2].key).toBe('search');
    expect(params[2].value).toBe('john%20doe');
    expect(params[3].key).toBe('flag');
    expect(params[3].value).toBe('');
  });

  it('syncQueryParamsWithUrl updates params from URL', () => {
    const url = 'https://api.example.com?page=1&limit=10';
    const synced = syncQueryParamsWithUrl(url, []);
    expect(synced).toHaveLength(2);
    expect(synced[0].key).toBe('page');
    expect(synced[0].value).toBe('1');
    expect(synced[1].key).toBe('limit');
    expect(synced[1].value).toBe('10');
  });

  it('syncUrlWithQueryParams updates URL from params', () => {
    const url = 'https://api.example.com/items';
    const params = [
      { id: '1', key: 'page', value: '1', enabled: true },
      { id: '2', key: 'limit', value: '10', enabled: true },
      { id: '3', key: 'disabledParam', value: 'xyz', enabled: false },
      { id: '4', key: '', value: '', enabled: true },
    ];
    const newUrl = syncUrlWithQueryParams(url, params);
    expect(newUrl).toBe('https://api.example.com/items?page=1&limit=10');
  });

  it('syncUrlWithQueryParams handles removing all params', () => {
    const url = 'https://api.example.com/items?page=1&limit=10';
    const params = [
      { id: '1', key: '', value: '', enabled: true },
    ];
    const newUrl = syncUrlWithQueryParams(url, params);
    expect(newUrl).toBe('https://api.example.com/items');
  });

  it('preserves hash fragments when syncing URL with params', () => {
    const url = 'http://localhost/api?old=1#section';
    const params = [
      { id: '1', key: 'page', value: '2', enabled: true },
    ];
    const newUrl = syncUrlWithQueryParams(url, params);
    expect(newUrl).toBe('http://localhost/api?page=2#section');
  });
});
