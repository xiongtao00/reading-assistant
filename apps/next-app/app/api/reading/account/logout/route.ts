import { allowReadingWrite, readingJson, readingMobileAccount } from '@/components/reading/server-owner';
import { revokeNativeReadingSession } from '@libs/auth/native-session-store';

export const runtime = 'nodejs';
export async function POST(request: Request) {
  if (!allowReadingWrite(request)) return readingJson({ code: 'forbidden' }, 403);
  const account = await readingMobileAccount(request);
  if (!account) return readingJson({ code: 'login_required' }, 401);
  const revoked = await revokeNativeReadingSession(account.userId, account.sessionId);
  return revoked ? readingJson({ revoked: true }) : readingJson({ code: 'invalid_native_session' }, 403);
}
