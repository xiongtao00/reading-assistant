import { consumeMobileCode } from '@libs/auth/mobile-code';
import { mobileCodeStore } from '@libs/auth/mobile-code-store';
import { createMobileCredential } from '@libs/auth/mobile-token';
import { resolveMobileSession } from '@libs/auth/mobile-session';
import { db, session } from '@libs/database';
import { eq } from 'drizzle-orm';
import { createNativeReadingSession } from '@libs/auth/native-session-store';
import { createNativeRefreshCredential } from '@libs/auth/native-refresh';

export const runtime = 'nodejs';
export async function POST(request: Request) {
  const headers = { 'Cache-Control': 'no-store' };
  if (Number(request.headers.get('content-length')) > 2048) return Response.json({ code: 'invalid_request' }, { status: 400, headers });
  let input: { code?: string; verifier?: string };
  try {
    const text = await request.text();
    if (text.length > 2048) throw new Error('too_large');
    input = JSON.parse(text);
  } catch { return Response.json({ code: 'invalid_request' }, { status: 400, headers }); }
  if (!input || typeof input.code !== 'string' || typeof input.verifier !== 'string') return Response.json({ code: 'invalid_request' }, { status: 400, headers });
  const record = await consumeMobileCode(mobileCodeStore, input.code, input.verifier);
  if (!record) return Response.json({ code: 'invalid_code' }, { status: 401, headers });
  const browserCredential = createMobileCredential(record.userId, record.sessionId);
  let browserExpiresAt: Date | undefined;
  const account = await resolveMobileSession(browserCredential, async id => {
    const rows = await db.select({ userId: session.userId, expiresAt: session.expiresAt }).from(session).where(eq(session.id, id)).limit(1);
    browserExpiresAt = rows[0]?.expiresAt;
    return rows[0] || null;
  });
  if (!account || !browserExpiresAt) return Response.json({ code: 'login_required' }, { status: 401, headers });
  const nativeSessionId = await createNativeReadingSession(account.userId, browserExpiresAt);
  const credential = createMobileCredential(account.userId, nativeSessionId);
  const refreshCredential = await createNativeRefreshCredential(account.userId, nativeSessionId, browserExpiresAt);
  return Response.json({ credential, refreshCredential, accountId: account.userId, expiresAt: account.expiresAt }, { headers });
}
