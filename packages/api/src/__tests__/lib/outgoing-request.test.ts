import { afterEach, expect, it, vi } from 'vitest';
import {
  BlockedAddressError,
  fetchOutgoing,
  fetchOutgoingPage,
  isBlockedUrl,
} from '../../lib/outgoing-request';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it.each([
  'http://127.0.0.1/',
  'http://localhost/',
  'http://localhost./',
  'http://10.0.0.1/',
  'http://100.64.0.1/',
  'http://169.254.169.254/latest/meta-data',
  'http://0.1.2.3/',
  'http://2130706433/',
  'http://[::1]/',
  'http://[fc00::1]/',
  'http://[fe80::1]/',
  'http://[::ffff:a00:1]/',
  'http://[64:ff9b::7f00:1]/',
  'http://name.invalid/',
  'ftp://93.184.216.34/',
  'not a url',
])('blocks %s and never sends a request to it', async (url) => {
  const request = vi.fn();
  vi.stubGlobal('fetch', request);
  expect(await isBlockedUrl(url)).toBe(true);
  await expect(fetchOutgoing(url)).rejects.toBeInstanceOf(BlockedAddressError);
  expect(request).not.toHaveBeenCalled();
});

it('ignores the private addresses that the Runner may call', async () => {
  vi.stubEnv('RUNNER_ENDPOINT_ALLOWLIST', 'http://127.0.0.1:9000');
  expect(await isBlockedUrl('http://127.0.0.1:9000/')).toBe(true);
});

it('returns a redirect without following it and reads only the allowed size', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/' } })
    )
    .mockResolvedValueOnce(new Response('x'.repeat(100)));
  vi.stubGlobal('fetch', request);
  expect((await fetchOutgoing('http://93.184.216.34/', { redirect: 'follow' })).status).toBe(302);
  expect(request).toHaveBeenCalledWith(
    'http://93.184.216.34/',
    expect.objectContaining({ redirect: 'manual' })
  );
  expect(await (await fetchOutgoing('http://93.184.216.34/', {}, 10)).text()).toBe('x'.repeat(10));
});

it('follows a page to a public address only, and not forever', async () => {
  const to = (location: string) => new Response(null, { status: 302, headers: { location } });
  const request = vi
    .fn()
    .mockResolvedValueOnce(to('/moved'))
    .mockResolvedValueOnce(new Response('page'))
    .mockResolvedValueOnce(to('http://169.254.169.254/latest/meta-data'));
  vi.stubGlobal('fetch', request);
  const page = await fetchOutgoingPage('http://93.184.216.34/', {}, 10);
  expect(await page.text()).toBe('page');
  expect(request.mock.calls[1]?.[0]).toBe('http://93.184.216.34/moved');

  await expect(fetchOutgoingPage('http://93.184.216.34/', {}, 10)).rejects.toBeInstanceOf(
    BlockedAddressError
  );
  expect(request).toHaveBeenCalledTimes(3);

  request.mockImplementation(async () => to('/again'));
  await expect(fetchOutgoingPage('http://93.184.216.34/', {}, 10)).rejects.toThrow(
    'Too many redirects'
  );
});
