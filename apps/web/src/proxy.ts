/**
 * Next.js Proxy (formerly "middleware" — renamed in Next 16).
 *
 * Protects routes by default.
 * When AUTH_DISABLED=true, all routes are public (opt-in).
 */

import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { safeAuthCallbackUrl } from '@/domain/authCallback';
import { isExplorePath } from '@/domain/exploreViewer';
import { isAgentEntry } from '@/domain/mcpDelegation';
import { PUBLIC_REPOSITORY_HEADER, publicRepositoryRoute } from '@/domain/project/publicRepository';
import { schemaDocumentHeaders } from '@/domain/schemas/schemaDocumentRoute';
import { isPublicRepository, verifyHumanSession } from '@/server/browserApiProxy';

/** Paths that are always public (even when auth is enabled) */
const PUBLIC_PATHS = ['/login', '/api', '/share', '/invite'];
const EXPLORE_IMAGES = new Set([
  '/schema-covers/agent-editorial.jpg',
  '/schema-covers/care.jpg',
  '/schema-covers/circuit-editorial.jpg',
  '/schema-covers/compose.jpg',
  '/schema-covers/product.jpg',
  '/schema-covers/release-editorial.jpg',
  '/schema-logos/care-checklist.png',
  '/schema-logos/compose-services.png',
  '/schema-logos/product-brief.png',
]);

function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const clean = new URL(request.url);
  if (isAgentEntry(pathname) && clean.searchParams.has('task')) {
    clean.searchParams.delete('task');
  } else if (pathname === '/login') {
    const original = clean.searchParams.get('callbackUrl');
    const callback = safeAuthCallbackUrl(original);
    if (original && original !== callback && isAgentEntry(callback.split(/[?#]/, 1)[0])) {
      clean.searchParams.set('callbackUrl', callback);
    }
  }
  if (clean.href !== request.url) {
    const response = NextResponse.redirect(clean);
    response.headers.set('Referrer-Policy', 'no-referrer');
    response.headers.set('Cache-Control', 'no-store');
    return response;
  }
  const authDisabled =
    process.env.AUTH_DISABLED?.toLowerCase() === 'true' ||
    process.env.NEXT_PUBLIC_AUTH_DISABLED?.toLowerCase() === 'true';

  const next = (publicRepository = false) => {
    const headers = schemaDocumentHeaders(request);
    if (publicRepository) headers.set(PUBLIC_REPOSITORY_HEADER, '1');
    else headers.delete(PUBLIC_REPOSITORY_HEADER);
    return NextResponse.next({ request: { headers } });
  };

  // Auth is ENABLED by default (secure by default).
  // Only disabled when AUTH_DISABLED is explicitly set to 'true'.
  if (authDisabled) {
    return next();
  }

  // Allow public paths
  if (isExplorePath(pathname)) {
    const response = next();
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  }
  if (
    pathname === '/.well-known/oauth-authorization-server' ||
    isPublicPath(pathname) ||
    EXPLORE_IMAGES.has(pathname)
  ) {
    return next();
  }

  // Allow static assets and Next.js internals
  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/favicon') ||
    pathname === '/robots.txt'
  ) {
    return next();
  }

  // Check for local auth session cookie
  const session = await verifyHumanSession(request.cookies.get('t3x-session')?.value);
  if (session === 'guest') {
    // A public project has one address for everyone. Any other project asks for a sign-in.
    const shared = publicRepositoryRoute(pathname, request.nextUrl.search);
    if (shared && (await isPublicRepository(shared.owner, shared.name))) {
      const response = next(true);
      response.headers.set('Cache-Control', 'private, no-store');
      return response;
    }
    const target = new URL(pathname === '/' ? '/explore' : '/login', request.url);
    if (pathname === '/') target.search = request.nextUrl.search;
    else target.searchParams.set('callbackUrl', `${pathname}${request.nextUrl.search}`);
    return NextResponse.redirect(target, { headers: { 'Cache-Control': 'private, no-store' } });
  }
  if (session === 'unavailable') {
    return new NextResponse('Could not check your session. Reload to try again.', {
      status: 503,
      headers: { 'Cache-Control': 'private, no-store' },
    });
  }

  return next();
}

export const config = {
  // Match all paths except static files
  matcher: ['/((?!_next/static|_next/image|favicon\\.svg).*)'],
};
