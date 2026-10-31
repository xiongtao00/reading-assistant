import { describe, expect, it } from 'vitest';
import { parseReadingAuthCallback } from '@libs/reading/auth-callback';

describe('native reading auth callback', () => {
  it('accepts only the expected callback and state', () => {
    expect(parseReadingAuthCallback('readingassistant://auth/callback?state=s1&code=ccccccccccccccccccccccccccccccccccccccccccc', 's1')).toEqual({ code: 'ccccccccccccccccccccccccccccccccccccccccccc', state: 's1' });
    expect(parseReadingAuthCallback('readingassistant://auth/callback?state=s2&code=ccccccccccccccccccccccccccccccccccccccccccc', 's1')).toBeNull();
  });

  it('rejects malformed or unsafe callback URLs', () => {
    expect(parseReadingAuthCallback('https://auth/callback?state=s1&code=ccccccccccccccccccccccccccccccccccccccccccc', 's1')).toBeNull();
    expect(parseReadingAuthCallback('readingassistant://other/callback?state=s1&code=ccccccccccccccccccccccccccccccccccccccccccc', 's1')).toBeNull();
    expect(parseReadingAuthCallback('readingassistant://auth/callback?state=s1&code=' + 'x'.repeat(4097), 's1')).toBeNull();
    expect(parseReadingAuthCallback('not a url', 's1')).toBeNull();
  });
});
