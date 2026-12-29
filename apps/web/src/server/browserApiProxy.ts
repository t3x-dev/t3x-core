import { cookies } from 'next/headers';
import type { ExploreSession } from '@/domain/exploreViewer';
import { publicRepositoryQuery } from '@/domain/project/publicRepository';

const SESSION_COOKIE = 't3x-session';
const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const LOGIN_PATHS = new Set(['v1/auth/login', 'v1/auth/register']);
const sessionChecks = new Map<string, ReturnType<typeof checkHumanSession>>();

function upstreamOrigin() {
  return process.env.T3X_API_URL || 'http://localhost:8000';
}

export async function verifyHumanSession(session: string | undefined) {
  if (!session) return 'guest';
  const pending = sessionChecks.get(session);
  if (pending) return pending;

  // Route prefetches can overlap a navigation. A later request must observe revocation.
  const check = checkHumanSession(session).finally(() => sessionChecks.delete(session));
  sessionChecks.set(session, check);
  return check;
}

async function checkHumanSession(session: string) {
  try {
    const response = await fetch(new URL('/api/v1/auth/me/credential', upstreamOrigin()), {
      headers: { Authorization: `Bearer ${session}` },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(3500),
    });
    if (response.status === 401 || response.status === 403) return 'guest';
    if (!response.ok) return 'unavailable';
    const { data } = await response.json();
    return data?.actor_kind === 'human' && data?.credential_kind === 'session' ? 'member' : 'guest';
  } catch {
    return 'unavailable';
  }
}

/** Whether anyone can open this project. A failed check counts as private. */
export async function isPublicRepository(owner: string, name: string) {
  try {
    const url = new URL(
      `/api/v1/public/explore/${publicRepositoryQuery(owner, name)}?values=false`,
      upstreamOrigin()
    );
    const response = await fetch(url, {
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(3500),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function hasHumanWebSession(): Promise<boolean> {
  return (await verifyHumanSession((await cookies()).get(SESSION_COOKIE)?.value)) === 'member';
}

export async function readExploreSession(): Promise<ExploreSession> {
  if (
    process.env.AUTH_DISABLED?.toLowerCase() === 'true' ||
    process.env.NEXT_PUBLIC_AUTH_DISABLED?.toLowerCase() === 'true'
  )
    return { viewer: 'member', scope: 'local' };
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token || (await verifyHumanSession(token)) !== 'member') return { viewer: 'guest' };
  // An opaque rendering key isolates member data when a different browser session replaces it.
  const hash = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`t3x:web:explore-viewer:v1\0${token}`)
  );
  return { viewer: 'member', scope: Buffer.from(hash).toString('hex') };
}
function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const [key, ...value] = part.trim().split('=');
    if (key !== name) continue;
    try {
      return decodeURIComponent(value.join('='));
    } catch {
      return null;
    }
  }
  return null;
}

export async function schemaDocumentAuthorization(
  headers: Headers,
  _signal: AbortSignal
): Promise<string | null | undefined> {
  const token = readCookie(headers.get('cookie'), SESSION_COOKIE);
  if (token) return token;
  if (process.env.AUTH_DISABLED?.toLowerCase() === 'true') return null;
}

function sessionCookie(value: string, maxAge = SESSION_MAX_AGE_SECONDS): string {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure}`;
}

function csrfAllowed(request: Request): boolean {
  if (!UNSAFE_METHODS.has(request.method.toUpperCase())) return true;
  const origin = request.headers.get('origin');
  if (!origin) return false;
  const internalUrl = new URL(request.url);
  const host =
    request.headers.get('x-forwarded-host')?.split(',')[0]?.trim() || request.headers.get('host');
  const protocol =
    request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() ||
    internalUrl.protocol.slice(0, -1);
  return origin === (host ? `${protocol}://${host}` : internalUrl.origin);
}

function upstreamHeaders(request: Request, session: string | null): Headers {
  const headers = new Headers(request.headers);
  for (const name of [
    'authorization',
    'connection',
    'content-length',
    'cookie',
    'host',
    'origin',
    'sec-fetch-dest',
    'sec-fetch-mode',
    'sec-fetch-site',
    'transfer-encoding',
  ]) {
    headers.delete(name);
  }
  headers.set('accept-encoding', 'identity');
  if (session) headers.set('authorization', `Bearer ${session}`);
  return headers;
}

function responseHeaders(upstream: Response): Headers {
  const headers = new Headers(upstream.headers);
  for (const name of ['connection', 'content-length', 'set-cookie', 'transfer-encoding']) {
    headers.delete(name);
  }
  return headers;
}

export async function proxyBrowserApi(request: Request, path: string[]): Promise<Response> {
  if (!csrfAllowed(request)) {
    return Response.json(
      { success: false, error: { code: 'FORBIDDEN', message: 'Cross-origin request denied' } },
      { status: 403 }
    );
  }

  const incoming = new URL(request.url);
  const upstreamPath =
    path.length === 1 && path[0] === 'health'
      ? '/health'
      : `/api/${path.map(encodeURIComponent).join('/')}`;
  const target = new URL(upstreamPath, upstreamOrigin());
  target.search = incoming.search;
  const route = path.join('/');
  if (route === 'v1/mcp-delegations/consent' && target.searchParams.has('task')) {
    target.searchParams.delete('task');
  }
  const session = route.startsWith('v1/public/explore/')
    ? null
    : readCookie(request.headers.get('cookie'), SESSION_COOKIE);
  const body = ['GET', 'HEAD'].includes(request.method.toUpperCase())
    ? undefined
    : await request.blob();
  const headersToForward = upstreamHeaders(request, session);
  if (route === 'v1/mcp-delegations/consent') headersToForward.delete('referer');
  let upstream: Response;
  try {
    upstream = await fetch(target, {
      method: request.method,
      headers: headersToForward,
      body: body && body.size > 0 ? body : undefined,
      redirect: 'manual',
      signal: request.signal,
    });
  } catch (error) {
    if (request.signal.aborted || !(error instanceof TypeError)) throw error;
    return Response.json(
      {
        success: false,
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'The T3X API is unavailable. Try again shortly.',
        },
      },
      {
        status: 503,
        headers: { 'cache-control': 'no-store', 'x-t3x-request-failure': 'SERVICE_UNAVAILABLE' },
      }
    );
  }

  if (LOGIN_PATHS.has(route) && upstream.ok) {
    const payload = (await upstream.json()) as {
      success?: boolean;
      data?: Record<string, unknown> & { api_key?: unknown };
    };
    const data = payload.data;
    const token = data?.api_key;
    if (!data || typeof token !== 'string' || !token.startsWith('t3xs_')) {
      return Response.json(
        { success: false, error: { code: 'BAD_GATEWAY', message: 'Session was not issued' } },
        { status: 502 }
      );
    }
    const { api_key: _, ...safeData } = data;
    const headers = responseHeaders(upstream);
    headers.set('content-type', 'application/json');
    headers.append('set-cookie', sessionCookie(token));
    return new Response(JSON.stringify({ ...payload, data: safeData }), {
      status: upstream.status,
      headers,
    });
  }

  const headers = responseHeaders(upstream);
  if (route === 'v1/auth/logout' && (upstream.ok || upstream.status === 401)) {
    headers.append('set-cookie', sessionCookie('', 0));
  }
  return new Response(upstream.body, { status: upstream.status, headers });
}
