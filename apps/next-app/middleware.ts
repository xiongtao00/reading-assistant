import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { config as appConfig } from '@config';
import { localeMiddleware } from './middlewares/localeMiddleware';
import { authMiddleware } from './middlewares/authMiddleware';
import { readingNativeCors } from '@libs/reading/native-origin';

export async function middleware(request: NextRequest) {
  const startTime = Date.now();
  const pathname = request.nextUrl.pathname;
  if (pathname.startsWith('/api/reading/') || pathname === '/api/mobile/auth/exchange') {
    const origin = request.headers.get('origin');
    if (origin && origin !== request.nextUrl.origin) {
      const cors = readingNativeCors(request);
      if (!cors.allowed) return new NextResponse(null, { status: 403, headers: cors.headers });
      if (request.method === 'OPTIONS') return new NextResponse(null, { status: 204, headers: cors.headers });
      // Reading routes resolve their own cookie or native bearer account.
      return NextResponse.next({ headers: cors.headers });
    }
  }

  // Log middleware execution start
  console.log(`🚀 Middleware start for: ${pathname}`);

  // --- Skip static files and images --- 
  if (
    /^\/(_next|images)\/.*$/.test(pathname) ||
    pathname.includes('.') // This covers files like favicon.ico, manifest.json etc.
  ) {
    return NextResponse.next(); // Let these requests pass through
  }

  // --- Referral Cookie Capture ---
  const refCode = request.nextUrl.searchParams.get('ref');
  const referralCookieName = appConfig.affiliate.cookie.name;
  if (refCode && !request.cookies.get(referralCookieName)?.value) {
    const cleanUrl = request.nextUrl.clone();
    cleanUrl.searchParams.delete('ref');
    const response = NextResponse.redirect(cleanUrl);
    response.cookies.set(referralCookieName, refCode, {
      maxAge: appConfig.affiliate.cookie.expiryDays * 24 * 60 * 60,
      path: '/',
      sameSite: 'lax',
    });
    return response;
  }

  // --- Locale Handling --- 
  const localeStart = Date.now();
  const localeResponse = localeMiddleware(request);
  console.log(`⏱️ Locale middleware: ${Date.now() - localeStart}ms`);
  if (localeResponse) {
    console.log(`🔄 Locale redirect for: ${pathname}`);
    return localeResponse; // Redirect if locale is missing (primarily for pages)
  }

  // --- Authentication Check --- 
  const authStart = Date.now();
  const authResponse = await authMiddleware(request);
  console.log(`⏱️ Auth middleware: ${Date.now() - authStart}ms`);
  if (authResponse) {
    console.log(`🔒 Auth response for: ${pathname}`);
    return authResponse; // Redirect (pages) or return 401 (API) if auth fails
  }

  // --- Default: Continue Request --- 
  const totalTime = Date.now() - startTime;
  console.log(`✅ Middleware completed for: ${pathname} in ${totalTime}ms`);
  return NextResponse.next(); // If all checks pass, continue
}

export const config = {
  runtime: 'nodejs',
  // Matcher包含API路径以便进行权限检查，以及auth路径以便重定向已登录用户
  matcher: [
    // Skip all internal paths (_next) but include API routes for auth check and auth pages for redirect
    '/((?!_next|images|[\\w-]+\\.\\w+).*)',
  ],
};
