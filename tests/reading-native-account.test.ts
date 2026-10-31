import { describe, expect, it, vi } from 'vitest';
import { parseNativeReadingIdentity, resolveNativeReadingAccount, type NativeReadingIdentity } from '@libs/reading/native-account';

describe('native offline account binding', () => {
  const identity: NativeReadingIdentity = { version: 1, accountId: 'u1', credential: 'token', apiOrigin: 'https://api.example' };
  it('binds the secure identity to both credential and backend', () => {
    expect(parseNativeReadingIdentity(JSON.stringify(identity), 'token', identity.apiOrigin)).toEqual(identity);
    expect(parseNativeReadingIdentity(JSON.stringify(identity), 'other', identity.apiOrigin)).toBeNull();
    expect(parseNativeReadingIdentity(JSON.stringify(identity), 'token', 'https://other.example')).toBeNull();
    expect(parseNativeReadingIdentity('{broken', 'token', identity.apiOrigin)).toBeNull();
  });
  it('restores a previously verified account only when the network request fails', async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('offline'));
    expect(await resolveNativeReadingAccount(fetcher, identity)).toEqual({ accountId: 'u1', offline: true });
    await expect(resolveNativeReadingAccount(fetcher, null)).rejects.toThrow('offline');
  });
  it.each([401, 403, 500])('does not hide server rejection %s with offline fallback', async status => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}', { status }));
    await expect(resolveNativeReadingAccount(fetcher, identity)).rejects.toThrow('account_unavailable');
  });
  it('uses the server identity when online and rejects malformed responses', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ accountId: 'u2' }));
    expect(await resolveNativeReadingAccount(fetcher, identity)).toEqual({ accountId: 'u2', offline: false });
    fetcher.mockResolvedValue(Response.json({ accountId: '' }));
    await expect(resolveNativeReadingAccount(fetcher, identity)).rejects.toThrow('invalid_account');
  });
});
