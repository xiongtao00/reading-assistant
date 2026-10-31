import { describe, expect, it, vi } from 'vitest';
import { parseNativeReadingCredentials, refreshNativeReadingCredentials } from '../libs/reading/native-credential';
import { readNativeRefreshRequest } from '../libs/auth/native-refresh-request';

const credentials = { version: 1 as const, credential: 'short-access-token', refreshCredential: 'a'.repeat(43), accountId: 'account-a' };
describe('secure native credential bundle', () => {
  it('validates versioned secure storage without interpreting legacy access credentials as refresh tokens', () => {
    expect(parseNativeReadingCredentials(JSON.stringify(credentials))).toEqual(credentials);
    for (const value of ['old-access-token', '{}', '{broken', JSON.stringify({ ...credentials, refreshCredential: 'bad' }), JSON.stringify({ ...credentials, version: 2 })]) expect(parseNativeReadingCredentials(value)).toBeNull();
  });
  it('refreshes with a trusted API body and rejects account changes', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ accountId: 'account-a', credential: 'new-access-token' }));
    expect(await refreshNativeReadingCredentials(fetcher, credentials)).toEqual({ ...credentials, credential: 'new-access-token' });
    const [url, input] = fetcher.mock.calls[0];
    expect(url).toBe('/api/reading/account/refresh');
    expect(JSON.parse(input!.body as string)).toEqual({ refreshCredential: credentials.refreshCredential });
    expect(input!.redirect).toBe('error');
    expect(new Headers(input!.headers).has('Authorization')).toBe(false);
    fetcher.mockResolvedValue(Response.json({ accountId: 'account-b', credential: 'other-access' }));
    await expect(refreshNativeReadingCredentials(fetcher, credentials)).rejects.toThrow('native_refresh_mismatch');
    fetcher.mockResolvedValue(new Response('{}', { status: 401 }));
    await expect(refreshNativeReadingCredentials(fetcher, credentials)).rejects.toMatchObject({ status: 401 });
  });
  it('accepts an empty legacy body and bounds refresh request bytes before JSON parsing', async () => {
    const request = (body?: string) => new Request('https://reader.example/api/reading/account/refresh', { method: 'POST', ...(body ? { body } : {}) });
    expect(await readNativeRefreshRequest(request())).toEqual({});
    expect(await readNativeRefreshRequest(request(JSON.stringify({ refreshCredential: credentials.refreshCredential })))).toEqual({ refreshCredential: credentials.refreshCredential });
    for (const body of ['{bad', '[]', '{}', JSON.stringify({ refreshCredential: 'short' }), JSON.stringify({ refreshCredential: credentials.refreshCredential, extra: true }), 'x'.repeat(1025)]) await expect(readNativeRefreshRequest(request(body))).rejects.toThrow();
  });
});
