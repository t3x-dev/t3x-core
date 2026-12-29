import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PUBLIC_REPOSITORY_HEADER } from '@/domain/project/publicRepository';
import { proxy } from '@/proxy';

function createRequest(pathname: string, cookie?: string) {
  const headers = new Headers();
  if (cookie) {
    headers.set('cookie', cookie);
  }

  return new NextRequest(`http://localhost${pathname}`, { headers });
}

describe('proxy auth gating', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.AUTH_DISABLED;
    delete process.env.NEXT_PUBLIC_AUTH_DISABLED;
  });

  it('allows chat routes through when auth is disabled for local source dev', async () => {
    process.env.AUTH_DISABLED = 'true';

    const response = await proxy(createRequest('/chat'));

    expect(response.status).toBe(200);
    expect(response.headers.get('location')).toBeNull();
  });

  it('redirects unauthenticated chat routes to login when auth is enabled', async () => {
    process.env.AUTH_DISABLED = 'false';

    const response = await proxy(createRequest('/chat'));

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe('http://localhost/login?callbackUrl=%2Fchat');
  });

  it('preserves local query state in the post-login callback', async () => {
    process.env.AUTH_DISABLED = 'false';

    const response = await proxy(createRequest('/chat?projectId=project_1&view=canvas'));

    expect(response.headers.get('location')).toBe(
      'http://localhost/login?callbackUrl=%2Fchat%3FprojectId%3Dproject_1%26view%3Dcanvas'
    );
  });

  it('allows authenticated chat routes through when auth is enabled', async () => {
    process.env.AUTH_DISABLED = 'false';

    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          Response.json({ data: { actor_kind: 'human', credential_kind: 'session' } })
        )
    );
    const response = await proxy(createRequest('/chat', 't3x-session=test-key'));

    expect(response.status).toBe(200);
    expect(response.headers.get('location')).toBeNull();
  });

  it('allows the invitation landing route to capture its browser-only fragment', async () => {
    process.env.AUTH_DISABLED = 'false';

    const response = await proxy(createRequest('/invite'));

    expect(response.status).toBe(200);
    expect(response.headers.get('location')).toBeNull();
  });

  it('allows OAuth discovery before login and keeps consent behind the session gate', async () => {
    process.env.AUTH_DISABLED = 'false';

    expect((await proxy(createRequest('/.well-known/oauth-authorization-server'))).status).toBe(
      200
    );
    const consent = await proxy(
      createRequest('/settings/agent-access/authorize?client_id=editorial')
    );
    expect(consent.status).toBe(307);
    expect(consent.headers.get('location')).toBe(
      'http://localhost/login?callbackUrl=%2Fsettings%2Fagent-access%2Fauthorize%3Fclient_id%3Deditorial'
    );
  });

  it('removes legacy chat text before redirecting to login or rendering consent', async () => {
    for (const cookie of [undefined, 't3x-session=test-key']) {
      const result = await proxy(
        createRequest(
          '/settings/agent-access/authorize?state=keep&task=private-instruction&task=more',
          cookie
        )
      );
      expect(result.headers.get('location')).toBe(
        'http://localhost/settings/agent-access/authorize?state=keep'
      );
      expect(result.headers.get('referrer-policy')).toBe('no-referrer');
    }
  });

  it('reopens a bookmarked login return URL without propagating its legacy task', async () => {
    const callbackUrl = '/settings/agent-access/authorize?client_id=one&task=legacy';
    const result = await proxy(createRequest('/login?' + new URLSearchParams({ callbackUrl })));
    const clean = new URL(result.headers.get('location')!);
    expect(clean.pathname).toBe('/login');
    expect(clean.searchParams.get('callbackUrl')).toBe(
      '/settings/agent-access/authorize?client_id=one'
    );
    expect(result.headers.get('referrer-policy')).toBe('no-referrer');
    expect((await proxy(createRequest(clean.pathname + clean.search))).status).toBe(200);
  });

  it('opens Discover from the public homepage', async () => {
    const response = await proxy(createRequest('/?collection=tools'));
    expect(response.headers.get('location')).toBe('http://localhost/explore?collection=tools');
  });

  it.each([
    '/explore',
    '/explore/browse',
    '/explore/content/cs_fixed',
    '/explore/schemas/t3x/backup-plan/1.0.0',
  ])('allows the public Explore page %s without sharing cached member responses', async (path) => {
    const response = await proxy(createRequest(path));
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });

  it.each([
    '/explore/repo',
    '/explore/schemas/t3x/plan/latest',
  ])('preserves the ordinary session gate for %s', async (path) => {
    expect((await proxy(createRequest(path))).status).toBe(307);
  });

  it('gives a guest a public project at its own address, and hides whether another exists', async () => {
    const fetch = vi.fn(
      async (url: URL) => new Response(null, { status: url.pathname.endsWith('/open') ? 200 : 404 })
    );
    vi.stubGlobal('fetch', fetch);
    for (const path of ['/dana/open', '/dana/open/schemas', '/dana/open/history']) {
      const response = await proxy(createRequest(path));
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      expect(response.headers.get(`x-middleware-request-${PUBLIC_REPOSITORY_HEADER}`)).toBeTruthy();
    }
    for (const path of ['/dana/private', '/dana/missing']) {
      const response = await proxy(createRequest(path));
      expect(response.headers.get('location')).toBe(
        `http://localhost/login?callbackUrl=${encodeURIComponent(path)}`
      );
    }
    fetch.mockClear();
    // Other parts of a public project still ask for a sign-in.
    for (const path of ['/dana/open/settings', '/dana/open?branch=draft', '/settings/profile'])
      expect((await proxy(createRequest(path))).status).toBe(307);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('does not let a request claim to be a public reading', async () => {
    process.env.AUTH_DISABLED = 'true';
    const request = createRequest('/dana/private');
    request.headers.set(PUBLIC_REPOSITORY_HEADER, '1');
    const response = await proxy(request);
    expect(response.headers.get(`x-middleware-request-${PUBLIC_REPOSITORY_HEADER}`)).toBeNull();
  });

  it('returns an expired protected deep link to the exact target after sign-in', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 401 })));
    const target = '/owner/repo?branch=release%2Fv2&view=history';
    const response = await proxy(createRequest(target, 't3x-session=expired'));
    const location = new URL(response.headers.get('location')!);
    expect(location.pathname).toBe('/login');
    expect(location.searchParams.get('callbackUrl')).toBe(target);
  });
});
