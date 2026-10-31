import { describe, expect, it } from 'vitest';

describe('native shared file contract', () => {
  it('accepts only the reader share scheme and local file payload', () => {
    const parse = (raw: string) => {
      try {
        const url = new URL(raw);
        return url.protocol === 'readingassistant:' && url.hostname === 'share' && url.pathname === '/' && url.searchParams.get('file')?.startsWith('file://') ? url.searchParams.get('file') : null;
      } catch { return null; }
    };
    expect(parse('readingassistant://share/?file=file%3A%2F%2Ftmp%2Fbook.pdf&name=book.pdf')).toBe('file://tmp/book.pdf');
    expect(parse('readingassistant://share/?file=https%3A%2F%2Fevil.example%2Fbook.pdf')).toBeNull();
    expect(parse('readingassistant://auth/callback?file=file%3A%2F%2Ftmp%2Fbook.pdf')).toBeNull();
  });
});
