import { describe, expect, it, vi } from 'vitest';
import { createMobileCredential, verifyMobileCredential } from '@libs/auth/mobile-token';

describe('mobile reading credential', () => {
  it('signs and verifies a short-lived audience-scoped credential', () => {
    vi.stubEnv('BETTER_AUTH_SECRET', 'test-secret');
    const token = createMobileCredential('user-1', 'session-1', 1000);
    expect(verifyMobileCredential(token, 1001)).toEqual({ userId: 'user-1', sessionId: 'session-1', expiresAt: 1300 });
    expect(verifyMobileCredential(token, 1301)).toBeNull();
    expect(verifyMobileCredential(token, 1300)).toBeNull();
    expect(verifyMobileCredential(`${token}.extra`, 1001)).toBeNull();
    expect(verifyMobileCredential(`${token.split('.')[0]}.${'é'.repeat(43)}`, 1001)).toBeNull();
    vi.unstubAllEnvs();
  });

  it('rejects tampering', () => {
    vi.stubEnv('BETTER_AUTH_SECRET', 'test-secret');
    const token = createMobileCredential('user-1', 'session-1', 1000);
    const [body, signature] = token.split('.');
    expect(verifyMobileCredential(`${body}x.${signature}`, 1001)).toBeNull();
    vi.unstubAllEnvs();
  });
});
