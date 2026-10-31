import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@libs/database', async () => {
  const { default: Database } = await import('better-sqlite3');
  const { drizzle } = await import('drizzle-orm/better-sqlite3');
  const { verification } = await import('../libs/database/schema/sqlite/auth');
  const sqlite = new Database(':memory:');
  sqlite.exec('CREATE TABLE verification (id TEXT PRIMARY KEY, identifier TEXT NOT NULL, value TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER, updated_at INTEGER)');
  return { db: drizzle(sqlite), verification };
});

import { db, verification } from '@libs/database';
import { mobileCodeStore } from '@libs/auth/mobile-code-store';
import { consumeMobileCode, issueMobileCode, mobileCodeHash } from '@libs/auth/mobile-code';

beforeEach(async () => { await db.delete(verification); });
describe('SQLite mobile authorization code storage', () => {
  const verifier = 'v'.repeat(64);
  it('executes atomic redemption against SQLite and returns one result to concurrent callers', async () => {
    const now = 1700000000000;
    const code = await issueMobileCode(mobileCodeStore, 'u1', 's1', mobileCodeHash(verifier), now);
    const records = await db.select().from(verification);
    expect(records).toHaveLength(1);
    expect(records[0].id).toBe(`reading-mobile:${mobileCodeHash(code)}`);
    const results = await Promise.all(Array.from({ length: 8 }, () => consumeMobileCode(mobileCodeStore, code, verifier, now + 1000)));
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(results.find(Boolean)).toMatchObject({ userId: 'u1', sessionId: 's1' });
    expect(await db.select().from(verification)).toHaveLength(0);
  });
  it('keeps the authorization code after a wrong verifier and rejects it at expiry', async () => {
    const now = 1700000000000;
    const code = await issueMobileCode(mobileCodeStore, 'u1', 's1', mobileCodeHash(verifier), now);
    expect(await consumeMobileCode(mobileCodeStore, code, 'w'.repeat(64), now + 1000)).toBeNull();
    expect(await db.select().from(verification)).toHaveLength(1);
    expect(await consumeMobileCode(mobileCodeStore, code, verifier, now + 60000)).toBeNull();
  });
});
