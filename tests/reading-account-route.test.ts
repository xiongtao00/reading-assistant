import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ account: vi.fn() }));
vi.mock('@/components/reading/server-owner', () => ({
  readingAccount: mocks.account,
  readingJson: (value: unknown, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'private, no-store' } }),
}));
import { GET } from '../apps/next-app/app/api/reading/account/route';

beforeEach(() => vi.clearAllMocks());
describe('reader account identity endpoint', () => {
  it('does not infer an account for an unauthenticated request', async () => {
    mocks.account.mockResolvedValue(null);
    const response = await GET(new Request('https://reader.example/api/reading/account'));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ code: 'login_required' });
  });
  it('returns only the verified account identifier with no caching', async () => {
    mocks.account.mockResolvedValue({ user: { id: 'u1', email: 'private@example.com' } });
    const response = await GET(new Request('https://reader.example/api/reading/account'));
    expect(await response.json()).toEqual({ accountId: 'u1' });
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  });
});
