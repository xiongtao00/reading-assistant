import { allowReadingWrite, readingJson, readingMobileAccount } from '@/components/reading/server-owner';
import { createMobileCredential } from '@libs/auth/mobile-token';

export const runtime = 'nodejs';
export async function POST(request: Request) {
  if (!allowReadingWrite(request)) return readingJson({ code: 'forbidden' }, 403);
  const account = await readingMobileAccount(request);
  if (!account) return readingJson({ code: 'login_required' }, 401);
  return readingJson({ accountId: account.userId, credential: createMobileCredential(account.userId, account.sessionId) });
}
