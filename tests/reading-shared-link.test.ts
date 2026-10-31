import { describe, expect, it } from 'vitest';
import { parseReadingSharedLink as accepted } from '@libs/reading/shared-input';

describe('native shared link contract', () => {
  it('accepts only web URLs for incoming share payloads', () => {
    expect(accepted('https://example.com/article')).toBe('https://example.com/article');
    expect(accepted('javascript:alert(1)')).toBeNull();
    expect(accepted('readingassistant://auth/callback')).toBeNull();
  });
});
