// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { ExploreExperience } from '@/components/explore/ExploreExperience';

const mocks = vi.hoisted(() => ({
  query: '',
  picks: vi.fn(),
  content: vi.fn(),
  push: vi.fn(),
  replace: vi.fn(),
  catalog: vi.fn(),
  collections: vi.fn(),
  tags: vi.fn(),
  publicProjects: vi.fn(),
  publicProject: vi.fn(),
  release: vi.fn(),
  guestProjects: vi.fn(),
  guestProject: vi.fn(),
  guestRelease: vi.fn(),
  introduction: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(mocks.query),
  useRouter: () => ({ push: mocks.push, replace: mocks.replace }),
}));
vi.mock('@/infrastructure/exploreEditorPicks', () => ({ fetchExploreEditorPicks: mocks.picks }));
vi.mock('@/infrastructure/contentSnapshots', () => ({ fetchContentPage: mocks.content }));
vi.mock('@/infrastructure/explore', () => ({
  fetchPublicProjects: mocks.publicProjects,
  fetchPublicProject: mocks.publicProject,
  fetchExploreRelease: mocks.release,
  fetchGuestProjects: mocks.guestProjects,
  fetchGuestProject: mocks.guestProject,
  fetchGuestRelease: mocks.guestRelease,
  fetchSchemaTargets: vi.fn(),
  fetchPublicCatalogTags: mocks.tags,
}));
vi.mock('@/hooks/schemas/useSchemaCatalog', () => ({
  useSchemaCatalog: mocks.catalog,
  useSchemaCollections: mocks.collections,
  useSchemaIntroduction: mocks.introduction,
}));
vi.mock('@/components/project/StateAuthorReadme', () => ({
  StateAuthorReadme: ({ author }: { author: { readme: string } }) => <p>{author.readme}</p>,
}));
const item = {
  identity: {
    canonicalName: 't3x/care-checklist',
    displayName: 'Care checklist',
    description: 'An everyday routine.',
    tags: ['care'],
    family: 'open',
    publisher: 't3x',
    ownerProjectId: null,
    visibility: 'official',
  },
  release: { artifactVersionId: 'care-1', version: '1.0.0', hash: 'sha256:exact', kind: 'schema' },
  definition: { pathCount: 6, nodes: [], provides: ['t3x.starter.care-checklist'] },
  editorial: { reason: 'Make daily care repeatable.', editor: 'T3X' },
  presentationRef: null,
  license: 'MIT',
};
beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  mocks.query = '';
  mocks.picks.mockResolvedValue({
    items: [{ kind: 'schema', item, reason: item.editorial.reason, editor: 'T3X' }],
  });
  mocks.content.mockResolvedValue({ items: [], has_more: false, next_cursor: null });
  mocks.collections.mockReturnValue({
    items: [{ id: 'work-life', title: 'Work & Life', tags: ['care'] }],
    loading: false,
    retry: vi.fn(),
  });
  mocks.introduction.mockReturnValue({});
  mocks.catalog.mockReturnValue({
    loading: false,
    data: { items: [item], has_more: false },
    retry: vi.fn(),
  });
  mocks.tags.mockResolvedValue({ items: ['care', 'plants'] });
  mocks.publicProjects.mockResolvedValue({
    items: [
      {
        projectId: 'public',
        name: 'Garden',
        namespace: 'community',
        description: 'Plants',
        tags: ['plants'],
        repositoryPath: null,
      },
    ],
    next_cursor: null,
    has_more: false,
  });
  mocks.publicProject.mockResolvedValue({
    projectId: 'public',
    name: 'Garden',
    namespace: 'community',
    description: 'Plants',
    tags: ['plants'],
    readme: '# A public introduction',
    repositoryPath: null,
    access: {
      readable: ['overview', 'published-schemas', 'published-content'],
      actions: [],
    },
  });
  mocks.release.mockResolvedValue({
    item,
    artifactHash: item.release.hash,
    readme: '# Schema',
    manifest: {},
  });
});
it('uses real editorial releases and public projects while retaining visual cards', async () => {
  const { container } = render(<ExploreExperience viewer="member" />);
  expect(await screen.findByRole('button', { name: 'Garden', exact: true })).toBeInTheDocument();
  expect(mocks.picks).toHaveBeenCalledWith('all', expect.any(AbortSignal));
  expect(container.querySelector('img[src*="care.jpg"]')).not.toBeNull();
  const picks = within(screen.getByRole('region', { name: 'Editor’s picks' }));
  expect(picks.getByText('Make daily care repeatable.')).toBeVisible();
  expect(picks.getByText('Why selected')).toBeVisible();
  expect(picks.getByText('An everyday routine.')).toBeVisible();
  expect(picks.getByText('t3x · Schema · Official example')).toBeVisible();
  expect(picks.getByRole('link', { name: 'care' })).toHaveAttribute(
    'href',
    '/explore/browse?type=schemas&tags=care'
  );
  expect(screen.getAllByRole('link', { name: 'plants' })[0]).toHaveAttribute(
    'href',
    '/explore/browse?type=projects&projectTag=plants'
  );
  expect(picks.queryByRole('button', { name: 'Browse all' })).toBeNull();
  expect(screen.queryByText('128')).not.toBeInTheDocument();
  fireEvent.click(screen.getAllByRole('button', { name: 'Explore Care checklist' })[0]);
  const route = new URL(mocks.push.mock.calls.at(-1)![0], 'http://local');
  expect(route.pathname).toBe('/explore/schemas/t3x/care-checklist/1.0.0');
  expect(route.search).toBe('');
});
it.each([
  'discover',
  'browse',
] as const)('focuses search with / in %s without intercepting typing', (pageView) => {
  const view = render(<ExploreExperience viewer="member" pageView={pageView} />);
  const input = screen.getByRole('searchbox', { name: 'Search the public catalog' });
  expect(fireEvent.keyDown(document, { key: '/', ctrlKey: true })).toBe(true);
  expect(fireEvent.keyDown(document, { key: '/', isComposing: true })).toBe(true);
  expect(input).not.toHaveFocus();
  expect(fireEvent.keyDown(document, { key: '/' })).toBe(false);
  expect(input).toHaveFocus();
  expect(fireEvent.keyDown(input, { key: '/' })).toBe(true);
  fireEvent.change(input, { target: { value: '  team/service  ' } });
  fireEvent.submit(input.closest('form')!);
  expect(mocks.push).toHaveBeenCalledWith('/explore/browse?q=team%2Fservice', { scroll: false });
  view.unmount();
  expect(fireEvent.keyDown(document, { key: '/' })).toBe(true);
});

it('restores the chosen Browse category and layout without overriding an explicit catalog link', () => {
  const page = <ExploreExperience viewer="member" pageView="browse" />;
  const first = render(page);
  const category = (name: string) =>
    within(screen.getByRole('group', { name: 'Catalog type' })).getByRole('button', { name });
  fireEvent.click(category('Schemas'));
  fireEvent.click(screen.getByRole('button', { name: 'List view' }));
  first.unmount();
  mocks.query = 'type=projects&layout=grid';
  const link = render(page);
  expect(category('Projects')).toHaveAttribute('aria-pressed', 'true');
  link.unmount();
  mocks.query = '';
  render(page);
  expect(category('Schemas')).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: 'List view' })).toHaveAttribute('aria-pressed', 'true');
});

it('takes Discover category choices to typed Browse results', () => {
  render(<ExploreExperience viewer="member" />);
  fireEvent.click(
    within(screen.getByRole('group', { name: 'Catalog type' })).getByRole('button', {
      name: 'Content',
    })
  );
  expect(mocks.push).toHaveBeenCalledWith('/explore/browse?type=content', { scroll: false });
});
it.each([
  'discover',
  'browse',
] as const)('uses the current search text for type and view changes in %s, including an explicit clear', (pageView) => {
  mocks.query = 'type=projects&q=old&projectTag=plants&layout=list';
  const view = render(<ExploreExperience viewer="member" pageView={pageView} />);
  const input = screen.getByRole('searchbox', { name: 'Search the public catalog' });
  const types = within(screen.getByRole('group', { name: 'Catalog type' }));
  const other = pageView === 'discover' ? 'Browse' : 'Discover';
  const destination = pageView === 'discover' ? '/explore/browse' : '/explore';
  fireEvent.change(input, { target: { value: '  A+B & 花  ' } });
  expect(mocks.push).not.toHaveBeenCalled();
  const link = screen.getByRole('link', { name: other });
  const next = new URL(link.getAttribute('href')!, 'http://local');
  expect(next.pathname).toBe(destination);
  expect(next.searchParams.get('q')).toBe('A+B & 花');
  fireEvent.click(types.getByRole('button', { name: 'All' }));
  const all = new URL(mocks.push.mock.lastCall![0], 'http://local');
  expect(all.pathname).toBe('/explore/browse');
  expect(Object.fromEntries(all.searchParams)).toEqual({
    q: 'A+B & 花',
    projectTag: 'plants',
    layout: 'list',
  });
  fireEvent.change(input, { target: { value: '' } });
  fireEvent.click(types.getByRole('button', { name: 'Schemas' }));
  expect(mocks.push).toHaveBeenLastCalledWith(
    '/explore/browse?type=schemas&projectTag=plants&layout=list',
    { scroll: false }
  );
  expect(link.getAttribute('href')).not.toContain('q=');
  mocks.query = 'q=restored';
  view.rerender(<ExploreExperience viewer="member" pageView={pageView} />);
  expect(input).toHaveValue('restored');
});
it('carries a new Discover search into a topic and exposes removable scoped filters on return', () => {
  mocks.query = 'type=schemas&collection=work-life&projectTag=plants';
  render(<ExploreExperience viewer="member" />);
  const filters = within(screen.getByRole('group', { name: 'Active filters' }));
  expect(filters.queryByText(/plants/)).toBeNull();
  fireEvent.click(filters.getByRole('button', { name: 'Remove Schema topic: Work & Life' }));
  expect(mocks.push).toHaveBeenLastCalledWith('/explore?type=schemas&projectTag=plants', {
    scroll: false,
  });
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Care checklist' } });
  fireEvent.click(screen.getByRole('button', { name: 'Work & Life' }));
  expect(mocks.push).toHaveBeenLastCalledWith(
    '/explore/browse?type=schemas&collection=work-life&projectTag=plants&q=Care+checklist',
    { scroll: false }
  );
});
it.each([
  'discover',
  'browse',
] as const)('distinguishes no matches from an empty directory by object type in %s', async (pageView) => {
  mocks.query = 'projectTag=plants';
  mocks.publicProjects.mockResolvedValue({ items: [], next_cursor: null, has_more: false });
  mocks.catalog.mockReturnValue({ loading: false, data: { items: [], has_more: false } });
  const view = render(<ExploreExperience viewer="member" pageView={pageView} />);
  expect(await screen.findByText('No public projects match these filters.')).toBeVisible();
  expect(screen.getByText('No public schemas yet.')).toBeVisible();
  expect(await screen.findByText('No public Content snapshots yet.')).toBeVisible();
  expect(screen.queryByText(/No public projects yet/)).toBeNull();
  mocks.query = 'q=Release+definition&projectTag=plants';
  view.rerender(<ExploreExperience viewer="member" pageView={pageView} />);
  expect(await screen.findByText('No public snapshots match these filters.')).toBeVisible();
  expect(screen.getByText(/No schemas match these filters/)).toBeVisible();
  expect(await screen.findByText('No public projects match these filters.')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Clear project tag' }));
  expect(mocks.push).toHaveBeenLastCalledWith(
    pageView === 'browse'
      ? '/explore/browse?q=Release+definition'
      : '/explore?q=Release+definition',
    { scroll: false }
  );
});
it('links filtered All results to the matching section and distinguishes partial counts', async () => {
  mocks.query = 'projectTag=plants';
  mocks.publicProjects.mockResolvedValue({
    items: [{ projectId: 'garden', name: 'Garden', tags: ['plants'] }],
    has_more: true,
    next_cursor: 'more',
  });
  render(<ExploreExperience viewer="member" pageView="browse" />);
  const links = within(screen.getByRole('navigation', { name: 'Jump to results' }));
  const link = await links.findByRole('link', { name: 'Projects 1+' });
  const section = screen.getByRole('region', { name: 'Project results' });
  expect(link).toHaveAttribute('href', '#' + section.id);
  expect(section).toHaveAttribute('tabindex', '-1');
  const sidebar = within(screen.getByRole('complementary', { name: 'Filters' }));
  expect(sidebar.getByRole('link', { name: 'Projects 1+' })).toHaveAttribute(
    'href',
    '#' + section.id
  );
  fireEvent.change(sidebar.getByLabelText('Tag · projects'), { target: { value: 'another' } });
  expect(sidebar.queryByRole('link', { name: 'Projects 1+' })).toBeNull();
  fireEvent.click(sidebar.getByRole('button', { name: 'Apply tag · projects' }));
  expect(mocks.push).toHaveBeenLastCalledWith('/explore/browse?projectTag=another', {
    scroll: false,
  });
});
it.each([
  ['discover', 'grid'],
  ['browse', 'grid'],
  ['browse', 'list'],
] as const)('distinguishes identically named schemas in %s (%s) without merging releases', (pageView, layout) => {
  mocks.query = `type=schemas&layout=${layout}`;
  const releases = ['garden', 'wildlife'].map((source) => ({
    ...item,
    identity: {
      ...item.identity,
      displayName: 'Release definition',
      canonicalName: source + '/definition',
      description: null,
    },
    release: { ...item.release, artifactVersionId: source },
  }));
  mocks.catalog.mockReturnValue({
    loading: false,
    data: { items: [...releases, item], has_more: false },
  });
  render(<ExploreExperience viewer="member" pageView={pageView} />);
  const section = within(
    screen.getByRole('region', {
      name: pageView === 'discover' ? 'Recently published schemas' : 'Schema results',
    })
  );
  expect(section.getAllByRole('article')).toHaveLength(3);
  expect(section.queryByText('t3x/care-checklist')).toBeNull();
  for (const release of releases) {
    const name = release.identity.canonicalName;
    expect(section.getByText(name)).toBeVisible();
    expect(section.getByRole('button', { name: `Release definition (${name})` })).toBeVisible();
    fireEvent.click(section.getByRole('button', { name: `Explore Release definition (${name})` }));
    expect(new URL(mocks.push.mock.lastCall![0], 'http://local').pathname).toBe(
      `/explore/schemas/${name}/1.0.0`
    );
  }
});
it('sends filters to the schema server while keeping public project paging independent', async () => {
  mocks.query = 'view=browse&type=all&q=garden&publisher=alice&projectTag=plants';
  render(<ExploreExperience viewer="member" />);
  await waitFor(() => expect(mocks.publicProjects).toHaveBeenCalled());
  const schemaQuery = new URLSearchParams(mocks.catalog.mock.calls[0][1]);
  expect(schemaQuery.get('group')).toBe('artifact');
  expect(schemaQuery.get('publisher')).toBe('alice');
  expect(schemaQuery.get('q')).toBe('garden');
  expect(screen.getByText(/Topic filters Schemas only/)).toBeVisible();
  const projectQuery = new URLSearchParams(mocks.publicProjects.mock.calls[0][0]);
  expect(projectQuery.get('tag')).toBe('plants');
  expect(projectQuery.has('publisher')).toBe(false);
  expect(screen.getByRole('heading', { name: 'Schemas', exact: true })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Public projects', exact: true })).toBeInTheDocument();
  const navigation = within(screen.getByRole('navigation', { name: 'Global' }));
  expect(screen.getAllByRole('link', { name: 'Browse', exact: true })).toHaveLength(1);
  expect(
    within(screen.getByRole('group', { name: 'Catalog type' })).getByRole('button', {
      name: 'All',
      pressed: true,
    })
  ).toBeVisible();
  expect(navigation.getByRole('link', { name: 'Browse' })).toHaveAttribute('aria-current', 'page');
  expect(navigation.getByRole('link', { name: 'Discover' })).not.toHaveAttribute('aria-current');
  const discover = new URL(
    navigation.getByRole('link', { name: 'Discover' }).getAttribute('href')!,
    'http://local'
  );
  expect(Object.fromEntries(discover.searchParams)).toEqual({
    q: 'garden',
    publisher: 'alice',
    projectTag: 'plants',
  });
  expect(mocks.replace).toHaveBeenCalledWith(
    '/explore/browse?q=garden&publisher=alice&projectTag=plants',
    { scroll: false }
  );
  expect(screen.queryByRole('navigation', { name: 'Explore views' })).not.toBeInTheDocument();
});
it('distinguishes an empty Schema directory from a filter with no matches', () => {
  mocks.query = 'type=schemas';
  mocks.catalog.mockReturnValue({
    loading: false,
    data: { items: [], has_more: false },
    retry: vi.fn(),
  });
  const view = render(<ExploreExperience viewer="guest" pageView="browse" />);
  expect(screen.getByText('No public schemas yet.')).toBeVisible();
  mocks.query = 'type=schemas&collection=work-life';
  view.rerender(<ExploreExperience viewer="guest" pageView="browse" />);
  expect(screen.getByText(/No schemas match these filters/)).toBeVisible();
});
it('shows a failed Topic request and retries it separately from Schema results', () => {
  mocks.query = 'type=schemas';
  const retry = vi.fn();
  mocks.collections.mockReturnValue({
    items: [],
    loading: false,
    error: 'Offline',
    retry,
  });
  render(<ExploreExperience viewer="guest" pageView="browse" />);
  expect(screen.getByRole('alert')).toHaveTextContent('Topics unavailable: Offline');
  expect(screen.getByRole('button', { name: 'Care checklist' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Try topics again' }));
  expect(retry).toHaveBeenCalledOnce();
});
it('requests matching tag suggestions for the selected catalog type', async () => {
  mocks.query = 'view=browse&type=schemas';
  render(<ExploreExperience viewer="guest" />);
  fireEvent.change(screen.getByRole('textbox', { name: 'Tag · schemas' }), {
    target: { value: 'Care' },
  });
  await waitFor(() =>
    expect(mocks.tags).toHaveBeenCalledWith('type=schemas&q=Care&limit=20', expect.any(AbortSignal))
  );
});
it('resolves a release directly even when it is not on a loaded catalog page', async () => {
  mocks.query = 'catalogName=t3x%2Fcare-checklist&catalogVersion=1.0.0&catalogHash=sha256%3Aexact';
  render(<ExploreExperience viewer="member" />);
  expect(await screen.findByRole('heading', { name: 'Care checklist' })).toBeInTheDocument();
  expect(mocks.release).toHaveBeenCalledWith(
    'canonicalName=t3x%2Fcare-checklist&version=1.0.0&expectedHash=sha256%3Aexact',
    expect.any(AbortSignal)
  );
  await waitFor(() =>
    expect(mocks.replace).toHaveBeenCalledWith('/explore/schemas/t3x/care-checklist/1.0.0', {
      scroll: false,
    })
  );
  expect(mocks.catalog).toHaveBeenCalledWith(
    null,
    'canonical_name=t3x%2Fcare-checklist&limit=100',
    true,
    'guest'
  );
  expect(screen.getByRole('button', { name: 'Use Schema' })).toBeEnabled();
  const navigation = within(screen.getByRole('navigation', { name: 'Global' }));
  expect(navigation.getByRole('link', { name: 'Browse' })).toHaveAttribute(
    'href',
    '/explore/browse'
  );
  expect(screen.getByRole('button', { name: 'Back to Discover' })).toBeInTheDocument();
});
it('uses the short path identity and retains Browse context on the way back', async () => {
  mocks.query = 'view=browse&q=care';
  render(
    <ExploreExperience
      viewer="member"
      releaseAddress={{
        canonicalName: 't3x/care-checklist',
        version: '1.0.0',
        pathname: '/explore/schemas/t3x/care-checklist/1.0.0',
      }}
    />
  );
  expect(await screen.findByRole('heading', { name: 'Care checklist' })).toBeInTheDocument();
  expect(mocks.release).toHaveBeenCalledWith(
    'canonicalName=t3x%2Fcare-checklist&version=1.0.0',
    expect.any(AbortSignal)
  );
  fireEvent.click(screen.getByRole('button', { name: 'Back to Browse' }));
  expect(mocks.push).toHaveBeenCalledWith('/explore/browse?q=care', { scroll: false });
});
it('never replaces a legacy URL whose requested hash does not match', async () => {
  mocks.query = 'catalogName=t3x%2Fcare-checklist&catalogVersion=1.0.0&catalogHash=sha256%3Aother';
  mocks.release.mockRejectedValue(new Error('Release unavailable'));
  render(<ExploreExperience viewer="member" />);
  expect(await screen.findByText('Release unavailable')).toBeInTheDocument();
  expect(mocks.replace).not.toHaveBeenCalled();
});
it('shows a public introduction without inventing permission to open project contents', async () => {
  mocks.query = 'view=browse&type=projects&project=public';
  render(<ExploreExperience viewer="member" />);
  expect(await screen.findByText('# A public introduction')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Open project' })).not.toBeInTheDocument();
  const views = within(screen.getByRole('navigation', { name: 'Public project views' }));
  for (const link of views.getAllByRole('link')) {
    expect(link).toHaveAttribute('draggable', 'false');
  }
  expect(views.getByRole('link', { name: 'Published Schema' })).toHaveAttribute(
    'href',
    '#schema-versions'
  );
  expect(views.queryByRole('link', { name: /State|History|Settings/ })).toBeNull();
  expect(screen.getByText('Not declared for this repository')).toBeVisible();
  const navigation = within(screen.getByRole('navigation', { name: 'Global' }));
  expect(navigation.getByRole('link', { name: 'Browse' })).toHaveAttribute(
    'href',
    '/explore/browse?type=projects'
  );
  fireEvent.click(screen.getByRole('button', { name: 'Back to Browse' }));
  expect(mocks.push).toHaveBeenCalledWith('/explore/browse?type=projects', { scroll: false });
});
it('uses Discover as the default URL and lets the Browse path override a stale view query', () => {
  mocks.query = 'view=discover';
  const discover = render(<ExploreExperience viewer="member" />);
  expect(mocks.replace).toHaveBeenCalledWith('/explore', { scroll: false });
  discover.unmount();
  mocks.replace.mockClear();
  mocks.query = 'view=discover&q=care';
  render(<ExploreExperience viewer="member" pageView="browse" />);
  expect(screen.getByRole('main', { name: 'Browse' })).toBeInTheDocument();
  expect(mocks.replace).toHaveBeenCalledWith('/explore/browse?q=care', { scroll: false });
});

it('keeps the project results usable while only the Schema section retries', async () => {
  const retrySchema = vi.fn();
  mocks.catalog.mockReturnValue({
    loading: false,
    error: 'Could not load schemas',
    retry: retrySchema,
  });
  render(<ExploreExperience viewer="member" pageView="browse" />);

  const schemas = screen.getByRole('region', { name: 'Schema results' });
  const projects = screen.getByRole('region', { name: 'Project results' });
  expect(within(schemas).getByRole('alert')).toHaveTextContent('Could not load schemas');
  expect(
    await within(projects).findByRole('button', { name: 'Garden', exact: true })
  ).toBeVisible();
  fireEvent.click(within(schemas).getByRole('button', { name: 'Try again' }));
  expect(retrySchema).toHaveBeenCalledOnce();
  expect(mocks.publicProjects).toHaveBeenCalledOnce();
});

it('retries only the public projects and cancels an obsolete results request', async () => {
  mocks.publicProjects
    .mockRejectedValueOnce(new Error('Could not load projects'))
    .mockImplementationOnce(() => new Promise(() => {}));
  const view = render(<ExploreExperience viewer="member" pageView="browse" />);

  const schemas = screen.getByRole('region', { name: 'Schema results' });
  const projects = screen.getByRole('region', { name: 'Project results' });
  expect(await within(projects).findByRole('alert')).toHaveTextContent('Could not load projects');
  expect(within(schemas).getByRole('button', { name: 'Explore Care checklist' })).toBeVisible();
  fireEvent.click(within(projects).getByRole('button', { name: 'Try again' }));
  expect(mocks.publicProjects).toHaveBeenCalledTimes(2);
  const signal = mocks.publicProjects.mock.lastCall?.[1];
  expect(signal?.aborted).toBe(false);
  view.unmount();
  expect(signal?.aborted).toBe(true);
});

it('does not fetch Schema collections on a projects-only Browse page', async () => {
  mocks.query = 'type=projects';
  render(<ExploreExperience viewer="member" pageView="browse" />);
  expect(mocks.collections).toHaveBeenCalledWith(false, 'member');
  expect(await screen.findByRole('button', { name: 'Garden', exact: true })).toBeVisible();
});

it('shows only public destinations and reads when a guest opens Discover', async () => {
  mocks.guestProjects.mockResolvedValue({ items: [], next_cursor: null, has_more: false });
  render(<ExploreExperience viewer="guest" />);
  expect(await screen.findByText(/No public projects yet/)).toBeVisible();
  const header = within(screen.getByRole('link', { name: 'T3X home' }).closest('header')!);
  expect(header.getByRole('link', { name: 'T3X home' })).toHaveAttribute('href', '/explore');
  expect(header.getByRole('link', { name: 'Create account' })).toBeVisible();
  expect(header.getByRole('link', { name: 'Sign in' })).toBeVisible();
  expect(header.getByRole('link', { name: 'Discover', current: 'page' })).toBeVisible();
  expect(header.getByRole('link', { name: 'Browse' })).toBeVisible();
  expect(
    screen.queryByRole('link', {
      name: /Your repositories|New repository|Invitation|Account settings/i,
    })
  ).toBeNull();
  await waitFor(() => expect(mocks.guestProjects).toHaveBeenCalledOnce());
  expect(mocks.publicProjects).not.toHaveBeenCalled();
  expect(mocks.catalog.mock.calls.every((call) => call[3] === 'guest')).toBe(true);
  expect(mocks.collections).toHaveBeenCalledWith(true, 'guest');
});

it('asks guests to sign in for the exact published release and keeps filters', async () => {
  mocks.query = 'view=browse&collection=work-life&q=a%2Bb';
  mocks.guestRelease.mockResolvedValue({
    item: {
      ...item,
      presentationRef: { projectId: 'private', commitDigest: 'abc', presentationDigest: 'def' },
    },
    readme: 'Public release guide',
    manifest: { schema: {} },
    artifactHash: item.release.hash,
  });
  const pathname = '/explore/schemas/t3x/care-checklist/1.0.0';
  render(
    <ExploreExperience
      viewer="guest"
      releaseAddress={{
        canonicalName: item.identity.canonicalName,
        version: item.release.version,
        pathname,
      }}
    />
  );
  expect(await screen.findByText('Public release guide')).toBeVisible();
  const link = screen.getByRole('link', { name: 'Sign in to use this schema' });
  const target = new URL(link.getAttribute('href')!, window.location.origin);
  const callback = new URL(target.searchParams.get('callbackUrl')!, window.location.origin);
  expect(target.pathname).toBe('/login');
  expect(callback.pathname).toBe(pathname);
  expect(Object.fromEntries(callback.searchParams)).toEqual({
    view: 'browse',
    collection: 'work-life',
    q: 'a+b',
  });
  expect(screen.queryByRole('button', { name: 'Use Schema' })).toBeNull();
  expect(screen.queryByText('Exact source')).toBeNull();
  expect(screen.queryByRole('link', { name: 'Project introduction' })).toBeNull();
  expect(mocks.introduction.mock.calls.every(([pin]) => !pin)).toBe(true);
  expect(mocks.release).not.toHaveBeenCalled();
});

it.each([
  'guest',
  'member',
] as const)('routes disclosed Schema examples through the public introduction for a %s', async (viewer) => {
  const load = viewer === 'guest' ? mocks.guestRelease : mocks.release;
  load.mockResolvedValueOnce({
    item,
    artifactHash: item.release.hash,
    manifest: {},
    contentCases: [
      {
        snapshotId: 'example',
        title: 'Public example',
        sourceProject: { projectId: 'a/b', name: 'Garden' },
      },
      { snapshotId: 'hidden', title: 'Private source', sourceProject: null },
    ],
  });
  render(
    <ExploreExperience
      viewer={viewer}
      releaseAddress={{
        canonicalName: item.identity.canonicalName,
        version: item.release.version,
        pathname: '/explore/schemas/t3x/care-checklist/1.0.0',
      }}
    />
  );
  const examples = within(await screen.findByRole('region', { name: 'Public Content examples' }));
  expect(examples.getByRole('link', { name: 'Source repository · Garden' })).toHaveAttribute(
    'href',
    '/explore/browse?project=a%2Fb'
  );
  expect(examples.getAllByRole('link', { name: /Source repository/ })).toHaveLength(1);
  expect(examples.getByRole('link', { name: 'Private source' })).toHaveAttribute(
    'href',
    '/explore/content/hidden'
  );
});

it('does not offer editing to a reader with repository access alone', async () => {
  mocks.query = 'project=public';
  mocks.publicProject.mockResolvedValueOnce({
    projectId: 'public',
    name: 'Garden',
    tags: [],
    repositoryPath: '/project/public',
    access: { readable: ['overview', 'state'], actions: [] },
  });
  render(<ExploreExperience viewer="member" />);
  expect(await screen.findByRole('link', { name: 'State & branches' })).toBeVisible();
  expect(screen.queryByRole('link', { name: 'Edit in workspace' })).toBeNull();
});

it('clears the member project and keeps guests within the public introduction', async () => {
  mocks.query = 'project=public';
  mocks.publicProject.mockResolvedValue({
    projectId: 'public',
    name: 'Garden',
    tags: [],
    repositoryPath: '/project/public',
    readme: 'Member introduction',
    access: {
      readable: [
        'overview',
        'published-schemas',
        'published-content',
        'state',
        'branches',
        'history',
      ],
      actions: ['edit-repository', 'open-settings'],
    },
  });
  let finish!: (value: unknown) => void;
  mocks.guestProject.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  const view = render(<ExploreExperience viewer="member" />);
  expect(await screen.findByRole('link', { name: 'State & branches' })).toHaveAttribute(
    'href',
    '/project/public'
  );
  expect(screen.getByRole('link', { name: 'History' })).toHaveAttribute(
    'href',
    '/project/public/history'
  );
  expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute(
    'href',
    '/project/public/settings'
  );
  expect(screen.getByRole('link', { name: 'Edit in workspace' })).toHaveAttribute(
    'href',
    '/project/public?tab=workspace-shell'
  );
  view.rerender(<ExploreExperience viewer="guest" />);
  expect(screen.queryByText('Member introduction')).toBeNull();
  expect(screen.queryByRole('link', { name: 'Edit in workspace' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'State & branches' })).toBeNull();
  finish({
    projectId: 'public',
    name: 'Garden',
    tags: [],
    repositoryPath: null,
    readme: 'Public introduction',
    access: {
      readable: ['overview', 'published-schemas', 'published-content'],
      actions: [],
    },
  });
  expect(await screen.findByText('Public introduction', { selector: 'p' })).toBeVisible();
});

it('keeps Projects discovery inside public projects', async () => {
  mocks.query = 'type=projects';
  render(<ExploreExperience viewer="member" />);
  expect(await screen.findByRole('button', { name: 'Garden', exact: true })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Work & Life' })).toBeNull();
  fireEvent.click(
    within(screen.getByRole('region', { name: 'Public projects' })).getByRole('button', {
      name: 'Browse all',
    })
  );
  expect(mocks.push).toHaveBeenCalledWith('/explore/browse?type=projects', { scroll: false });
});

it('opens fixed Content and project recommendations and scopes both tag links to their matching directory', async () => {
  const snapshot = {
    snapshotId: 'cs_garden',
    title: 'Garden guide',
    summary: 'Plant notes',
    tags: ['field'],
    publisher: { slug: 'alba' },
    publishedAt: '2026-12-03',
  };
  const project = { projectId: 'garden', name: 'Garden beds', tags: ['plants'], namespace: 'alba' };
  mocks.picks.mockResolvedValue({
    items: [
      { kind: 'content', item: snapshot, reason: 'Compare outdoor planting dates.', editor: 'T3X' },
      { kind: 'project', item: project, reason: 'Read the greenhouse project log.', editor: 'T3X' },
    ],
  });
  mocks.content.mockResolvedValue({
    items: [snapshot, { ...snapshot, snapshotId: 'another', tags: ['Field'] }],
    has_more: false,
    next_cursor: null,
  });
  render(<ExploreExperience viewer="member" />);
  const picks = within(await screen.findByRole('region', { name: 'Editor’s picks' }));
  expect(await picks.findByText('Compare outdoor planting dates.')).toBeVisible();
  expect(picks.getByText('Read the greenhouse project log.')).toBeVisible();
  expect(picks.getAllByText('Why selected')).toHaveLength(2);
  expect(picks.getByText('Plant notes')).toBeVisible();
  fireEvent.click(picks.getByRole('button', { name: 'Explore Garden guide' }));
  expect(mocks.push).toHaveBeenLastCalledWith('/explore/content/cs_garden', { scroll: false });
  fireEvent.click(picks.getByRole('button', { name: 'Explore Garden beds' }));
  expect(mocks.push).toHaveBeenLastCalledWith('/explore?project=garden', { scroll: false });
  const topics = within(screen.getByRole('complementary', { name: 'Browse by topic' }));
  expect(topics.getAllByRole('button', { name: 'field' })).toHaveLength(1);
  fireEvent.click(topics.getByRole('button', { name: 'field' }));
  expect(mocks.push).toHaveBeenLastCalledWith('/explore/browse?type=content&contentTag=field', {
    scroll: false,
  });
  fireEvent.click(topics.getByRole('button', { name: 'plants' }));
  expect(mocks.push).toHaveBeenLastCalledWith('/explore/browse?type=projects&projectTag=plants', {
    scroll: false,
  });
});

it('keeps the source project and exact hash when changing a restricted release version', async () => {
  mocks.query =
    'type=schemas&studioTarget=destination&branch=main&scope=mine&catalogName=t3x%2Fcare-checklist&catalogVersion=1.0.0&catalogHash=sha256%3Aexact&sourceProjectId=owner';
  const owned = {
    ...item,
    identity: {
      ...item.identity,
      ownerProjectId: 'owner',
      artifactId: 'same',
      visibility: 'private',
    },
  };
  const older = { ...owned, release: { ...item.release, version: '0.9.0', hash: 'older' } };
  const unrelated = {
    ...older,
    identity: { ...owned.identity, ownerProjectId: 'other' },
    release: { ...older.release, version: '0.8.0' },
  };
  mocks.catalog.mockReturnValue({
    loading: false,
    data: { items: [owned, older, unrelated], has_more: false },
    retry: vi.fn(),
  });
  mocks.release.mockResolvedValue({
    item: owned,
    manifest: { schema: {} },
    artifactHash: item.release.hash,
  });
  render(<ExploreExperience viewer="member" pageView="browse" />);
  const select = await screen.findByRole('combobox', { name: 'Version' });
  expect(mocks.catalog).toHaveBeenCalledWith(
    'owner',
    'canonical_name=t3x%2Fcare-checklist&limit=100',
    true,
    'member'
  );
  expect(within(select).queryByText('0.8.0')).toBeNull();
  fireEvent.change(select, { target: { value: '0.9.0' } });
  const params = new URL(mocks.push.mock.calls[0][0], 'http://local').searchParams;
  expect(Object.fromEntries(params)).toMatchObject({
    scope: 'mine',
    catalogVersion: '0.9.0',
    catalogHash: 'older',
    sourceProjectId: 'owner',
    studioTarget: 'destination',
  });
});
it('never opens a repository library for a guest following a saved member URL', () => {
  mocks.query = 'type=schemas&studioTarget=private&scope=mine&branch=main&workspace=draft';
  render(<ExploreExperience viewer="guest" pageView="browse" />);
  expect(screen.queryByRole('heading', { name: 'Schema library' })).toBeNull();
  expect(
    mocks.catalog.mock.calls.every(
      ([project, , , viewer]) => project === null && viewer === 'guest'
    )
  ).toBe(true);
});
