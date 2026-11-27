import { NextRequest, NextResponse } from 'next/server';
import {
  verifySessionToken,
  signSessionToken,
  buildCookieHeader,
  SESSION_COOKIE,
  MAX_AGE,
} from '@/lib/auth';
import { verifyTokenValue } from '@/lib/cli-token';

export const proxy = async (request: NextRequest) => {
  // Service worker registration must also work before login.
  if (request.method === 'GET' && ['/sw.js', '/notification-history.js'].includes(request.nextUrl.pathname)) return NextResponse.next();
  // Translation catalogs contain public UI text and are also used by login.
  if (request.method === 'GET' && request.nextUrl.pathname === '/api/messages') return NextResponse.next();
  const cliToken = request.headers.get('x-pmux-token');
  if (cliToken && verifyTokenValue(cliToken)) {
    return NextResponse.next();
  }

  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const payload = token ? await verifySessionToken(token) : null;
  if (!payload) {
    if (request.nextUrl.pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
    }
    // 必须保留 basePath：new URL('/login', request.url) 会跳到站点根路径，
    // 子路径部署时登录流程会失败。nextUrl.clone() 会带上 basePath。
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/login';
    loginUrl.search = '';
    return NextResponse.redirect(loginUrl);
  }

  const response = NextResponse.next();

  const exp = typeof payload.exp === 'number' ? payload.exp : 0;
  const remaining = exp - Math.floor(Date.now() / 1000);
  if (remaining > 0 && remaining < MAX_AGE / 2) {
    const secure = request.nextUrl.protocol === 'https:';
    const fresh = await signSessionToken();
    response.headers.set('Set-Cookie', buildCookieHeader(fresh, secure));
  }

  return response;
};

export const config = {
  matcher: [
    '/api/uploads/:path*',
    '/api/session-files/:path*',
    '/((?!login|api/auth|api/install|api/cli/|api/status/hook|api/health|api/manifest|_next|favicon\\.ico|fonts|.*\\.(?:svg|png|ico|jpg|jpeg|webp|webmanifest|ttf|woff|woff2)).*)',
  ],
};
