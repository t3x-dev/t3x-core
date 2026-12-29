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
  fetchOwnRecentProjects: vi.fn(),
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
/** Only a version that is no longer the latest keeps a page of its own. */
function publishNewer() {
  mocks.catalog.mockReturnValue({
    loading: false,
    data: {
      items: [
        { ...item, release: { ...item.release, version: '1.1.0', hash: 'sha256:newer' } },
        item,
      ],
      has_more: false,
    },
    retry: vi.fn(),
  });
}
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
it('opens a template as the project it is, from its earlier address too', async () => {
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
  await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/t3x/care-checklist'));
  expect(screen.queryByRole('heading', { name: 'Care checklist' })).toBeNull();
});
it('opens the public project that published a Schema, and a version leads back to it', async () => {
  const published = {
    ...item,
    identity: { ...item.identity, canonicalName: 'dana/trip', visibility: 'community' },
    projectPath: '/dana/kyoto',
  };
  mocks.query = 'type=schemas';
  mocks.catalog.mockReturnValue({
    loading: false,
    data: { items: [published], has_more: false },
    retry: vi.fn(),
  });
  const { unmount } = render(<ExploreExperience viewer="guest" />);
  expect(await screen.findByRole('link', { name: /Care checklist/ })).toHaveAttribute(
    'href',
    '/dana/kyoto'
  );
  unmount();
  mocks.query = '';
  mocks.guestRelease.mockResolvedValue({
    item: published,
    artifactHash: item.release.hash,
    readme: null,
    manifest: {},
  });
  render(
    <ExploreExperience
      viewer="guest"
      releaseAddress={{
        canonicalName: 'dana/trip',
        version: '1.0.0',
        pathname: '/explore/schemas/dana/trip/1.0.0',
      }}
    />
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Back to project' }));
  expect(mocks.push).toHaveBeenCalledWith('/dana/kyoto');
  expect(mocks.replace).not.toHaveBeenCalled();
});
it('resolves a release directly even when it is not on a loaded catalog page', async () => {
  publishNewer();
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
  expect(navigation.getByRole('link', { name: 'Discover' })).toHaveAttribute('href', '/explore');
  expect(screen.getByRole('button', { name: 'Back to Discover' })).toBeInTheDocument();
});
it('uses the short path identity and retains the list on the way back', async () => {
  publishNewer();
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
  fireEvent.click(screen.getByRole('button', { name: 'Back to Discover' }));
  expect(mocks.push).toHaveBeenCalledWith('/explore?q=care', { scroll: false });
});
it('never replaces a legacy URL whose requested hash does not match', async () => {
  mocks.query = 'catalogName=t3x%2Fcare-checklist&catalogVersion=1.0.0&catalogHash=sha256%3Aother';
  mocks.release.mockRejectedValue(new Error('Release unavailable'));
  render(<ExploreExperience viewer="member" />);
  expect(await screen.findByText('Release unavailable')).toBeInTheDocument();
  expect(mocks.replace).not.toHaveBeenCalled();
});
it('asks guests to sign in for the exact published release and keeps filters', async () => {
  publishNewer();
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
  publishNewer();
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
    '/explore?project=a%2Fb'
  );
  expect(examples.getAllByRole('link', { name: /Source repository/ })).toHaveLength(1);
  expect(examples.getByRole('link', { name: 'Private source' })).toHaveAttribute(
    'href',
    '/explore/content/hidden'
  );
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
  render(<ExploreExperience viewer="member" />);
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

it.each([
  'guest',
  'member',
] as const)('takes an earlier project link to the project itself for a %s', async (viewer) => {
  mocks.query = 'type=projects&project=public';
  const load = viewer === 'guest' ? mocks.guestProject : mocks.publicProject;
  load.mockResolvedValue({ projectId: 'public', name: 'Garden', path: '/community/garden' });
  render(<ExploreExperience viewer={viewer} />);
  await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/community/garden'));
});
