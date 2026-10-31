import { readingAccount, readingJson } from '@/components/reading/server-owner';

export const runtime = 'nodejs';
export async function GET(request: Request) {
  const account = await readingAccount(request);
  return account ? readingJson({ accountId: account.user.id }) : readingJson({ code: 'login_required' }, 401);
}
