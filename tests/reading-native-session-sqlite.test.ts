import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@libs/database', async () => {
  const { default: Database } = await import('better-sqlite3');
  const { drizzle } = await import('drizzle-orm/better-sqlite3');
  const { session } = await import('../libs/database/schema/sqlite/auth');
  const sqlite = new Database(':memory:');
  sqlite.exec('CREATE TABLE session (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, token TEXT NOT NULL UNIQUE, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, ip_address TEXT, user_agent TEXT, impersonated_by TEXT)');
  return { db: drizzle(sqlite), session };
});
import { db, session } from '@libs/database';
import { createNativeReadingSession, revokeNativeReadingSession } from '@libs/auth/native-session-store';

beforeEach(async () => { await db.delete(session); });
describe('native session isolation in SQLite', () => {
  it('creates different sessions for installations and revokes only the requested owner/session', async () => {
    const expires = new Date(Date.now() + 86400000);
    const first = await createNativeReadingSession('u1', expires);
    const second = await createNativeReadingSession('u1', expires);
    expect(first).not.toBe(second);
    expect(first).toMatch(/^reading-native:/);
    expect(await revokeNativeReadingSession('other-user', first)).toBe(false);
    expect(await revokeNativeReadingSession('u1', first)).toBe(true);
    const rows = await db.select().from(session);
    expect(rows.map(row => row.id)).toEqual([second]);
  });
  it('refuses to revoke browser sessions and refuses expired session creation', async () => {
    const now = new Date();
    await db.insert(session).values({ id: 'browser-session', userId: 'u1', token: 'browser-token', expiresAt: new Date(Date.now() + 60000), createdAt: now, updatedAt: now });
    expect(await revokeNativeReadingSession('u1', 'browser-session')).toBe(false);
    expect(await db.select().from(session)).toHaveLength(1);
    await expect(createNativeReadingSession('u1', new Date(0))).rejects.toThrow('session_expired');
  });
});
