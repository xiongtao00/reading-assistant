import 'server-only';
import { randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { auth } from '@libs/auth';
import { resolveMobileSession } from '@libs/auth/mobile-session';
import { db, session as sessionTable } from '@libs/database';
import { eq } from 'drizzle-orm';
import { readingConfig } from '@libs/reading/session';
import { isReadingNativeOrigin } from '@libs/reading/native-origin';

export async function readingMobileAccount(request: Request) {
  const bearer = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  return bearer ? resolveMobileSession(bearer, async id => {
    const rows = await db.select({ userId: sessionTable.userId, expiresAt: sessionTable.expiresAt }).from(sessionTable).where(eq(sessionTable.id, id)).limit(1);
    return rows[0] || null;
  }) : null;
}

export async function readingOwner(request: Request) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (session?.user) return { id: `user:${session.user.id}`, scope: 'account' as const };
  const mobile = await readingMobileAccount(request);
  if (mobile) return { id: `user:${mobile.userId}`, scope: 'account' as const };
  const jar = await cookies();
  let token = jar.get(readingConfig.guestCookie)?.value;
  if (!token || !/^[0-9a-f]{64}$/.test(token)) token = randomBytes(32).toString('hex');
  jar.set(readingConfig.guestCookie, token, {
    httpOnly: true, sameSite: 'lax', secure: new URL(request.url).protocol === 'https:',
    path: '/', maxAge: readingConfig.guestCookieMaxAge,
  });
  return { id: `guest:${token}`, scope: 'guest' as const };
}
export async function readingAccount(request: Request) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (session?.user) return { id: `user:${session.user.id}`, scope: 'account' as const, user: session.user };
  const mobile = await readingMobileAccount(request);
  return mobile ? { id: `user:${mobile.userId}`, scope: 'account' as const, user: { id: mobile.userId } } : null;
}
export async function requireReadingAccount(request: Request) {
  const account = await readingAccount(request);
  return account ? null : readingJson({ code: 'login_required' }, 401);
}
export function allowReadingWrite(request: Request) {
  const origin = request.headers.get('origin');
  if (isReadingNativeOrigin(origin) && /^Bearer\s+\S+$/i.test(request.headers.get('authorization') || '')) return true;
  return request.headers.get('sec-fetch-site') !== 'cross-site' && (!origin || origin === new URL(request.url).origin);
}
export function readingJson(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'private, no-store' } });
}
