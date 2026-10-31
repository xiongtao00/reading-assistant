import { describe, expect, it, vi } from 'vitest';
import { createReadingAuthFetch, isReadingAuthRequest } from '@libs/reading/auth-request';

describe('native credential request boundary', () => {
  const base = 'https://reader.example/app';
  it('uses the current credential and stops authorizing after it is cleared', async () => {
    let token: string | null = null;
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response());
    const request = createReadingAuthFetch(fetcher, base, () => token);
    await request('/api/reading/books');
    expect(fetcher.mock.calls[0][1]?.headers).toBeUndefined();
    token = 'new-token';
    await request('/api/reading/books');
    expect(new Headers(fetcher.mock.calls[1][1]?.headers).get('Authorization')).toBe('Bearer new-token');
    expect(fetcher.mock.calls[1][1]?.redirect).toBe('error');
    token = null;
    await request('/api/reading/books');
    expect(fetcher.mock.calls[2][1]?.headers).toBeUndefined();
  });
  it('allows only reading API paths on the trusted origin', () => {
    expect(isReadingAuthRequest('/api/reading/books', base)).toBe(true);
    expect(isReadingAuthRequest('https://reader.example/api/reading/books', base)).toBe(true);
    expect(isReadingAuthRequest('/api/payment/initiate', base)).toBe(false);
    expect(isReadingAuthRequest('/article?url=/api/reading/books', base)).toBe(false);
  });
  it('rejects external origins, credentials and protocol changes', () => {
    expect(isReadingAuthRequest('https://evil.example/api/reading/books', base)).toBe(false);
    expect(isReadingAuthRequest('//evil.example/api/reading/books', base)).toBe(false);
    expect(isReadingAuthRequest('http://reader.example/api/reading/books', base)).toBe(false);
    expect(isReadingAuthRequest('https://user:password@reader.example/api/reading/books', base)).toBe(false);
  });
});
