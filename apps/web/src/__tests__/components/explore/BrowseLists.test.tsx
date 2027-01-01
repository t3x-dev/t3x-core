// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ExploreExperience } from '@/components/explore/ExploreExperience';

const route = vi.hoisted(() => ({ query: '', push: vi.fn(), replace: vi.fn() }));
vi.mock('next/link', async () => {
  const { createElement } = await import('react');
  return {
    useLinkStatus: () => ({ pending: false }),
    default: ({
      onNavigate,
      prefetch: _prefetch,
      ...props
    }: Record<string, unknown> & { onNavigate?: () => void }) =>
      createElement('a', {
        ...props,
        onClick: (event: Event) => {
          event.preventDefault();
          onNavigate?.();
        },
      }),
  };
});
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(route.query),
  useRouter: () => ({ push: route.push, replace: route.replace }),
}));
const base = '/api/v1/public/explore/';
const project = (id: string) => ({
  projectId: id,
  name: `Field survey ${id}`,
  namespace: 'science',
  description: 'Field observations',
  tags: ['survey'],
  icon: null,
  path: `/science/${id}`,
  fields: null,
  repositoryPath: null,
  createdAt: '2026-12-01T12:00:00Z',
  updatedAt: null,
});
const first = project('first');
const second = project('second');
const replacement = project('replacement');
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
const startingQuery = 'type=projects&q=field&tag=survey';
const opens = (name: string) => new RegExp(`^${name} `);
function listing() {
  return render(<ExploreExperience viewer="guest" />);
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
    expect(url.pathname).toBe(base + 'projects');
    expect(url.searchParams.get('q')).toBe('field');
    expect(url.searchParams.get('tag')).toBe('survey');
    if (url.searchParams.has('cursor'))
      return ok(page([refreshed && withdrawn ? replacement : second]));
    return ok(page([first], 'page-two'));
  });
  const list = listing();
  expect(await screen.findByRole('button', { name: 'Remove Tag: survey' })).toBeVisible();
  fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));
  const title = await screen.findByRole('link', { name: opens(second.name) });
  title.focus();
  screen.getByRole('main', { name: 'Discover' }).scrollTop = 425;
  fireEvent.click(title);
  expect(title).toHaveAttribute('href', '/science/second');
  list.unmount();
  refreshed = true;
  route.query = startingQuery;
  listing();
  const current = await screen.findByRole('link', {
    name: opens(withdrawn ? replacement.name : second.name),
  });
  expect(screen.getByRole('searchbox')).toHaveValue('field');
  await waitFor(() => expect(screen.getByRole('main', { name: 'Discover' }).scrollTop).toBe(425));
  if (withdrawn) expect(screen.queryByRole('link', { name: opens(second.name) })).toBeNull();
  else expect(current).toHaveFocus();
  const calls = fetch.mock.calls.map(([path]) => new URL(String(path), 'http://local'));
  expect(calls.filter((url) => url.searchParams.get('cursor') === 'page-two')).toHaveLength(2);
});

it('retries a failed page without clearing what is there', async () => {
  let failNext = true;
  const fetch = transport((url) => {
    expect(url.pathname).toBe(base + 'projects');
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
  expect(await screen.findByRole('link', { name: opens(first.name) })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
  expect(await screen.findByRole('button', { name: 'Retry next page' })).toBeVisible();
  expect(screen.getByRole('link', { name: opens(first.name) })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Retry next page' }));
  expect(await screen.findByRole('link', { name: opens(second.name) })).toBeVisible();
  expect(screen.getByRole('link', { name: opens(first.name) })).toBeVisible();
  const calls = fetch.mock.calls
    .map(([path]) => new URL(String(path), 'http://local'))
    .filter((url) => url.pathname === base + 'projects');
  expect(calls.filter((url) => !url.searchParams.has('cursor'))).toHaveLength(1);
  expect(calls.filter((url) => url.searchParams.get('cursor') === 'page-two')).toHaveLength(2);
});

it('asks every public list for the same words and tag, also from an earlier link', async () => {
  route.query = 'q=field&projectTag=survey';
  const fetch = transport((url) =>
    url.pathname.endsWith('/collections') ? ok({ items: [] }) : ok(page([]))
  );
  listing();
  await waitFor(() =>
    expect(
      fetch.mock.calls.map(([path]) => new URL(String(path), 'http://local').pathname)
    ).toEqual(expect.arrayContaining([base + 'catalog', base + 'projects']))
  );
  const paramsFor = (name: string) => {
    const url = fetch.mock.calls
      .map(([path]) => new URL(String(path), 'http://local'))
      .find((url) => url.pathname === base + name)!;
    return Object.fromEntries(url.searchParams);
  };
  expect(paramsFor('projects')).toEqual({ q: 'field', limit: '8', tag: 'survey' });
  expect(paramsFor('catalog')).toEqual({
    q: 'field',
    limit: '8',
    group: 'artifact',
    tags: 'survey',
  });
});
