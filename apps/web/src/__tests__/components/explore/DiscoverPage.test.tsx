// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { ExploreExperience } from '@/components/explore/ExploreExperience';
import { clearQueryCache } from '@/hooks/shared/useQuery';

const mocks = vi.hoisted(() => ({
  query: '',
  push: vi.fn(),
  picks: vi.fn(),
  content: vi.fn(),
  catalog: vi.fn(),
  collections: vi.fn(),
  tags: vi.fn(),
  projects: vi.fn(),
  guestProjects: vi.fn(),
  own: vi.fn(),
  repository: vi.fn(),
  reviews: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(mocks.query),
  useRouter: () => ({ push: mocks.push, replace: vi.fn() }),
}));
vi.mock('@/infrastructure/exploreEditorPicks', () => ({ fetchExploreEditorPicks: mocks.picks }));
vi.mock('@/infrastructure/contentSnapshots', () => ({ fetchContentPage: mocks.content }));
vi.mock('@/infrastructure/explore', () => ({
  fetchPublicProjects: mocks.projects,
  fetchGuestProjects: mocks.guestProjects,
  fetchOwnRecentProjects: mocks.own,
  fetchPublicRepository: mocks.repository,
  fetchPublicCatalogTags: mocks.tags,
}));
vi.mock('@/hooks/schemas/useSchemaCatalog', () => ({
  useSchemaCatalog: mocks.catalog,
  useSchemaCollections: mocks.collections,
}));
vi.mock('@/hooks/projects/useOpenReviews', () => ({ useOpenReviews: mocks.reviews }));
vi.mock('@/hooks/shared/useSession', () => ({
  useSessionUserId: () => 'u1',
  useSession: () => ({ getUser: () => ({ name: 'Dana' }) }),
}));

const project = (name: string, fields: number | null = null) => ({
  projectId: name,
  name,
  namespace: 'community',
  description: `About ${name}`,
  tags: [],
  path: `/community/${name}`,
  fields,
});
const schema = {
  identity: {
    canonicalName: 't3x/care-checklist',
    displayName: 'Care checklist',
    description: 'An everyday routine.',
    publisher: 't3x',
    ownerProjectId: null,
  },
  release: { kind: 'schema', artifactVersionId: 'v1', version: '1.0.0', hash: 'sha256:exact' },
  definition: { pathCount: 6 },
};
const listed = (...items: unknown[]) => ({ items, has_more: false, next_cursor: null });
const catalog = (...items: unknown[]) => ({
  loading: false,
  data: { items, has_more: false },
  retry: vi.fn(),
});
const card = (name: string) => screen.findByRole('link', { name: new RegExp(`^${name} `) });
const pushed = () => mocks.push.mock.lastCall![0];

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  clearQueryCache();
  vi.resetAllMocks();
  mocks.query = '';
  mocks.picks.mockResolvedValue({ items: [] });
  mocks.content.mockResolvedValue(listed());
  mocks.collections.mockReturnValue({
    items: [{ id: 'work-life', title: 'Work & Life' }],
    loading: false,
    retry: vi.fn(),
  });
  mocks.catalog.mockReturnValue(catalog(schema));
  mocks.tags.mockResolvedValue({ items: ['care', 'plants'] });
  mocks.projects.mockResolvedValue(listed(project('Garden')));
  mocks.guestProjects.mockResolvedValue(listed(project('Garden'), project('Kyoto', 21)));
  mocks.own.mockResolvedValue([]);
  mocks.repository.mockResolvedValue(null);
  mocks.reviews.mockReturnValue({});
});

it('shows a visitor a real project with its real values first', async () => {
  mocks.repository.mockResolvedValue({
    project: project('Kyoto', 21),
    readme: null,
    values: {
      content: {
        trees: [{ key: 'trip', slots: { budget: '$3,200', days: 'Three days' }, children: [] }],
      },
      schema: null,
      commits: [],
      moreCommits: false,
    },
  });
  render(<ExploreExperience viewer="guest" />);
  const hero = await screen.findByRole('region', { name: 'Start here' });
  // Nobody picked one, so the project that shares the most opens the page.
  expect(within(hero).getByRole('link', { name: 'Open Kyoto', exact: true })).toHaveAttribute(
    'href',
    '/community/Kyoto'
  );
  expect(await within(hero).findByText('$3,200')).toBeVisible();
  fireEvent.click(within(hero).getByRole('button', { name: 'Show another' }));
  expect(within(hero).getAllByRole('link')[0]).toHaveAttribute('href', '/community/Garden');
  expect(within(hero).getByText('About Garden')).toBeVisible();
  expect(mocks.own).not.toHaveBeenCalled();
  expect(mocks.projects).not.toHaveBeenCalled();
  expect(screen.queryByRole('region', { name: 'Yours' })).toBeNull();
  expect(mocks.catalog.mock.calls.every((call) => call[3] === 'guest')).toBe(true);
});

it('puts a picked project first and says why', async () => {
  mocks.picks.mockResolvedValue({
    items: [
      { kind: 'schema', item: schema, reason: 'Make care repeatable.', editor: 'T3X' },
      { kind: 'project', item: project('Greenhouse'), reason: 'Read the log.', editor: 'T3X' },
    ],
  });
  render(<ExploreExperience viewer="guest" />);
  expect(await screen.findByText('Read the log. Picked by T3X.')).toBeVisible();
  expect(screen.getAllByRole('link', { name: /Open Greenhouse/ })[0]).toHaveAttribute(
    'href',
    '/community/Greenhouse'
  );
  const others = within(screen.getByRole('region', { name: 'Editor’s picks' }));
  expect(others.getByRole('link')).toHaveTextContent('Make care repeatable.');
});

it('takes a member back to their own work, with the status only on their own cards', async () => {
  mocks.own.mockResolvedValue([
    {
      project_id: 'p1',
      name: 'house-move',
      namespace: 'dana',
      canonical_path: '/dana/house-move',
      fields_count: 12,
      last_change: { message: 'Book the van', at: '2026-12-01T00:00:00Z' },
    },
  ]);
  mocks.reviews.mockReturnValue({
    data: { total: 1, projects: [{ project_id: 'p1', needs_decision: 1, blocked: 0, ready: 0 }] },
  });
  render(<ExploreExperience viewer="member" />);
  expect(await screen.findByRole('heading', { name: 'Welcome back, Dana' })).toBeVisible();
  expect(screen.getByText('Book the van')).toBeVisible();
  const own = within(screen.getByRole('region', { name: 'Yours' }));
  expect(own.getByRole('link', { name: /^house-move/ })).toHaveTextContent(
    'house-moveNeeds decision dana · 12 fields'
  );
  expect((await card('Garden')).textContent).not.toContain('Needs decision');
});

it('uses one card for projects, Schemas and content, and leaves out what is empty', async () => {
  render(<ExploreExperience viewer="guest" />);
  expect(await card('Kyoto')).toHaveTextContent('community · 21 fieldsAbout Kyoto'.slice(0, 21));
  expect(await card('Garden')).toHaveAttribute('href', '/community/Garden');
  expect(await card('Care checklist')).toHaveAttribute(
    'href',
    '/explore/schemas/t3x/care-checklist/1.0.0'
  );
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Content' })).toBeNull());
  expect(document.querySelector('main img')).toBeNull();
});

it('focuses search with / without intercepting typing, and searches in the same page', () => {
  const view = render(<ExploreExperience viewer="member" />);
  const input = screen.getByRole('searchbox', { name: 'Search everything public' });
  expect(fireEvent.keyDown(document, { key: '/', ctrlKey: true })).toBe(true);
  expect(fireEvent.keyDown(document, { key: '/', isComposing: true })).toBe(true);
  expect(input).not.toHaveFocus();
  expect(fireEvent.keyDown(document, { key: '/' })).toBe(false);
  expect(input).toHaveFocus();
  expect(fireEvent.keyDown(input, { key: '/' })).toBe(true);
  fireEvent.change(input, { target: { value: '  team/service  ' } });
  fireEvent.submit(input.closest('form')!);
  expect(mocks.push).toHaveBeenCalledWith('/explore?q=team%2Fservice', { scroll: false });
  view.unmount();
  expect(fireEvent.keyDown(document, { key: '/' })).toBe(true);
});

it('keeps the words in the search box when the type changes, and drops them when cleared', () => {
  mocks.query = 'type=projects&q=old&tag=plants';
  const view = render(<ExploreExperience viewer="member" />);
  const input = screen.getByRole('searchbox');
  const types = within(screen.getByRole('group', { name: 'Type' }));
  expect(types.getByRole('button', { name: 'Projects' })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.change(input, { target: { value: '  A+B & 花  ' } });
  fireEvent.click(types.getByRole('button', { name: 'All' }));
  expect(Object.fromEntries(new URL(pushed(), 'http://local').searchParams)).toEqual({
    q: 'A+B & 花',
    tag: 'plants',
  });
  fireEvent.change(input, { target: { value: '' } });
  fireEvent.click(types.getByRole('button', { name: 'Schemas' }));
  expect(pushed()).toBe('/explore?type=schemas&tag=plants');
  mocks.query = 'q=restored';
  view.rerender(<ExploreExperience viewer="member" />);
  expect(input).toHaveValue('restored');
});

it('shows only Schemas for a Schema filter, and removes each filter by itself', async () => {
  mocks.query = 'q=garden&publisher=alice&collection=work-life';
  render(<ExploreExperience viewer="member" />);
  const query = new URLSearchParams(mocks.catalog.mock.lastCall![1]);
  expect(Object.fromEntries(query)).toMatchObject({
    group: 'artifact',
    q: 'garden',
    publisher: 'alice',
    collection: 'work-life',
  });
  expect(mocks.projects).not.toHaveBeenCalled();
  expect(mocks.content).not.toHaveBeenCalled();
  expect(screen.queryByRole('region', { name: 'Start here' })).toBeNull();
  const active = within(screen.getByRole('group', { name: 'Active filters' }));
  fireEvent.click(active.getByRole('button', { name: 'Remove Work & Life' }));
  expect(pushed()).toBe('/explore?q=garden&publisher=alice');
  fireEvent.click(active.getByRole('button', { name: 'Remove “garden”' }));
  expect(pushed()).toBe('/explore?publisher=alice&collection=work-life');
  fireEvent.click(active.getByRole('button', { name: 'Clear all' }));
  expect(pushed()).toBe('/explore');
});

it('chooses Schemas together with a Schema topic', () => {
  render(<ExploreExperience viewer="guest" />);
  fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
  fireEvent.change(screen.getByRole('combobox', { name: 'Schema topic' }), {
    target: { value: 'work-life' },
  });
  expect(pushed()).toBe('/explore?collection=work-life&type=schemas');
});

it('says once that nothing matches, and offers a way out', async () => {
  mocks.query = 'q=nothing';
  mocks.projects.mockResolvedValue(listed());
  mocks.catalog.mockReturnValue(catalog());
  render(<ExploreExperience viewer="member" />);
  expect(await screen.findByText('Nothing public matches that yet')).toBeVisible();
  expect(screen.queryByRole('region', { name: 'Projects' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
  expect(pushed()).toBe('/explore');
});

it('requests tag suggestions for the selected type', async () => {
  mocks.query = 'type=schemas';
  render(<ExploreExperience viewer="guest" />);
  fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Tag' }), { target: { value: 'Care' } });
  await waitFor(() =>
    expect(mocks.tags).toHaveBeenCalledWith('type=schemas&q=Care&limit=20', expect.any(AbortSignal))
  );
});

it('keeps one list usable while only the failed one retries', async () => {
  const retry = vi.fn();
  mocks.catalog.mockReturnValue({ loading: false, error: 'Could not load schemas', retry });
  render(<ExploreExperience viewer="member" />);
  const schemas = within(screen.getByRole('region', { name: 'Schemas' }));
  expect(schemas.getByRole('alert')).toHaveTextContent('Could not load schemas');
  expect(await card('Garden')).toBeVisible();
  fireEvent.click(schemas.getByRole('button', { name: 'Try again' }));
  expect(retry).toHaveBeenCalledOnce();
  expect(mocks.projects).toHaveBeenCalledOnce();
});

it('retries only the projects and cancels a request that nobody waits for', async () => {
  mocks.projects
    .mockRejectedValueOnce(new Error('Could not load projects'))
    .mockImplementationOnce(() => new Promise(() => {}));
  const view = render(<ExploreExperience viewer="member" />);
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('Could not load projects');
  expect(await card('Care checklist')).toBeVisible();
  fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
  expect(mocks.projects).toHaveBeenCalledTimes(2);
  const signal = mocks.projects.mock.lastCall?.[1];
  expect(signal?.aborted).toBe(false);
  view.unmount();
  expect(signal?.aborted).toBe(true);
});

it('reads only what the chosen type needs', async () => {
  mocks.query = 'type=projects';
  render(<ExploreExperience viewer="member" />);
  expect(await card('Garden')).toBeVisible();
  expect(mocks.collections).toHaveBeenCalledWith(false, 'member');
  expect(mocks.catalog.mock.calls.every((call) => call[2] === false)).toBe(true);
  expect(mocks.content).not.toHaveBeenCalled();
  expect(mocks.own).not.toHaveBeenCalled();
});

it('gives a guest only public destinations', async () => {
  render(<ExploreExperience viewer="guest" />);
  await card('Garden');
  const header = within(screen.getByRole('link', { name: 'T3X home' }).closest('header')!);
  expect(header.getByRole('link', { name: 'T3X home' })).toHaveAttribute('href', '/explore');
  expect(header.getByRole('link', { name: 'Discover', current: 'page' })).toBeVisible();
  expect(header.getByRole('link', { name: 'Create account' })).toBeVisible();
  expect(header.getByRole('link', { name: 'Sign in' })).toBeVisible();
  expect(header.queryByRole('link', { name: 'Browse' })).toBeNull();
  expect(
    screen.queryByRole('link', { name: /Your repositories|New repository|Account settings/i })
  ).toBeNull();
});

it('never opens a repository library for a guest following a saved member URL', () => {
  mocks.query = 'type=schemas&studioTarget=private&scope=mine&branch=main&workspace=draft';
  render(<ExploreExperience viewer="guest" />);
  expect(screen.queryByRole('heading', { name: 'Schema library' })).toBeNull();
  expect(
    mocks.catalog.mock.calls.every(
      ([project, , , viewer]) => project === null && viewer === 'guest'
    )
  ).toBe(true);
});
