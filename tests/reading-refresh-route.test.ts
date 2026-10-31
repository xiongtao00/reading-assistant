import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ allowed: true, account: vi.fn(), refresh: vi.fn(), issue: vi.fn(), revoke: vi.fn(), remove: vi.fn() }));
vi.mock('@/components/reading/server-owner', () => ({
  allowReadingWrite: () => mocks.allowed,
  readingMobileAccount: mocks.account,
  readingJson: (value: unknown, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'private, no-store' } }),
}));
vi.mock('@libs/auth/mobile-token', () => ({ createMobileCredential: mocks.issue }));
vi.mock('@libs/auth/native-refresh', () => ({ resolveNativeRefreshCredential: mocks.refresh, deleteNativeRefreshCredentials: mocks.remove }));
vi.mock('@libs/auth/native-session-store', () => ({ nativeSessionPrefix: 'reading-native:', revokeNativeReadingSession: mocks.revoke }));
import { POST } from '../apps/next-app/app/api/reading/account/refresh/route';
import { POST as logout } from '../apps/next-app/app/api/reading/account/logout/route';

beforeEach(() => { vi.clearAllMocks(); mocks.allowed = true; mocks.account.mockResolvedValue(null); mocks.refresh.mockResolvedValue(null); mocks.revoke.mockResolvedValue(true); mocks.issue.mockReturnValue('new-token'); });
describe('mobile credential renewal', () => {
  it('requires a verified active mobile session', async () => {
    expect((await POST(new Request('https://api.example/api/reading/account/refresh', { method: 'POST' }))).status).toBe(401);
    expect(mocks.issue).not.toHaveBeenCalled();
  });
  it('renews only for the same verified user and session', async () => {
    mocks.account.mockResolvedValue({ userId: 'u1', sessionId: 'reading-native:s1' });
    const response = await POST(new Request('https://api.example/api/reading/account/refresh', { method: 'POST' }));
    expect(await response.json()).toEqual({ accountId: 'u1', credential: 'new-token' });
    expect(mocks.issue).toHaveBeenCalledWith('u1', 'reading-native:s1');
    expect(response.headers.get('Cache-Control')).toContain('no-store');
  });
  it('rejects requests outside the write boundary', async () => {
    mocks.allowed = false;
    expect((await POST(new Request('https://api.example/api/reading/account/refresh', { method: 'POST' }))).status).toBe(403);
    expect(mocks.account).not.toHaveBeenCalled();
  });
  it('does not renew a browser session using a signed access credential', async () => {
    mocks.account.mockResolvedValue({ userId: 'u1', sessionId: 'browser-session' });
    expect((await POST(new Request('https://api.example/api/reading/account/refresh', { method: 'POST' }))).status).toBe(401);
    expect(mocks.issue).not.toHaveBeenCalled();
  });
  it('refreshes with an opaque credential after access expiry without using cookie or access identity', async () => {
    mocks.refresh.mockResolvedValue({ userId: 'u1', sessionId: 'reading-native:s1' });
    const response = await POST(new Request('https://api.example/api/reading/account/refresh', { method: 'POST', body: JSON.stringify({ refreshCredential: 'a'.repeat(43) }) }));
    expect(await response.json()).toEqual({ accountId: 'u1', credential: 'new-token' });
    expect(mocks.refresh).toHaveBeenCalledWith('a'.repeat(43));
    expect(mocks.account).not.toHaveBeenCalled();
  });
  it('does not fall back to a different access account when an explicit refresh credential is rejected', async () => {
    mocks.account.mockResolvedValue({ userId: 'other', sessionId: 'reading-native:other' });
    expect((await POST(new Request('https://api.example/api/reading/account/refresh', { method: 'POST', body: JSON.stringify({ refreshCredential: 'a'.repeat(43) }) }))).status).toBe(401);
    expect(mocks.account).not.toHaveBeenCalled();
  });
  it('revokes the native session and refresh record using the refresh credential after access expiry', async () => {
    mocks.refresh.mockResolvedValue({ userId: 'u1', sessionId: 'reading-native:s1' });
    const response = await logout(new Request('https://api.example/api/reading/account/logout', { method: 'POST', body: JSON.stringify({ refreshCredential: 'a'.repeat(43) }) }));
    expect(await response.json()).toEqual({ revoked: true });
    expect(mocks.revoke).toHaveBeenCalledWith('u1', 'reading-native:s1');
    expect(mocks.remove).toHaveBeenCalledWith('reading-native:s1');
    expect(mocks.account).not.toHaveBeenCalled();
  });
  it('rejects malformed or oversized request bodies before any account lookup', async () => {
    for (const body of ['{bad', 'x'.repeat(1025), JSON.stringify({ refreshCredential: 'short' })]) {
      expect((await POST(new Request('https://api.example/api/reading/account/refresh', { method: 'POST', body }))).status).toBe(400);
    }
    expect(mocks.account).not.toHaveBeenCalled(); expect(mocks.refresh).not.toHaveBeenCalled();
  });
});
