import { describe, expect, it } from 'vitest';

describe('native shared link contract', () => {
  it('accepts only web URLs for incoming share payloads', () => {
    const accepted = (raw: string) => {
      try { const url = new URL(raw); return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null; } catch { return null; }
    };
    expect(accepted('https://example.com/article')).toBe('https://example.com/article');
    expect(accepted('javascript:alert(1)')).toBeNull();
    expect(accepted('readingassistant://auth/callback')).toBeNull();
  });
});
