import { describe, expect, it } from 'vitest';
import { safeAuthReturnPath } from '@libs/auth/return-path';

describe('authentication return path', () => {
  it('preserves the mobile authorization parameters', () => {
    const value = '/api/mobile/auth/start?state=abc&code_challenge=xyz&returnUrl=readingassistant%3A%2F%2Fauth%2Fcallback';
    expect(safeAuthReturnPath(value, '/en')).toBe(value);
  });
  it.each(['https://evil.example', '//evil.example', '/\\evil.example', '/\nevil.example', 'javascript:alert(1)', ''])('rejects unsafe return path %j', value => {
    expect(safeAuthReturnPath(value, '/en')).toBe('/en');
  });
});
