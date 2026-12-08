import { describe, it, expect } from 'vitest';
import { computeLineDiff } from './responseDiff';

describe('responseDiff', () => {
  it('computes line-level diff for JSON responses', () => {
    const base = '{"id":1,"name":"Alice","role":"user"}';
    const curr = '{"id":1,"name":"Alice","role":"admin","active":true}';
    const diff = computeLineDiff(base, curr);

    expect(diff.some((d) => d.type === 'removed' && d.text.includes('"user"'))).toBe(true);
    expect(diff.some((d) => d.type === 'added' && d.text.includes('"admin"'))).toBe(true);
    expect(diff.some((d) => d.type === 'added' && d.text.includes('"active": true'))).toBe(true);
    expect(diff.some((d) => d.type === 'equal' && d.text.includes('"Alice"'))).toBe(true);
  });
});
