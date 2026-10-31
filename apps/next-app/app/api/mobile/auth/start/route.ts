import { auth } from '@libs/auth';
import { issueMobileCode } from '@libs/auth/mobile-code';
import { mobileCodeStore } from '@libs/auth/mobile-code-store';
import { defaultLocale } from '@libs/i18n';

export const runtime = 'nodejs';
const callback = 'readingassistant://auth/callback';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const state = url.searchParams.get('state');
  const returnUrl = url.searchParams.get('returnUrl');
  const challenge = url.searchParams.get('code_challenge');
  if (!challenge || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) return Response.json({ code: 'invalid_challenge' }, { status: 400 });
  if (!state || !/^[A-Za-z0-9._~-]{16,128}$/.test(state) || returnUrl !== callback) return Response.json({ code: 'invalid_callback' }, { status: 400 });
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user?.id) {
    const login = new URL(`/${defaultLocale}/signin`, url);
    login.searchParams.set('returnTo', `${url.pathname}${url.search}`);
    return new Response(null, { status: 302, headers: { Location: login.href, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
  }
  const redirect = new URL(callback);
  redirect.searchParams.set('state', state);
  redirect.searchParams.set('code', await issueMobileCode(mobileCodeStore, session.user.id, session.session.id, challenge));
  return new Response(null, { status: 302, headers: { Location: redirect.href, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
}
