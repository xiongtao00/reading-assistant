import { createHash, randomBytes } from 'node:crypto';

export type MobileCodeRecord = { userId: string; sessionId: string; challenge: string; expiresAt: number };
export interface MobileCodeStore {
  put(key: string, value: MobileCodeRecord): Promise<void>;
  consume(key: string, challenge: string, now: number): Promise<MobileCodeRecord | null>;
}
export const mobileCodeHash = (value: string) => createHash('sha256').update(value).digest('base64url');

export async function issueMobileCode(store: MobileCodeStore, userId: string, sessionId: string, challenge: string, now = Date.now()) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(challenge)) throw new Error('invalid_challenge');
  const code = randomBytes(32).toString('base64url');
  await store.put(mobileCodeHash(code), { userId, sessionId, challenge, expiresAt: now + 60000 });
  return code;
}

export async function consumeMobileCode(store: MobileCodeStore, code: string, verifier: string, now = Date.now()) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(code) || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return null;
  return store.consume(mobileCodeHash(code), mobileCodeHash(verifier), now);
}
