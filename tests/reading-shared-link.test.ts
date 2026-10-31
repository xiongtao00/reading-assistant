import { describe, expect, it } from 'vitest';
import { parseReadingSharedLink as accepted } from '@libs/reading/shared-input';

describe('native shared link contract', () => {
  it('accepts a single web URL wrapped by the share extension', () => {
    expect(accepted('readingassistant://share/?url=https%3A%2F%2Fexample.com%2Fa%3Fx%3D1')).toBe('https://example.com/a?x=1');
    for (const raw of [
      'readingassistant://share/?url=javascript%3Aalert(1)',
      'readingassistant://share/?url=https://example.com&url=https://other.com',
      'readingassistant://share/?url=https://example.com&file=file:///tmp/book.pdf',
      'readingassistant://share/?url=https://user:password@example.com',
      'readingassistant://share/?url=https://example.com#fragment',
    ]) expect(accepted(raw)).toBeNull();
  });
  it('accepts only web URLs for incoming share payloads', () => {
    expect(accepted('https://example.com/article')).toBe('https://example.com/article');
    expect(accepted('javascript:alert(1)')).toBeNull();
    expect(accepted('readingassistant://auth/callback')).toBeNull();
  });
});
