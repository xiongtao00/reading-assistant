import { describe, expect, it, vi } from 'vitest';
import { createReadingAuthFetch, createReadingRemoteFetch, isReadingAuthRequest, readingApiOrigin } from '@libs/reading/auth-request';

describe('native credential request boundary', () => {
  const base = 'https://reader.example/app';
  it('routes bundled reading requests to the configured API with no cookies', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response());
    const request = createReadingRemoteFetch(fetcher, 'capacitor://localhost/', 'https://api.example', () => 'token');
    await request('/api/reading/books?trash=1');
    expect(String(fetcher.mock.calls[0][0])).toBe('https://api.example/api/reading/books?trash=1');
    expect(fetcher.mock.calls[0][1]?.credentials).toBe('omit');
    expect(new Headers(fetcher.mock.calls[0][1]?.headers).get('Authorization')).toBe('Bearer token');
    await request('https://evil.example/api/reading/books');
    expect(fetcher.mock.calls[1][1]?.headers).toBeUndefined();
    await request('/assets/pdf.worker.js');
    expect(fetcher.mock.calls[2][0]).toBe('/assets/pdf.worker.js');
  });
  it.each(['http://api.example', 'https://user:pass@api.example', 'https://api.example/path', 'https://api.example?key=secret'])('rejects invalid API origin %s', origin => {
    expect(() => readingApiOrigin(origin)).toThrow('invalid_reading_api_origin');
  });
  it('uses the current credential and stops authorizing after it is cleared', async () => {
    let token: string | null = null;
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response());
    const request = createReadingAuthFetch(fetcher, base, () => token);
    await request('/api/reading/books');
    expect(fetcher.mock.calls[0][1]?.headers).toBeUndefined();
    token = 'new-token';
    await request('/api/reading/books');
    expect(new Headers(fetcher.mock.calls[1][1]?.headers).get('Authorization')).toBe('Bearer new-token');
    expect(new Headers(fetcher.mock.calls[1][1]?.headers).get('X-Reading-Protocol')).toBe('1');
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
