// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { ExploreExperience } from '@/components/explore/ExploreExperience';
import { clearQueryCache } from '@/hooks/shared/useQuery';

const api = vi.hoisted(() => ({
  query: '',
  push: vi.fn(),
  projects: vi.fn(),
  catalog: vi.fn(),
  collections: vi.fn(),
  project: vi.fn(),
  release: vi.fn(),
  tags: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(api.query),
  useRouter: () => ({ push: api.push }),
}));
vi.mock('@/infrastructure/explore', () => ({
  fetchPublicProjects: api.projects,
  fetchPublicProject: api.project,
  fetchGuestRelease: api.release,
  readGuestExplore: vi.fn().mockResolvedValue({ items: [], next_cursor: null, has_more: false }),
  fetchExploreRelease: api.release,
  fetchPublicCatalogTags: api.tags,
}));
vi.mock('@/infrastructure/schemaCatalog', () => ({
  fetchGuestCatalog: api.catalog,
  fetchGuestCollections: api.collections,
  fetchSchemaCollections: api.collections,
}));
function page<T>(item: T, cursor: string | null) {
  return { items: [item], next_cursor: cursor, has_more: !!cursor };
}
function project(name: string) {
  return {
    name,
    projectId: name,
    tags: [],
    readme: '',
    access: { readable: ['overview'], actions: [] },
  };
}
function schema(name: string) {
  return {
    identity: { canonicalName: `t3x/${name}`, displayName: name, tags: [] },
    release: { artifactVersionId: name, version: '1.0' },
    definition: { pathCount: 2, nodes: [] },
  };
}
beforeEach(() => {
  sessionStorage.clear();
  vi.resetAllMocks();
  clearQueryCache();
  api.collections.mockResolvedValue([]);
  api.tags.mockResolvedValue({ items: [] });
  api.projects.mockImplementation(async (query) =>
    query.includes('cursor=')
      ? page(project('second-project'), null)
      : page(project('first-project'), 'next')
  );
  api.catalog.mockImplementation(async (query) =>
    query.includes('publicSourceProjectId=')
      ? { items: [], next_cursor: null, has_more: false }
      : query.includes('cursor=')
        ? page(schema('second-schema'), null)
        : page(schema('first-schema'), 'next')
  );
  api.project.mockResolvedValue(project('second-project'));
  api.release.mockResolvedValue({
    item: schema('second-schema'),
    artifactHash: 'hash',
    manifest: {},
  });
});

it('retries a failed Topic list without resetting Schema results', async () => {
  api.query = 'type=schemas';
  api.collections
    .mockRejectedValueOnce(new Error('Topic request failed'))
    .mockResolvedValueOnce([{ id: 'work-life', title: 'Work & Life' }]);
  render(<ExploreExperience viewer="member" pageView="browse" />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Topic request failed');
  expect(screen.getByRole('button', { name: 'first-schema', exact: true })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Try topics again' }));
  expect(await screen.findByRole('button', { name: 'Work & Life' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'first-schema', exact: true })).toBeVisible();
  expect(api.collections).toHaveBeenCalledTimes(2);
});

it.each([
  'projects',
  'schemas',
])('reopens the loaded %s results at their scroll position with current server data', async (type) => {
  const filter = type === 'schemas' ? 'publisher=alice' : 'projectTag=organic';
  const query = `type=${type}&q=garden&${filter}&layout=list`;
  api.query = query;
  const list = render(
    <ExploreExperience viewer="member" pageView="browse" sessionScope="account-a" />
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));
  const name = type === 'schemas' ? 'second-schema' : 'second-project';
  const row = await screen.findByRole('button', { name, exact: true });
  screen.getByRole('main', { name: 'Browse' }).scrollTop = 740;
  row.focus();
  fireEvent.click(row);
  const href = new URL(api.push.mock.lastCall![0], 'http://local');
  list.unmount();
  api.query = href.search.slice(1);
  const detail = render(
    <ExploreExperience
      viewer="member"
      sessionScope="account-a"
      pageView="browse"
      releaseAddress={
        type === 'schemas'
          ? { canonicalName: 't3x/second-schema', version: '1.0', pathname: href.pathname }
          : undefined
      }
    />
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Back to Browse' }));
  expect(api.push.mock.lastCall![0]).toBe(`/explore/browse?${query}`);
  detail.unmount();
  // Public eligibility can change while the reader inspects the detail.
  if (type === 'schemas') api.catalog.mockResolvedValueOnce(page(schema('fresh-schema'), 'next'));
  else api.projects.mockResolvedValueOnce(page(project('fresh-project'), 'next'));
  api.query = query;
  render(<ExploreExperience viewer="member" sessionScope="account-a" pageView="browse" />);
  expect(await screen.findByRole('button', { name, exact: true })).toBeVisible();
  expect(screen.getByRole('searchbox')).toHaveValue('garden');
  expect(screen.getByRole('button', { name: 'List view', pressed: true })).toBeVisible();
  expect(screen.getByText('Loaded 2')).toBeVisible();
  expect(screen.queryByRole('button', { name: /^first-/ })).toBeNull();
  await waitFor(() => expect(screen.getByRole('main', { name: 'Browse' }).scrollTop).toBe(740));
  expect(screen.getByRole('button', { name, exact: true })).toHaveFocus();
});

it.each([
  'projects',
  'schemas',
])('retries a failed %s next page without losing the loaded page', async (type) => {
  api.query = `type=${type}`;
  const fetchPage = type === 'schemas' ? api.catalog : api.projects;
  const first = type === 'schemas' ? schema('first-schema') : project('first-project');
  const second = type === 'schemas' ? schema('second-schema') : project('second-project');
  let failNext = true;
  fetchPage.mockImplementation(async (query: string) => {
    if (!query.includes('cursor=')) return page(first, 'next');
    if (failNext) {
      failNext = false;
      throw new Error('Temporary outage');
    }
    return page(second, null);
  });
  render(<ExploreExperience viewer="member" pageView="browse" />);
  const firstName = type === 'schemas' ? 'first-schema' : 'first-project';
  const secondName = type === 'schemas' ? 'second-schema' : 'second-project';
  expect(await screen.findByRole('button', { name: firstName, exact: true })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
  expect(await screen.findByRole('button', { name: 'Retry next page' })).toBeVisible();
  expect(screen.getByRole('alert')).toHaveTextContent('Temporary outage');
  expect(screen.getByRole('button', { name: firstName, exact: true })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Retry next page' }));
  expect(await screen.findByRole('button', { name: secondName, exact: true })).toBeVisible();
  expect(screen.getByRole('button', { name: firstName, exact: true })).toBeVisible();
  expect(fetchPage.mock.calls.filter(([query]) => !query.includes('cursor='))).toHaveLength(1);
  expect(fetchPage.mock.calls.filter(([query]) => query.includes('cursor='))).toHaveLength(2);
});

it.each([
  'query',
  'session',
])('drops the previous paging depth when the %s changes', async (change) => {
  api.query = 'type=projects&q=garden';
  const list = render(
    <ExploreExperience viewer="member" sessionScope="member-a" pageView="browse" />
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));
  fireEvent.click(await screen.findByRole('button', { name: 'second-project', exact: true }));
  list.unmount();
  api.projects.mockClear();
  if (change === 'query') api.query = 'type=projects&q=plants';
  render(
    <ExploreExperience
      viewer="member"
      sessionScope={change === 'session' ? 'member-b' : 'member-a'}
      pageView="browse"
    />
  );
  expect(await screen.findByRole('button', { name: 'Load more' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'second-project', exact: true })).toBeNull();
  expect(api.projects).toHaveBeenCalledOnce();
});

it('ignores a late restoration page after a different query opens', async () => {
  api.query = 'type=projects&q=garden';
  const list = render(<ExploreExperience viewer="member" pageView="browse" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));
  fireEvent.click(await screen.findByRole('button', { name: 'second-project', exact: true }));
  list.unmount();
  let finish!: (result: ReturnType<typeof page>) => void;
  api.projects
    .mockResolvedValueOnce(page(project('first-project'), 'next'))
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    )
    .mockResolvedValueOnce(page(project('new-query'), null));
  const view = render(<ExploreExperience viewer="member" pageView="browse" />);
  await waitFor(() => expect(finish).toBeTypeOf('function'));
  const signal = api.projects.mock.lastCall![1];
  api.query = 'type=projects&q=new';
  view.rerender(<ExploreExperience viewer="member" pageView="browse" />);
  expect(await screen.findByRole('button', { name: 'new-query', exact: true })).toBeVisible();
  expect(signal.aborted).toBe(true);
  await act(async () => finish(page(project('obsolete'), null)));
  expect(screen.queryByRole('button', { name: 'obsolete', exact: true })).toBeNull();
});
