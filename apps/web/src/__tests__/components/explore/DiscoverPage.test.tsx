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
  reviews: vi.fn(),
  showcase: vi.fn(),
  likes: vi.fn(),
  saveLike: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(mocks.query),
  useRouter: () => ({ push: mocks.push, replace: vi.fn() }),
}));
vi.mock('@/infrastructure/exploreEditorPicks', () => ({ fetchExploreEditorPicks: mocks.picks }));
vi.mock('@/infrastructure/exploreShowcase', () => ({
  fetchExploreShowcase: mocks.showcase,
  fetchExploreLikes: mocks.likes,
  saveExploreLike: mocks.saveLike,
}));
vi.mock('@/infrastructure/contentSnapshots', () => ({ fetchContentPage: mocks.content }));
vi.mock('@/infrastructure/explore', () => ({
  fetchPublicProjects: mocks.projects,
  fetchGuestProjects: mocks.guestProjects,
  fetchOwnRecentProjects: mocks.own,
  fetchPublicCatalogTags: mocks.tags,
}));
vi.mock('@/hooks/schemas/useSchemaCatalog', () => ({
  useSchemaCatalog: mocks.catalog,
  useSchemaCollections: mocks.collections,
}));
vi.mock('@/hooks/projects/useOpenReviews', () => ({ useOpenReviews: mocks.reviews }));
vi.mock('@/hooks/shared/useSession', () => ({
  useSessionUserId: () => 'u1',
  useSessionUser: () => ({ id: 'u1', name: 'Dana', avatar_url: null }),
  useSession: () => ({ getUser: () => ({ name: 'Dana' }), setUser: vi.fn(), clear: vi.fn() }),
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
const noDays = [0, 0, 0, 0, 0, 0, 0];
const shownItem = (title: string, more: object = {}) => ({
  id: `t3x/${title.toLowerCase().replaceAll(' ', '-')}`,
  kind: 'template',
  title,
  owner: 't3x',
  path: `/t3x/${title.toLowerCase().replaceAll(' ', '-')}`,
  icon: null,
  description: `About the ${title}`,
  topic: 'life',
  choice: null,
  strengths: [`The best of ${title}`],
  rules: 10,
  parts: 3,
  values: 20,
  versions: 1,
  uses: { total: 0, week: noDays },
  likes: { total: 0, week: noDays },
  createdAt: '2026-12-01T00:00:00Z',
  use: null,
  example: null,
  madeFrom: null,
  ...more,
});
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
  mocks.reviews.mockReturnValue({});
  mocks.showcase.mockResolvedValue({ items: [] });
  mocks.likes.mockResolvedValue({ ids: [] });
});

it('opens with the search even before anything has loaded, or when it cannot load', async () => {
  mocks.showcase.mockRejectedValue(new Error('Not now'));
  render(<ExploreExperience viewer="guest" />);
  const start = within(screen.getByRole('region', { name: 'Start here' }));
  expect(start.getByRole('heading', { name: 'What are you starting?' })).toBeVisible();
  expect(start.getByRole('searchbox')).toBeVisible();
  expect(await card('Garden')).toBeVisible();
  expect(screen.queryByRole('region', { name: 'What stands out' })).toBeNull();
  expect(mocks.own).not.toHaveBeenCalled();
  expect(mocks.projects).not.toHaveBeenCalled();
  expect(mocks.likes).not.toHaveBeenCalled();
  expect(screen.queryByRole('region', { name: 'Yours' })).toBeNull();
});

it('keeps what an editor picked and why, unless the page shows it already', async () => {
  mocks.picks.mockResolvedValue({
    items: [
      { kind: 'project', item: project('Greenhouse'), reason: 'Read the log.', editor: 'T3X' },
      { kind: 'project', item: project('Garden'), reason: 'Shown above.', editor: 'T3X' },
    ],
  });
  mocks.showcase.mockResolvedValue({
    items: [shownItem('Garden', { kind: 'project', path: '/community/Garden' })],
  });
  render(<ExploreExperience viewer="guest" />);
  await screen.findByRole('region', { name: 'What stands out' });
  const picks = within(await screen.findByRole('region', { name: 'Editor’s picks' }));
  expect(picks.getByRole('link')).toHaveTextContent('Read the log.');
});

it('shows real parts of a finished template, never how they are stored', async () => {
  mocks.showcase.mockResolvedValue({
    items: [
      shownItem('Docker Compose', {
        id: 't3x/docker-compose',
        path: '/t3x/docker-compose',
        example: {
          'compose.yaml': { services: { web: { image: 'wordpress:6' }, db: { image: 'mysql:8' } } },
          'compose.prod.yaml': {
            services: { web: { environment: { url: 'https://notes.example.com' } } },
          },
        },
      }),
    ],
  });
  render(<ExploreExperience viewer="guest" />);
  const inside = await screen.findByRole('list', { name: 'Inside Docker Compose' });
  const address = within(inside).getByText('notes.example.com');
  // One long word takes the smallest letters, so the card holds it.
  expect(address).toHaveAttribute('data-size', 'small');
  expect(address.closest('a')).toHaveAttribute('href', '/t3x/docker-compose');
  expect(inside).not.toHaveTextContent('.yaml');
});

it('ranks by what is new, and says what each one is best at and how strong it is', async () => {
  const used = { total: 3, week: [0, 0, 0, 0, 0, 1, 2] };
  mocks.showcase.mockResolvedValue({
    items: [
      shownItem('Trip plan', { rules: 40 }),
      shownItem('Product plan', { topic: 'work', uses: used }),
    ],
  });
  render(<ExploreExperience viewer="guest" />);
  const board = within(await screen.findByRole('region', { name: 'What’s taking off' }));
  const names = () => board.getAllByRole('button', { name: /plan$/ }).map((b) => b.textContent);
  expect(names()).toEqual(['Product plan', 'Trip plan']);
  expect(board.getByText(/^3 new this week · 10 rules/)).toBeVisible();
  expect(board.queryByText(/0 new/)).toBeNull();
  expect(board.getAllByText('The best of Product plan')).toHaveLength(2);
  fireEvent.click(board.getByRole('button', { name: 'Strongest' }));
  expect(names()).toEqual(['Trip plan', 'Product plan']);
  expect(board.getByText('Most rules')).toBeVisible();
  fireEvent.click(board.getByRole('button', { name: 'Trip plan' }));
  expect(board.getByText('Rules checked').parentElement).toHaveTextContent('40the most here');
  fireEvent.click(board.getByRole('button', { name: 'Work' }));
  expect(names()).toEqual(['Product plan']);
  expect(board.getByRole('link', { name: 'Sign in to like Product plan' })).toBeVisible();
});

it('saves a like, and takes it back when it was not saved', async () => {
  mocks.showcase.mockResolvedValue({ items: [shownItem('Trip plan')] });
  mocks.saveLike.mockResolvedValueOnce({ liked: true, likes: 5 });
  render(<ExploreExperience viewer="member" />);
  const heart = await screen.findByRole('button', { name: 'Like Trip plan' });
  fireEvent.click(heart);
  expect(heart).toHaveAttribute('aria-pressed', 'true');
  expect(mocks.saveLike).toHaveBeenCalledWith('t3x/trip-plan', true);
  await waitFor(() => expect(heart).toHaveTextContent('5'));
  mocks.saveLike.mockRejectedValueOnce(new Error('Not now'));
  fireEvent.click(heart);
  expect(heart).toHaveAttribute('aria-pressed', 'false');
  await waitFor(() => expect(heart).toHaveAttribute('aria-pressed', 'true'));
});

it('shows what people changed only when somebody did', async () => {
  const madeFrom = {
    title: 'Trip plan',
    path: '/t3x/trip-plan',
    changed: { path: ['trip.yaml', 'destination'], before: 'Kyoto', after: 'Porto' },
    added: ['venues.yaml'],
  };
  mocks.showcase.mockResolvedValue({
    items: [shownItem('Trip plan'), shownItem('Band on tour', { kind: 'project', madeFrom })],
  });
  render(<ExploreExperience viewer="guest" />);
  const theirs = await screen.findByRole('region', { name: 'See how others made it theirs' });
  expect(within(theirs).getAllByRole('link')).toHaveLength(1);
  expect(theirs).toHaveTextContent('t3x started from Trip planDestinationKyotoPortoAddedVenues');
});

it('finds a match while someone types, also deep inside an example', async () => {
  mocks.showcase.mockResolvedValue({
    items: [
      shownItem('Trip plan', { example: { 'trip.yaml': { goal: 'Late cherry blossom' } } }),
      shownItem('Product plan'),
    ],
  });
  render(<ExploreExperience viewer="guest" />);
  await screen.findByRole('region', { name: 'What stands out' });
  const input = screen.getByRole('searchbox');
  input.focus();
  fireEvent.change(input, { target: { value: 'cherry' } });
  const matches = within(screen.getByRole('list', { name: 'Matches' }));
  expect(matches.getAllByRole('link')).toHaveLength(1);
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  expect(matches.getByRole('link', { name: /^Trip plan/ })).toHaveFocus();
  fireEvent.click(matches.getByRole('button', { name: /Search everything for/ }));
  expect(pushed()).toBe('/explore?q=cherry');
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
  expect(await screen.findByText('Welcome back, Dana. Last change: Book the van')).toBeVisible();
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
  expect(screen.queryByRole('link', { name: /Your repositories|New repository/i })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Account menu' })).toBeNull();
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
