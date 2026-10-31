import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMobileCredential } from '@libs/auth/mobile-token';
import { resolveMobileSession } from '@libs/auth/mobile-session';

describe('revocable mobile session', () => {
  afterEach(() => vi.unstubAllEnvs());
  it('requires the exact signed session to exist and belong to the signed user', async () => {
    vi.stubEnv('BETTER_AUTH_SECRET', 'test-secret');
    const token = createMobileCredential('u1', 's1', 1000);
    const lookup = vi.fn().mockResolvedValue({ userId: 'u1', expiresAt: new Date(2000000) });
    expect(await resolveMobileSession(token, lookup, 1001000)).toMatchObject({ userId: 'u1', sessionId: 's1' });
    expect(lookup).toHaveBeenCalledWith('s1');
    lookup.mockResolvedValue(null);
    expect(await resolveMobileSession(token, lookup, 1001000)).toBeNull();
    lookup.mockResolvedValue({ userId: 'u2', expiresAt: new Date(2000000) });
    expect(await resolveMobileSession(token, lookup, 1001000)).toBeNull();
  });
  it('rejects an expired session even while its credential remains valid', async () => {
    vi.stubEnv('BETTER_AUTH_SECRET', 'test-secret');
    const token = createMobileCredential('u1', 's1', 1000);
    expect(await resolveMobileSession(token, async () => ({ userId: 'u1', expiresAt: new Date(1001000) }), 1001000)).toBeNull();
  });
});
