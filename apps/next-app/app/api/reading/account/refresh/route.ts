import { allowReadingWrite, readingJson, readingMobileAccount } from '@/components/reading/server-owner';
import { createMobileCredential } from '@libs/auth/mobile-token';
import { resolveNativeRefreshCredential } from '@libs/auth/native-refresh';
import { readNativeRefreshRequest } from '@libs/auth/native-refresh-request';
import { nativeSessionPrefix } from '@libs/auth/native-session-store';

export const runtime = 'nodejs';
export async function POST(request: Request) {
  if (!allowReadingWrite(request)) return readingJson({ code: 'forbidden' }, 403);
  let input: { refreshCredential?: string };
  try { input = await readNativeRefreshRequest(request); }
  catch { return readingJson({ code: 'invalid_request' }, 400); }
  const account = input.refreshCredential ? await resolveNativeRefreshCredential(input.refreshCredential) : await readingMobileAccount(request);
  if (!account || !account.sessionId.startsWith(nativeSessionPrefix)) return readingJson({ code: 'login_required' }, 401);
  return readingJson({ accountId: account.userId, credential: createMobileCredential(account.userId, account.sessionId) });
}
