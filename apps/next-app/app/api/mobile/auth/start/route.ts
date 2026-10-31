import { auth } from '@libs/auth';
import { createMobileCredential } from '@libs/auth/mobile-token';

export const runtime = 'nodejs';
const callback = 'readingassistant://auth/callback';

export async function GET(request: Request) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user?.id) return Response.json({ code: 'login_required' }, { status: 401 });
  const url = new URL(request.url);
  const state = url.searchParams.get('state');
  const returnUrl = url.searchParams.get('returnUrl');
  if (!state || !/^[A-Za-z0-9._~-]{16,128}$/.test(state) || returnUrl !== callback) return Response.json({ code: 'invalid_callback' }, { status: 400 });
  const redirect = new URL(callback);
  redirect.searchParams.set('state', state);
  redirect.searchParams.set('credential', createMobileCredential(session.user.id, session.session.id));
  return Response.redirect(redirect);
}
