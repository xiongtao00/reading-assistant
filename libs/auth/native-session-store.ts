import { randomBytes, randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db, session } from '@libs/database';

export const nativeSessionPrefix = 'reading-native:';
export async function createNativeReadingSession(userId: string, expiresAt: Date) {
  const now = new Date();
  if (expiresAt.getTime() <= now.getTime()) throw new Error('session_expired');
  const id = `${nativeSessionPrefix}${randomUUID()}`;
  await db.insert(session).values({ id, userId, token: randomBytes(32).toString('hex'), expiresAt, createdAt: now, updatedAt: now, userAgent: 'ReadingAssistant/native' });
  return id;
}

export async function revokeNativeReadingSession(userId: string, sessionId: string) {
  if (!sessionId.startsWith(nativeSessionPrefix)) return false;
  const deleted = await db.delete(session).where(and(eq(session.id, sessionId), eq(session.userId, userId))).returning({ id: session.id });
  return deleted.length === 1;
}
