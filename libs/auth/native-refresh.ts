import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt } from 'drizzle-orm';
import { db, session, verification } from '@libs/database';
import { nativeSessionPrefix } from './native-session-store';

const prefix = 'reading-native-refresh:';
const key = (token: string) => `${prefix}${createHash('sha256').update(token).digest('hex')}`;

/** The opaque secret is only returned to the secure native host. Database
 * records contain its hash and cannot be presented as refresh credentials. */
export async function createNativeRefreshCredential(userId: string, sessionId: string, expiresAt: Date) {
  if (!sessionId.startsWith(nativeSessionPrefix) || expiresAt.getTime() <= Date.now()) throw new Error('invalid_native_session');
  const token = randomBytes(32).toString('base64url');
  await db.insert(verification).values({ id: key(token), identifier: `${prefix}${sessionId}`, value: JSON.stringify({ userId, sessionId }), expiresAt, createdAt: new Date(), updatedAt: new Date() });
  return token;
}

export async function resolveNativeRefreshCredential(token: unknown, now = new Date()) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const [record] = await db.select({ value: verification.value, identifier: verification.identifier }).from(verification)
    .where(and(eq(verification.id, key(token)), gt(verification.expiresAt, now))).limit(1);
  if (!record) return null;
  let value: { userId?: string; sessionId?: string };
  try { value = JSON.parse(record.value); } catch { return null; }
  if (typeof value?.userId !== 'string' || typeof value.sessionId !== 'string' || !value.sessionId.startsWith(nativeSessionPrefix) || record.identifier !== `${prefix}${value.sessionId}`) return null;
  const [account] = await db.select({ userId: session.userId, sessionId: session.id }).from(session)
    .where(and(eq(session.id, value.sessionId), eq(session.userId, value.userId), gt(session.expiresAt, now))).limit(1);
  return account || null;
}

export async function deleteNativeRefreshCredentials(sessionId: string) {
  await db.delete(verification).where(eq(verification.identifier, `${prefix}${sessionId}`));
}
