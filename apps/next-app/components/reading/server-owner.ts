import 'server-only';
import { randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { auth } from '@libs/auth';
import { readingConfig } from '@libs/reading/session';

export async function readingOwner(request: Request) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (session?.user) return { id: `user:${session.user.id}`, scope: 'account' as const };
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
  return session?.user ? { id: `user:${session.user.id}`, scope: 'account' as const, user: session.user } : null;
}
export async function requireReadingAccount(request: Request) {
  const account = await readingAccount(request);
  return account ? null : readingJson({ code: 'login_required' }, 401);
}
export function allowReadingWrite(request: Request) {
  const origin = request.headers.get('origin');
  return request.headers.get('sec-fetch-site') !== 'cross-site' && (!origin || origin === new URL(request.url).origin);
}
export function readingJson(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'private, no-store' } });
}
