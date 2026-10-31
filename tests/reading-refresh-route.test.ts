import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ allowed: true, account: vi.fn(), issue: vi.fn() }));
vi.mock('@/components/reading/server-owner', () => ({
  allowReadingWrite: () => mocks.allowed,
  readingMobileAccount: mocks.account,
  readingJson: (value: unknown, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'private, no-store' } }),
}));
vi.mock('@libs/auth/mobile-token', () => ({ createMobileCredential: mocks.issue }));
import { POST } from '../apps/next-app/app/api/reading/account/refresh/route';

beforeEach(() => { vi.clearAllMocks(); mocks.allowed = true; mocks.account.mockResolvedValue(null); mocks.issue.mockReturnValue('new-token'); });
describe('mobile credential renewal', () => {
  it('requires a verified active mobile session', async () => {
    expect((await POST(new Request('https://api.example/api/reading/account/refresh', { method: 'POST' }))).status).toBe(401);
    expect(mocks.issue).not.toHaveBeenCalled();
  });
  it('renews only for the same verified user and session', async () => {
    mocks.account.mockResolvedValue({ userId: 'u1', sessionId: 's1' });
    const response = await POST(new Request('https://api.example/api/reading/account/refresh', { method: 'POST' }));
    expect(await response.json()).toEqual({ accountId: 'u1', credential: 'new-token' });
    expect(mocks.issue).toHaveBeenCalledWith('u1', 's1');
    expect(response.headers.get('Cache-Control')).toContain('no-store');
  });
  it('rejects requests outside the write boundary', async () => {
    mocks.allowed = false;
    expect((await POST(new Request('https://api.example/api/reading/account/refresh', { method: 'POST' }))).status).toBe(403);
    expect(mocks.account).not.toHaveBeenCalled();
  });
});
