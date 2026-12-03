import { describe, it, expect } from 'vitest';
import { extractPathVariables, syncPathParamsWithUrl } from './pathVariables';

describe('pathVariables utility', () => {
  it('extracts path variables starting with colon', () => {
    const url = 'https://api.example.com/v1/users/:userId/posts/:postId';
    const vars = extractPathVariables(url);
    expect(vars).toEqual(['userId', 'postId']);
  });

  it('ignores port numbers like :8080 or :3000', () => {
    const url = 'http://localhost:8080/api/v1/items/:itemId';
    const vars = extractPathVariables(url);
    expect(vars).toEqual(['itemId']);
  });

  it('ignores query parameters after question mark', () => {
    const url = 'https://api.example.com/users/:id?filter=:not_a_path_var';
    const vars = extractPathVariables(url);
    expect(vars).toEqual(['id']);
  });

  it('syncs path params preserving existing values', () => {
    const url = 'https://api.example.com/users/:userId/posts/:postId';
    const initial = [
      { id: '1', key: 'userId', value: '123', description: 'User identifier', enabled: true },
      { id: '2', key: 'oldParam', value: 'xyz', description: '', enabled: true },
    ];
    const synced = syncPathParamsWithUrl(url, initial);
    expect(synced).toHaveLength(2);
    expect(synced[0]).toEqual({
      id: '1',
      key: 'userId',
      value: '123',
      description: 'User identifier',
      enabled: true,
    });
    expect(synced[1].key).toBe('postId');
    expect(synced[1].value).toBe('');
  });
});
