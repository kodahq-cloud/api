import { describe, it, expect } from 'vitest';
import { stripJsonComments } from './jsonComments';

describe('stripJsonComments', () => {
  it('strips // comments while keeping valid JSON and URLs in strings intact', () => {
    const input = `{
    "username": "user_trial1",
    // "username": "yuni_a",
    "password": "Tri@lN@bat!2026",
    // "password": "WULT1"
    "url": "https://example.com/api//v1"
}`;

    const stripped = stripJsonComments(input);
    const parsed = JSON.parse(stripped);
    expect(parsed).toEqual({
      username: 'user_trial1',
      password: 'Tri@lN@bat!2026',
      url: 'https://example.com/api//v1',
    });
  });

  it('handles trailing commas left behind when last property is commented out', () => {
    const input = `{
    "username": "user_trial1",
    "password": "Tri@lN@bat!2026",
    // "extra": "ignored"
}`;

    const parsed = JSON.parse(stripJsonComments(input));
    expect(parsed).toEqual({
      username: 'user_trial1',
      password: 'Tri@lN@bat!2026',
    });
  });

  it('strips /* ... */ block comments', () => {
    const input = `{
    /* block comment */
    "a": 1
}`;
    expect(JSON.parse(stripJsonComments(input))).toEqual({ a: 1 });
  });
});
