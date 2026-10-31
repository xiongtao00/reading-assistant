import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@libs/database', async () => {
  const { default: Database } = await import('better-sqlite3');
  const { drizzle } = await import('drizzle-orm/better-sqlite3');
  const { session, verification } = await import('../libs/database/schema/sqlite/auth');
  const sqlite = new Database(':memory:');
  sqlite.exec('CREATE TABLE session (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, token TEXT NOT NULL UNIQUE, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, ip_address TEXT, user_agent TEXT, impersonated_by TEXT); CREATE TABLE verification (id TEXT PRIMARY KEY, identifier TEXT NOT NULL, value TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER, updated_at INTEGER)');
  return { db: drizzle(sqlite), session, verification };
});
import { db, session, verification } from '@libs/database';
import { createNativeReadingSession, revokeNativeReadingSession } from '@libs/auth/native-session-store';
import { createNativeRefreshCredential, deleteNativeRefreshCredentials, resolveNativeRefreshCredential } from '@libs/auth/native-refresh';
import { createMobileCredential, verifyMobileCredential } from '@libs/auth/mobile-token';
import { eq } from 'drizzle-orm';

beforeEach(async () => { await db.delete(session); await db.delete(verification); });
describe('native refresh credential persistence', () => {
  it('refreshes after access expiry using only a live matching native session and hashed opaque secret', async () => {
    vi.stubEnv('BETTER_AUTH_SECRET', 'native-refresh-test');
    try {
      const expiresAt = new Date(Date.now() + 86400000);
      const sessionId = await createNativeReadingSession('u1', expiresAt);
      const credential = await createNativeRefreshCredential('u1', sessionId, expiresAt);
      const later = new Date(Date.now() + 10 * 60 * 1000);
      const access = createMobileCredential('u1', sessionId);
      expect(verifyMobileCredential(access, Math.floor(later.getTime() / 1000))).toBeNull();
      expect(await resolveNativeRefreshCredential(credential, later)).toEqual({ userId: 'u1', sessionId });
      const rows = await db.select().from(verification);
      expect(JSON.stringify(rows)).not.toContain(credential);
      expect(rows[0].id).toMatch(/^reading-native-refresh:[0-9a-f]{64}$/);
      expect(await resolveNativeRefreshCredential(rows[0].id, later)).toBeNull();
      expect(await resolveNativeRefreshCredential(access, later)).toBeNull();
      expect(await resolveNativeRefreshCredential(credential, new Date(expiresAt.getTime() + 1000))).toBeNull();
    } finally { vi.unstubAllEnvs(); }
  });
  it('rejects revoked, expired and ownership-changed sessions and removes refresh records on logout', async () => {
    const expiresAt = new Date(Date.now() + 86400000);
    const first = await createNativeReadingSession('u1', expiresAt);
    const firstToken = await createNativeRefreshCredential('u1', first, expiresAt);
    const second = await createNativeReadingSession('u1', expiresAt);
    const secondToken = await createNativeRefreshCredential('u1', second, expiresAt);
    await db.update(session).set({ userId: 'u2' }).where(eq(session.id, second));
    expect(await resolveNativeRefreshCredential(secondToken)).toBeNull();
    await revokeNativeReadingSession('u1', first);
    expect(await resolveNativeRefreshCredential(firstToken)).toBeNull();
    await deleteNativeRefreshCredentials(first);
    const rows = await db.select().from(verification);
    expect(rows).toHaveLength(1);
    expect(rows[0].identifier).toContain(second);
    await db.update(session).set({ userId: 'u1', expiresAt: new Date(0) }).where(eq(session.id, second));
    expect(await resolveNativeRefreshCredential(secondToken)).toBeNull();
    await expect(createNativeRefreshCredential('u1', 'browser-session', expiresAt)).rejects.toThrow('invalid_native_session');
  });
});
