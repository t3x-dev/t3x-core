// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ContentSnapshotPage from '@/app/explore/content/[snapshotId]/page';
import { ExploreExperience } from '@/components/explore/ExploreExperience';

const route = vi.hoisted(() => ({ query: '', push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(route.query),
  useRouter: () => ({ push: route.push, replace: route.replace }),
}));
// Supply only the guest session that the server component normally resolves from cookies.
vi.mock('@/app/explore/ExploreRoute', () => ({
  ExploreRoute: ({ snapshotId }: { snapshotId: string }) => (
    <ExploreExperience viewer="guest" snapshotId={snapshotId} />
  ),
}));
const base = '/api/v1/public/explore/';
const summary = (id: string) => ({
  snapshotId: id,
  title: `Field survey ${id}`,
  summary: 'Field observations',
  tags: ['survey'],
  publisher: { namespaceId: 'space-id', slug: 'science' },
  publishedAt: '2026-12-01T12:00:00Z',
});
const first = summary('first');
const second = summary('second');
const replacement = summary('replacement');
const detail = {
  ...second,
  bodyFormat: 't3x.semantic-content/v1',
  bodyHash: 'sha256:' + '1'.repeat(64),
  body: { trees: [{ key: 'observation', slots: { bird: 'heron' }, children: [] }], relations: [] },
  schemaStatus: 'unbound',
  schemaRelease: null,
  sourceProject: null,
};
const page = (items: unknown[], cursor: string | null = null) => ({
  items,
  has_more: cursor !== null,
  next_cursor: cursor,
});
type ResponseFor = (url: URL) => Response;
const ok = (data: unknown) => Response.json({ success: true, data });
function transport(respond: ResponseFor) {
  const mock = vi.fn(async (path: RequestInfo | URL, options?: RequestInit) => {
    expect(options?.credentials).toBe('omit');
    const url = new URL(String(path), 'http://localhost');
    if (url.pathname === base + 'tags') return ok({ items: ['survey'] });
    return respond(url);
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}
const startingQuery = 'type=content&q=field&contentTag=survey&layout=list';
function listing() {
  return render(<ExploreExperience viewer="guest" pageView="browse" />);
}
function snapshot() {
  return render(<ExploreExperience viewer="guest" snapshotId="second" />);
}
beforeEach(() => {
  sessionStorage.clear();
  vi.clearAllMocks();
  route.query = startingQuery;
});
afterEach(() => {
  vi.unstubAllGlobals();
});

it.each([
  false,
  true,
])('returns from the second page with current public rows (withdrawn=%s)', async (withdrawn) => {
  let refreshed = false;
  const fetch = transport((url) => {
    if (url.pathname === base + 'content/second') return ok(detail);
    expect(url.pathname).toBe(base + 'content');
    expect(url.searchParams.get('q')).toBe('field');
    expect(url.searchParams.get('tag')).toBe('survey');
    if (url.searchParams.has('cursor'))
      return ok(page([refreshed && withdrawn ? replacement : second]));
    return ok(page([first], 'page-two'));
  });
  const list = listing();
  expect(await screen.findByRole('link', { name: 'survey' })).toHaveAttribute(
    'href',
    '/explore/browse?type=content&contentTag=survey'
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));
  const title = await screen.findByRole('button', { name: second.title, exact: true });
  title.focus();
  screen.getByRole('main', { name: 'Browse' }).scrollTop = 425;
  fireEvent.click(title);
  const location = new URL(route.push.mock.lastCall![0], 'http://local');
  expect(location.pathname).toBe('/explore/content/second');
  list.unmount();
  route.query = location.search.slice(1);
  const read = snapshot();
  expect(await screen.findByRole('heading', { name: second.title })).toBeVisible();
  expect(screen.getByText('heron', { exact: true })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /schema|source/i })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Back to Browse' }));
  expect(route.push.mock.lastCall![0]).toBe('/explore/browse?' + startingQuery);
  read.unmount();
  refreshed = true;
  route.query = startingQuery;
  listing();
  const current = await screen.findByRole('button', {
    name: withdrawn ? replacement.title : second.title,
    exact: true,
  });
  expect(screen.getByRole('searchbox')).toHaveValue('field');
  expect(screen.getByRole('button', { name: 'List view', pressed: true })).toBeVisible();
  await waitFor(() => expect(screen.getByRole('main', { name: 'Browse' }).scrollTop).toBe(425));
  if (withdrawn)
    expect(screen.queryByRole('button', { name: second.title, exact: true })).toBeNull();
  else expect(current).toHaveFocus();
  const calls = fetch.mock.calls.map(([path]) => new URL(String(path), 'http://local'));
  expect(calls.filter((url) => url.pathname === base + 'content/second')).toHaveLength(1);
  expect(calls.filter((url) => url.searchParams.get('cursor') === 'page-two')).toHaveLength(2);
});

it('retries a failed Content page without clearing published snapshots', async () => {
  let failNext = true;
  const fetch = transport((url) => {
    expect(url.pathname).toBe(base + 'content');
    if (!url.searchParams.has('cursor')) return ok(page([first], 'page-two'));
    if (failNext) {
      failNext = false;
      return Response.json(
        { success: false, error: { message: 'Temporary outage' } },
        { status: 500 }
      );
    }
    return ok(page([second]));
  });
  listing();
  expect(await screen.findByRole('button', { name: first.title, exact: true })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
  expect(await screen.findByRole('button', { name: 'Retry next page' })).toBeVisible();
  expect(screen.getByRole('button', { name: first.title, exact: true })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Retry next page' }));
  expect(await screen.findByRole('button', { name: second.title, exact: true })).toBeVisible();
  expect(screen.getByRole('button', { name: first.title, exact: true })).toBeVisible();
  const calls = fetch.mock.calls
    .map(([path]) => new URL(String(path), 'http://local'))
    .filter((url) => url.pathname === base + 'content');
  expect(calls.filter((url) => !url.searchParams.has('cursor'))).toHaveLength(1);
  expect(calls.filter((url) => url.searchParams.get('cursor') === 'page-two')).toHaveLength(2);
});

it('keeps Schema, Content and repository filters in their own public requests', async () => {
  route.query = 'q=field&publisher=schema-team&contentTag=survey&projectTag=botany';
  const fetch = transport((url) =>
    url.pathname.endsWith('/collections') ? ok({ items: [] }) : ok(page([]))
  );
  listing();
  await waitFor(() =>
    expect(
      fetch.mock.calls.map(([path]) => new URL(String(path), 'http://local').pathname)
    ).toEqual(expect.arrayContaining([base + 'content', base + 'catalog', base + 'projects']))
  );
  const paramsFor = (name: string) => {
    const url = fetch.mock.calls
      .map(([path]) => new URL(String(path), 'http://local'))
      .find((url) => url.pathname === base + name)!;
    return Object.fromEntries(url.searchParams);
  };
  expect(paramsFor('content')).toEqual({ q: 'field', limit: '24', tag: 'survey' });
  expect(paramsFor('projects')).toEqual({ q: 'field', limit: '24', tag: 'botany' });
  expect(paramsFor('catalog')).toEqual({
    q: 'field',
    limit: '24',
    group: 'artifact',
    publisher: 'schema-team',
  });
});

it.each([
  ['unbound', 'This version had no Schema binding.'],
  ['unknown', 'The Schema binding for this version could not be established.'],
  ['bound', 'This version used a Schema. A matching public release is unavailable.'],
] as const)('explains %s binding without guessing a release', async (status, explanation) => {
  route.query = '';
  transport((url) => {
    expect(url.pathname).toBe(base + 'content/second');
    return ok({ ...detail, schemaStatus: status });
  });
  snapshot();
  expect(await screen.findByText(explanation)).toBeVisible();
  expect(screen.getByText(/Fixed published snapshot/)).toBeVisible();
  expect(screen.queryByRole('link', { name: /Schema ·/ })).toBeNull();
});

it('reads and copies one fixed payload with its exact public links', async () => {
  route.query = '';
  const clipboard = vi.fn(async (_value: string) => {});
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: clipboard },
  });
  transport((url) => {
    expect(url.pathname).toBe(base + 'content/second');
    return ok({
      ...detail,
      body: {
        ...detail.body,
        relations: [{ from: 'observation', to: 'observation', type: 'follows' }],
      },
      schemaStatus: 'bound',
      schemaRelease: {
        canonicalName: 'science/observation',
        version: '1.2.0',
        artifactHash: `sha256:${'2'.repeat(64)}`,
      },
      sourceProject: { projectId: 'public-source', name: 'Source repository' },
    });
  });
  snapshot();
  expect(await screen.findByText('heron', { exact: true })).toBeVisible();
  expect(screen.getByText('follows', { exact: true })).toBeVisible();
  expect(screen.getByRole('link', { name: 'science/observation 1.2.0' })).toHaveAttribute(
    'href',
    '/explore/schemas/science/observation/1.2.0'
  );
  expect(screen.getByRole('link', { name: 'Source repository' })).toHaveAttribute(
    'href',
    '/explore/browse?project=public-source'
  );
  fireEvent.click(screen.getByText('Exact public payload'));
  fireEvent.click(screen.getByRole('button', { name: 'Copy JSON' }));
  await waitFor(() => expect(clipboard).toHaveBeenCalledOnce());
  const copied = JSON.parse(clipboard.mock.calls[0]![0]);
  expect(copied).toMatchObject({
    snapshotId: 'second',
    body: { trees: [{ slots: { bird: 'heron' } }], relations: [{ type: 'follows' }] },
    schemaRelease: { version: '1.2.0' },
  });
  expect(screen.getByText('Copied')).toBeVisible();
});

it.each([
  'missing',
  'mismatch',
])('does not substitute another revision on an unavailable direct link (%s)', async (condition) => {
  route.query = '';
  const fetch = transport((url) => {
    expect(url.pathname).toBe(base + 'content/second');
    return condition === 'missing'
      ? Response.json(
          { success: false, error: { code: 'NOT_FOUND', message: 'Public Content unavailable' } },
          { status: 404 }
        )
      : ok({ ...detail, snapshotId: 'newer' });
  });
  render(await ContentSnapshotPage({ params: Promise.resolve({ snapshotId: 'second' }) }));
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent(
    condition === 'missing' ? 'Public Content unavailable' : 'Snapshot identity does not match'
  );
  expect(fetch).toHaveBeenCalledOnce();
  expect(screen.queryByText(second.title)).toBeNull();
});
