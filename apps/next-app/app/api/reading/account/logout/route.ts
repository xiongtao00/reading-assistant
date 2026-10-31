import { allowReadingWrite, readingJson, readingMobileAccount } from '@/components/reading/server-owner';
import { revokeNativeReadingSession } from '@libs/auth/native-session-store';
import { deleteNativeRefreshCredentials, resolveNativeRefreshCredential } from '@libs/auth/native-refresh';
import { readNativeRefreshRequest } from '@libs/auth/native-refresh-request';

export const runtime = 'nodejs';
export async function POST(request: Request) {
  if (!allowReadingWrite(request)) return readingJson({ code: 'forbidden' }, 403);
  let input: { refreshCredential?: string };
  try { input = await readNativeRefreshRequest(request); }
  catch { return readingJson({ code: 'invalid_request' }, 400); }
  const account = input.refreshCredential ? await resolveNativeRefreshCredential(input.refreshCredential) : await readingMobileAccount(request);
  if (!account) return readingJson({ code: 'login_required' }, 401);
  const revoked = await revokeNativeReadingSession(account.userId, account.sessionId);
  if (revoked) await deleteNativeRefreshCredentials(account.sessionId);
  return revoked ? readingJson({ revoked: true }) : readingJson({ code: 'invalid_native_session' }, 403);
}
