import { describe, expect, it } from 'vitest';
import { parseReadingAuthCallback } from '@libs/reading/auth-callback';

describe('native reading auth callback', () => {
  it('accepts only the expected callback and state', () => {
    expect(parseReadingAuthCallback('readingassistant://auth/callback?state=s1&credential=c1', 's1')).toEqual({ credential: 'c1', state: 's1' });
    expect(parseReadingAuthCallback('readingassistant://auth/callback?state=s2&credential=c1', 's1')).toBeNull();
  });

  it('rejects malformed or unsafe callback URLs', () => {
    expect(parseReadingAuthCallback('https://auth/callback?state=s1&credential=c1', 's1')).toBeNull();
    expect(parseReadingAuthCallback('readingassistant://other/callback?state=s1&credential=c1', 's1')).toBeNull();
    expect(parseReadingAuthCallback('readingassistant://auth/callback?state=s1&credential=' + 'x'.repeat(4097), 's1')).toBeNull();
    expect(parseReadingAuthCallback('not a url', 's1')).toBeNull();
  });
});
