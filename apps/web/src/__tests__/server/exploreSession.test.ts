import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/session/viewer/route';
import { readExploreSession, verifyHumanSession } from '@/server/browserApiProxy';
import { deferred } from '../hooks/deferred';

const cookie = vi.hoisted(() => vi.fn());
vi.mock('next/headers', () => ({ cookies: async () => ({ get: cookie }) }));
beforeEach(() => {
  cookie.mockReset();
  vi.stubEnv('AUTH_DISABLED', 'false');
  vi.stubEnv('NEXT_PUBLIC_AUTH_DISABLED', 'false');
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it('resolves an anonymous visit without a private API request, and never caches the viewer response', async () => {
  const response = await GET();
  expect(await response.json()).toEqual({ viewer: 'guest' });
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(fetch).not.toHaveBeenCalled();
});

it('shares only simultaneous checks for the same credential and sees its subsequent revocation', async () => {
  const first = deferred<Response>();
  vi.mocked(fetch)
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce(new Response(null, { status: 401 }));
  const navigation = verifyHumanSession('first-session');
  const prefetch = verifyHumanSession('first-session');
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(await verifyHumanSession('second-session')).toBe('guest');
  first.resolve(Response.json({ data: { actor_kind: 'human', credential_kind: 'session' } }));
  expect(await Promise.all([navigation, prefetch])).toEqual(['member', 'member']);

  vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 401 }));
  expect(await verifyHumanSession('first-session')).toBe('guest');
  expect(fetch).toHaveBeenCalledTimes(3);
});

it('checks again after an unavailable session verification', async () => {
  vi.mocked(fetch)
    .mockResolvedValueOnce(new Response(null, { status: 429 }))
    .mockResolvedValueOnce(
      Response.json({ data: { actor_kind: 'human', credential_kind: 'session' } })
    );
  expect(await verifyHumanSession('recovering-session')).toBe('unavailable');
  expect(await verifyHumanSession('recovering-session')).toBe('member');
  expect(fetch).toHaveBeenCalledTimes(2);
});

it.each([
  [401, null],
  [200, { actor_kind: 'human', credential_kind: 'api-key' }],
  [200, { actor_kind: 'agent', credential_kind: 'mcp' }],
] as const)('rejects an expired or non-session credential (%s, %j)', async (status, data) => {
  cookie.mockReturnValue({ value: 'untrusted-cookie-value' });
  vi.mocked(fetch).mockResolvedValue(Response.json({ data }, { status }));
  expect(await readExploreSession()).toEqual({ viewer: 'guest' });
});

it('uses distinct member render scopes when sessions change without returning either credential', async () => {
  cookie.mockReturnValueOnce({ value: 't3xs_first' }).mockReturnValueOnce({ value: 't3xs_second' });
  vi.mocked(fetch).mockImplementation(async () =>
    Response.json({ data: { actor_kind: 'human', credential_kind: 'session' } })
  );
  const first = await readExploreSession();
  const second = await readExploreSession();
  expect(first.viewer).toBe('member');
  expect(second.viewer).toBe('member');
  expect(first).not.toEqual(second);
  expect(JSON.stringify([first, second])).not.toContain('t3xs');
  const credentialHash = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode('t3xs_first')
  );
  expect(first).not.toEqual({
    viewer: 'member',
    scope: Buffer.from(credentialHash).toString('hex'),
  });
});

it('preserves the local development member view without authentication', async () => {
  vi.stubEnv('NEXT_PUBLIC_AUTH_DISABLED', 'true');
  expect(await readExploreSession()).toEqual({ viewer: 'member', scope: 'local' });
  expect(fetch).not.toHaveBeenCalled();
});
