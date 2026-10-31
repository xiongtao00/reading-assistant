import { describe, expect, it } from 'vitest';
import { consumeMobileCode, issueMobileCode, mobileCodeHash, type MobileCodeRecord, type MobileCodeStore } from '@libs/auth/mobile-code';

function memoryStore() {
  const entries = new Map<string, MobileCodeRecord>();
  const store: MobileCodeStore = {
    async put(key, record) { entries.set(key, record); },
    async consume(key, challenge, now) {
      const record = entries.get(key);
      if (!record || record.challenge !== challenge || record.expiresAt <= now) return null;
      entries.delete(key);
      return record;
    },
  };
  return { store, entries };
}

describe('mobile PKCE authorization code', () => {
  const verifier = 'v'.repeat(64);
  it('stores only the hashed code and accepts one redemption', async () => {
    const { store, entries } = memoryStore();
    const code = await issueMobileCode(store, 'u1', 's1', mobileCodeHash(verifier), 1000);
    expect(entries.has(code)).toBe(false);
    expect(entries.has(mobileCodeHash(code))).toBe(true);
    const results = await Promise.all([consumeMobileCode(store, code, verifier, 1001), consumeMobileCode(store, code, verifier, 1001)]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(results.find(Boolean)).toMatchObject({ userId: 'u1', sessionId: 's1' });
  });
  it('rejects the wrong verifier without consuming the code and enforces expiry', async () => {
    const { store } = memoryStore();
    const code = await issueMobileCode(store, 'u1', 's1', mobileCodeHash(verifier), 1000);
    expect(await consumeMobileCode(store, code, 'w'.repeat(64), 1001)).toBeNull();
    expect(await consumeMobileCode(store, code, verifier, 1001)).not.toBeNull();
    const expired = await issueMobileCode(store, 'u1', 's1', mobileCodeHash(verifier), 1000);
    expect(await consumeMobileCode(store, expired, verifier, 61000)).toBeNull();
  });
});
