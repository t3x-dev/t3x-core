import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { z } from 'zod';

const saved = vi.hoisted(() => ({ key: null as string | null }));
vi.mock('@t3x-dev/storage', () => ({ getGitHubToken: async () => saved.key }));

import { clearGitHubCache } from '../lib/github-read';
import { createGitHubTools } from '../lib/workspace-assistant/github-tools';

const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const requested = () => fetchMock.mock.calls.map(([url]) => url);

/** Answers by address. Anything else is a public 404. */
function serve(pages: Record<string, unknown>) {
  fetchMock.mockImplementation(async (url) => {
    const page = pages[url];
    if (page instanceof Response) return page.clone();
    if (page === undefined) return new Response('{}', { status: 404 });
    return new Response(typeof page === 'string' ? page : JSON.stringify(page));
  });
}

function tools(richMessages = true, ownerId?: string) {
  const context = {
    capability: (
      name: string,
      description: string,
      schema: z.ZodType,
      execute: (input: never) => unknown
    ) => ({
      definition: { name, description, input_schema: {} },
      execute: async (input: unknown) => execute(schema.parse(input) as never),
    }),
    prepared: { input: { richMessages } },
  } as never;
  return createGitHubTools({} as never, context, { ownerId });
}
const read = (input: Record<string, unknown>, ownerId?: string) =>
  // biome-ignore lint/suspicious/noExplicitAny: compact assertions on a model-facing result
  tools(true, ownerId).readGitHub.execute(
    { owner: 'octo', repo: 'app', ...input },
    'op'
  ) as Promise<any>;

const API = 'https://api.github.com/repos/octo/app';
const RAW = 'https://raw.githubusercontent.com/octo/app';

describe('reading public GitHub from Workspace chat', () => {
  beforeEach(() => {
    clearGitHubCache();
    fetchMock.mockReset();
    saved.key = null;
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('reads a file without an account, and continues a long one', async () => {
    const lines = Array.from({ length: 3000 }, (_, index) => `line ${index + 1}`);
    serve({ [`${RAW}/feature/x/src/a%20b.ts`]: lines.join('\n') });
    const input = { action: 'file', path: 'src/a b.ts', ref: 'feature/x' };
    const first = await read(input);
    expect(first).toMatchObject({ status: 'available', partial: true });
    const rest = await read({ ...input, fromLine: first.nextLine });
    expect(rest.content.startsWith(`line ${first.nextLine}\n`)).toBe(true);
    // The second part comes from memory.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const headers = new Headers(fetchMock.mock.calls[0][1].headers);
    expect(headers.has('authorization')).toBe(false);
  });

  it('lists a folder', async () => {
    serve({
      [`${API}/contents/src`]: [
        { type: 'dir', path: 'src/lib' },
        { type: 'file', path: 'src/index.ts' },
      ],
    });
    const { content } = await read({ action: 'file', path: 'src' });
    expect(JSON.parse(content)).toEqual({ folder: ['src/lib/', 'src/index.ts'] });
  });

  it('reads an issue with its comments, and keeps pull requests out of the issue list', async () => {
    const issue = { number: 4, title: 'Slow', state: 'open', user: { login: 'ana' }, body: 'Why?' };
    serve({
      [`${API}/issues/4`]: { ...issue, comments: 1 },
      [`${API}/issues/4/comments?per_page=30`]: [{ user: { login: 'bo' }, body: 'Agreed' }],
      [`${API}/issues?state=open&per_page=50`]: [issue, { number: 5, pull_request: {} }],
    });
    expect(JSON.parse((await read({ action: 'issue', number: 4 })).content)).toMatchObject({
      number: 4,
      body: 'Why?',
      comments: [{ author: 'bo', body: 'Agreed' }],
    });
    const listed = JSON.parse((await read({ action: 'issues' })).content);
    expect(listed.map((item: { number: number }) => item.number)).toEqual([4]);
  });

  it('says that private repositories are out of reach', async () => {
    serve({});
    expect(await read({ action: 'repository' })).toEqual({
      status: 'unavailable',
      message: expect.stringContaining('may be private'),
    });
  });

  it('says when the hourly limit is reached and when to try again', async () => {
    const reset = String(Math.floor(Date.now() / 1000) + 600);
    serve({
      [`${API}/pulls?state=open&per_page=30`]: new Response('{}', {
        status: 403,
        headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': reset },
      }),
    });
    const { message } = await read({ action: 'pull_requests' });
    expect(message).toMatch(/without a key.*about (9|10) minutes/);
  });

  it('follows a renamed repository but never leaves GitHub', async () => {
    const moved = (location: string) => new Response(null, { status: 301, headers: { location } });
    const commits = `${API}/commits?per_page=30`;
    serve({
      [commits]: moved('https://api.github.com/repositories/1/commits'),
      'https://api.github.com/repositories/1/commits': [{ sha: 'abc', commit: { message: 'Hi' } }],
    });
    expect((await read({ action: 'commits' })).content).toContain('Hi');

    clearGitHubCache();
    fetchMock.mockClear();
    serve({ [commits]: moved('http://169.254.169.254/latest') });
    expect(await read({ action: 'commits' })).toMatchObject({ status: 'unavailable' });
    expect(requested()).toEqual([commits]);
  });

  it('refuses addresses that are not a plain repository or path', async () => {
    serve({});
    await expect(read({ action: 'file', owner: '..', path: 'a' })).rejects.toThrow();
    await expect(read({ action: 'file', repo: 'app/../../user', path: 'a' })).rejects.toThrow();
    expect(await read({ action: 'file', path: '../../other/repo/main/a' })).toMatchObject({
      status: 'unavailable',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses very large and binary files', async () => {
    serve({ [`${RAW}/HEAD/big.txt`]: 'x'.repeat(1_500_001), [`${RAW}/HEAD/a.bin`]: 'a\0b' });
    expect((await read({ action: 'file', path: 'big.txt' })).message).toContain('too large');
    expect((await read({ action: 'file', path: 'a.bin' })).message).toContain('not text');
  });

  it('can be turned off, and is part of rich chat only', () => {
    expect(tools(false)).toEqual({});
    vi.stubEnv('T3X_ASSISTANT_GITHUB', 'false');
    expect(tools()).toEqual({});
  });

  describe('with a personal key', () => {
    const url = `${API}/contents/a.ts`;
    const file = { type: 'file', encoding: 'base64', content: btoa('private') };
    const sentKeys = () =>
      fetchMock.mock.calls.map(([, init]) => new Headers(init.headers).get('authorization'));
    beforeEach(() => {
      saved.key = 'personal-key';
    });

    it('reads a private file, and never answers anyone else from memory', async () => {
      serve({ [url]: file });
      const input = { action: 'file', path: 'a.ts' };
      expect(await read(input, 'ana')).toMatchObject({ content: 'private' });
      expect(sentKeys()).toEqual(['Bearer personal-key']);

      saved.key = null;
      serve({});
      expect(await read(input, 'bo')).toMatchObject({ status: 'unavailable' });
      saved.key = 'another-key';
      expect(await read(input, 'bo')).toMatchObject({ status: 'unavailable' });
    });

    it("does not use a person's key for an agent", async () => {
      serve({ [`${RAW}/HEAD/a.ts`]: 'public' });
      expect(await read({ action: 'file', path: 'a.ts' })).toMatchObject({ content: 'public' });
      expect(sentKeys()).toEqual([null]);
      expect(tools().prepareGitHubChange).toBeUndefined();
    });

    it('never sends a GitHub Enterprise key to github.com', async () => {
      const input = { action: 'commits' };
      vi.stubEnv('T3X_GITHUB_MCP_URL', 'https://github.example.com/mcp/');
      serve({ [`${API}/commits?per_page=30`]: [] });
      expect(await read(input, 'ana')).toMatchObject({ status: 'available' });
      expect(sentKeys()).toEqual([null]);

      fetchMock.mockClear();
      const enterprise = 'https://github.example.com/api/v3';
      vi.stubEnv('T3X_GITHUB_API_URL', `${enterprise}/`);
      serve({ [`${enterprise}/repos/octo/app/commits?per_page=30`]: [] });
      expect(await read(input, 'ana')).toMatchObject({ status: 'available' });
      expect(sentKeys()).toEqual(['Bearer personal-key']);
    });

    it('says when the key was refused', async () => {
      serve({ [url]: new Response('{}', { status: 401 }) });
      const { message } = await read({ action: 'file', path: 'a.ts' }, 'ana');
      expect(message).toContain('did not accept the key');
    });
  });
});
