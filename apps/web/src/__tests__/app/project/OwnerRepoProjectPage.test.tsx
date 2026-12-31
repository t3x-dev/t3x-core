// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { act, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import RepositoryLoading from '@/app/[owner]/[repository]/[[...repoPath]]/loading';
import RepositoryPage from '@/app/[owner]/[repository]/[[...repoPath]]/page';
import RepositoryLayout from '@/app/[owner]/[repository]/RepositoryLayoutClient';
import OwnerPage from '@/app/[owner]/page';
import { ProjectShell } from '@/components/project/ProjectShell';
import { type ProjectSummary, useProjectStore } from '@/store/projectStore';

const mocks = vi.hoisted(() => ({
  resolve: vi.fn(),
  resolveObject: vi.fn(),
  replace: vi.fn(),
  listBranches: vi.fn(),
  fetchProject: vi.fn(),
  fetchProjectWorkspaces: vi.fn(),
  previewStudioSelection: vi.fn(),
  params: { owner: 'alice', repoPath: ['Repo'] } as { owner: string; repoPath: string[] },
  pathname: null as string | null,
  query: 'workspace=w&conversation=c&pr=9',
}));
const router = { replace: mocks.replace };
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;404');
  },
  useParams: () => ({
    owner: mocks.params.owner,
    repository: mocks.params.repoPath[0],
    repoPath: mocks.params.repoPath.slice(1),
  }),
  usePathname: () => mocks.pathname ?? `/${mocks.params.owner}/${mocks.params.repoPath.join('/')}`,
  useSearchParams: () => new URLSearchParams(mocks.query),
  useRouter: () => router,
}));
vi.mock('@/queries/project', () => ({ fetchProject: mocks.fetchProject }));
vi.mock('@/queries/projects', () => ({
  resolveRepository: (...args: unknown[]) => mocks.resolve(...args),
}));
vi.mock('@/infrastructure/branches', () => ({
  createBranch: vi.fn(),
  listBranches: mocks.listBranches,
}));
vi.mock('@/queries/workspaces', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/queries/workspaces')>()),
  fetchProjectWorkspaces: mocks.fetchProjectWorkspaces,
}));
vi.mock('@/infrastructure/schemaStudio', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/infrastructure/schemaStudio')>()),
  previewStudioSelection: mocks.previewStudioSelection,
}));
vi.mock('@/queries/repositoryObjectAddresses', () => ({
  getRepositoryObjectAddress: mocks.resolveObject,
}));
vi.mock('@/app/project/[projectId]/page', async () => {
  const { useRepositoryProjectDetail } = await import('@/components/project/ProjectDetailContext');
  const { useRepositoryViewData } = await import('@/components/project/RepositoryRouteContext');

  function ViewData({ projectId }: { projectId: string }) {
    const { project } = useRepositoryProjectDetail(projectId);
    const { branches, workspaces } = useRepositoryViewData(projectId);
    return (
      <output data-testid="view-data" data-project={project?.name}>
        {branches.branches.join(',')}{' '}
        {workspaces.workspaces.map((workspace) => workspace.id).join(',')}
      </output>
    );
  }

  return {
    ProjectDetailPageContent: ({
      projectIdOverride,
      ownerSlugOverride,
      initialTabOverride,
      commitAddress,
      fixedReview,
      workspaceBranch,
    }: {
      projectIdOverride: string;
      ownerSlugOverride: string;
      initialTabOverride: string;
      commitAddress?: { id: string; number: string };
      fixedReview?: { workspaceId: string; snapshotId: string; number: string };
      workspaceBranch?: string;
    }) => (
      <div data-testid="detail">
        {projectIdOverride} {ownerSlugOverride} {initialTabOverride}
        {workspaceBranch && ` branch=${workspaceBranch}`}
        {commitAddress && ` commit=${commitAddress.id}`}
        {fixedReview && ` review=${fixedReview.snapshotId} workspace=${fixedReview.workspaceId}`}
        {(initialTabOverride === 'state' ||
          initialTabOverride === 'schemas' ||
          initialTabOverride === 'workspace-shell' ||
          (initialTabOverride === 'workspaces' && !fixedReview)) && (
          <ViewData projectId={projectIdOverride} />
        )}
      </div>
    ),
  };
});
// What everyone may read has its own test. Here the project is not public.
vi.mock('@/components/project/PublicRepositoryPage', () => ({
  PublicRepositoryPage: ({ unavailable }: { unavailable: React.ReactNode }) => unavailable,
}));
vi.mock('@/components/project/RepositoryNestedPage', () => ({
  RepositoryNestedPage: ({ projectId, segments }: { projectId: string; segments: string[] }) => (
    <div data-testid="nested">
      {projectId} {segments.join('/')}
    </div>
  ),
}));
vi.mock('@/components/project/ProjectDirectoryPage', () => ({
  ProjectDirectoryPage: () => <div>Directory</div>,
}));
vi.mock('@/components/project/NewRepositoryPage', () => ({
  NewRepositoryPage: () => <div>New repository</div>,
}));
vi.mock('@/components/project/OrganizationSettingsPage', () => ({
  OrganizationSettingsPage: () => <div>Organization settings</div>,
}));
function OwnerRepoProjectPage({ children }: { children?: ReactNode }) {
  return (
    <RepositoryLayout>
      {children ?? <RepositoryPage key={mocks.params.repoPath.join('/')} />}
    </RepositoryLayout>
  );
}

beforeAll(() => {
  // Keep the real transport disabled until every route has been unmounted.
  vi.stubGlobal('WebSocket', undefined);
});
afterAll(() => vi.unstubAllGlobals());

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listBranches.mockResolvedValue({
    branches: ['main', 'feature/release', 'feature/100%'].map((name) => ({ name })),
  });
  mocks.fetchProjectWorkspaces.mockResolvedValue([]);
  mocks.fetchProject.mockResolvedValue({
    project_id: 'proj_outside_list',
    name: 'Repository details',
    created_at: '2026-01-01T00:00:00Z',
    visibility: 'private',
  });
  useProjectStore.setState({ projects: [], details: {}, directoryStateEntry: null });
  mocks.params = { owner: 'alice', repoPath: ['Repo'] };
  mocks.pathname = null;
  mocks.query = 'workspace=w&conversation=c&pr=9';
  window.location.hash = '';
  mocks.resolve.mockResolvedValue({
    project_id: 'proj_outside_list',
    namespace: 'alice',
    name: 'Repo',
    canonical_path: '/alice/Repo',
    path_status: 'ready',
    redirect: false,
  });
});

it('uses authorized document data without starting the repository or inventory requests', async () => {
  mocks.params.repoPath = ['Repo', 'branches', 'main', 'schemas'];
  mocks.query = '';
  const address = {
    project_id: 'proj_outside_list',
    namespace: 'alice',
    name: 'Repo',
    canonical_path: '/alice/Repo',
    path_status: 'ready' as const,
    redirect: false,
  };
  const startup = {
    location: '/alice/Repo/branches/main/schemas',
    userId: null,
    address,
    project: {
      ...address,
      created_at: '2026-01-01',
      visibility: 'private' as const,
      can_edit: true,
    },
    branch: { name: 'main', headCommitHash: null },
    workspace: {
      id: 'owned-main',
      projectId: address.project_id,
      targetBranch: 'main',
      revision: 3,
      schemaBindings: [],
      schemaActivity: { hasEditCandidate: false, hasPendingTask: false },
    },
  };
  const initialDocument = Promise.resolve(startup);
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(
      <RepositoryLayout startup={initialDocument}>
        <RepositoryPage />
      </RepositoryLayout>
    );
    await initialDocument;
  });
  expect(screen.getByTestId('view-data')).toHaveTextContent('owned-main');
  expect(screen.getByTestId('view-data')).toHaveAttribute('data-project', 'Repo');
  expect(mocks.resolve).not.toHaveBeenCalled();
  expect(mocks.fetchProject).not.toHaveBeenCalled();
  expect(mocks.listBranches).not.toHaveBeenCalled();
  expect(mocks.fetchProjectWorkspaces).not.toHaveBeenCalled();

  mocks.params.repoPath = ['Repo', 'branches', 'feature', 'schemas'];
  view.rerender(
    <RepositoryLayout startup={initialDocument}>
      <RepositoryPage />
    </RepositoryLayout>
  );
  expect(screen.getByTestId('view-data')).not.toHaveTextContent('owned-main');
  expect(mocks.fetchProjectWorkspaces).toHaveBeenCalledOnce();
  mocks.params.repoPath = ['Repo', 'branches', 'main', 'schemas'];
  view.rerender(
    <RepositoryLayout startup={initialDocument}>
      <RepositoryPage />
    </RepositoryLayout>
  );
  expect(screen.getByTestId('view-data')).not.toHaveTextContent('owned-main');
});

it('shows the name and tabs from the address before anything about the repository is known', () => {
  mocks.params.repoPath = ['Repo', 'reviews'];
  mocks.query = '';
  render(<RepositoryLoading />);
  expect(screen.getByRole('link', { name: 'Repo', exact: true })).toBeVisible();
  expect(screen.getByRole('link', { name: 'Reviews' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('heading', { name: 'Reviews' })).toBeVisible();
  expect(screen.getByText('Loading view…')).toBeInTheDocument();
  expect(screen.queryByText('Private')).not.toBeInTheDocument();
});

it.each([
  [[], 'State'],
  [['reviews'], 'Reviews'],
  [['history', '1'], 'State'],
])('keeps the tabs of %j when the repository cannot be read', async (segments, tab) => {
  mocks.params.repoPath = ['Repo', ...segments];
  mocks.query = '';
  mocks.resolve.mockRejectedValue(new Error('Internal server error'));
  render(<OwnerRepoProjectPage />);
  expect(await screen.findByRole('button', { name: 'Try again' })).toBeVisible();
  expect(screen.getByRole('link', { name: tab })).toHaveAttribute('aria-current', 'page');
  expect(screen.queryByText('Private')).not.toBeInTheDocument();
});

it('keeps the repository navigation and content frame mounted during loading across all seven tabs', async () => {
  mocks.query = '';
  const view = render(<OwnerRepoProjectPage />);
  const navigation = await screen.findByRole('navigation', { name: 'Project views' });
  const content = screen.getByRole('main');

  for (const [name, segments] of [
    ['Schema', ['branches', 'main', 'schemas']],
    ['Workspace', ['workspace-shell']],
    ['Workspace', ['branches', 'main', 'workspaces']],
    ['Run', ['checks']],
    ['Reviews', ['reviews']],
    ['Reviews', ['pull-requests']],
    ['Community', ['community']],
    ['Settings', ['settings']],
    ['State', []],
  ] as const) {
    mocks.params.repoPath = ['Repo', ...segments];
    view.rerender(
      <OwnerRepoProjectPage>
        <RepositoryLoading />
      </OwnerRepoProjectPage>
    );
    expect(screen.getByRole('navigation', { name: 'Project views' })).toBe(navigation);
    expect(screen.getByRole('main')).toBe(content);
    expect(content).toContainElement(screen.getByText('Loading view…'));
    expect(screen.queryByText('Loading repository view...')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name })).toHaveAttribute('aria-current', 'page');
  }

  view.rerender(
    <OwnerRepoProjectPage>
      <ProjectShell
        activeTab="state"
        project={{ id: 'proj_outside_list', name: 'Repo', namespace: 'alice' }}
        pageTitle="Commit #1"
      >
        <div>Repository content</div>
      </ProjectShell>
    </OwnerRepoProjectPage>
  );
  expect(screen.getByRole('navigation', { name: 'Project views' })).toBe(navigation);
  expect(screen.getByRole('main')).toBe(content);
  expect(screen.queryByText('Loading view…')).not.toBeInTheDocument();
  expect(screen.getByText('Repository content')).toBeInTheDocument();
  expect(document.title).toBe('Commit #1 · alice/Repo · T3X');
  expect(mocks.resolve).toHaveBeenCalledOnce();
});

it('shows the repository visibility in shared navigation once project details arrive', async () => {
  let completeDetail!: (value: unknown) => void;
  mocks.fetchProject.mockReturnValueOnce(
    new Promise((resolve) => {
      completeDetail = resolve;
    })
  );

  render(<OwnerRepoProjectPage />);
  await screen.findByRole('navigation', { name: 'Project views' });
  expect(screen.queryByText('Private')).not.toBeInTheDocument();

  completeDetail({
    project_id: 'proj_outside_list',
    name: 'Repo',
    namespace: 'alice',
    canonical_path: '/alice/Repo',
    visibility: 'public',
    created_at: '2026-01-01T00:00:00Z',
  });

  expect(await screen.findByText('Public')).toBeInTheDocument();
});

it('reuses the verified address, project details and in-flight view reads across State, Workspace, Schema and Settings', async () => {
  mocks.query = '';
  let completeBranches!: (value: { branches: { name: string }[] }) => void;
  let completeWorkspaces!: (value: { id: string }[]) => void;
  mocks.listBranches.mockReturnValue(
    new Promise((resolve) => {
      completeBranches = resolve;
    })
  );
  mocks.fetchProjectWorkspaces.mockReturnValue(
    new Promise((resolve) => {
      completeWorkspaces = resolve;
    })
  );
  const view = render(<OwnerRepoProjectPage />);
  expect(await screen.findByTestId('detail')).toHaveTextContent('proj_outside_list alice state');
  await waitFor(() => {
    expect(mocks.listBranches).toHaveBeenCalledOnce();
    expect(mocks.fetchProjectWorkspaces).toHaveBeenCalledOnce();
  });
  mocks.params.repoPath = ['Repo', 'branches', 'main', 'workspaces'];
  view.rerender(<OwnerRepoProjectPage />);
  expect(screen.getByTestId('detail')).toHaveTextContent('proj_outside_list alice workspaces');
  expect(mocks.listBranches).toHaveBeenCalledOnce();
  expect(mocks.fetchProjectWorkspaces).toHaveBeenCalledOnce();
  await act(async () => completeBranches({ branches: [{ name: 'main' }] }));

  mocks.params.repoPath = ['Repo', 'branches', 'main', 'schemas'];
  view.rerender(<OwnerRepoProjectPage />);

  expect(screen.getByTestId('detail')).toHaveTextContent('proj_outside_list alice schemas');
  expect(mocks.resolve).toHaveBeenCalledOnce();
  expect(mocks.fetchProject).toHaveBeenCalledExactlyOnceWith('proj_outside_list');
  expect(screen.getByTestId('view-data')).toHaveAttribute('data-project', 'Repository details');
  expect(mocks.listBranches).toHaveBeenCalledOnce();
  expect(mocks.fetchProjectWorkspaces).toHaveBeenCalledOnce();
  await act(async () => {
    completeWorkspaces([{ id: 'main-draft' }]);
  });
  expect(screen.getByTestId('view-data')).toHaveTextContent('main main-draft');

  mocks.params.repoPath = ['Repo', 'settings'];
  view.rerender(<OwnerRepoProjectPage />);
  await screen.findByTestId('nested');
  mocks.params.repoPath = ['Repo', 'branches', 'main', 'workspaces'];
  view.rerender(<OwnerRepoProjectPage />);
  expect(screen.getByTestId('view-data')).toHaveTextContent('main main-draft');
  expect(mocks.listBranches).toHaveBeenCalledOnce();
  expect(mocks.fetchProjectWorkspaces).toHaveBeenCalledOnce();
});

it('loads the selected Shell branch even after a project-wide read and discards a late main response', async () => {
  mocks.query = '';
  mocks.fetchProjectWorkspaces.mockResolvedValueOnce([{ id: 'older-workspace' }]);
  const view = render(<OwnerRepoProjectPage />);
  await screen.findByText(/older-workspace/);
  let finish!: (rows: { id: string }[]) => void;
  mocks.fetchProjectWorkspaces.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  mocks.params.repoPath = ['Repo', 'workspace-shell'];
  view.rerender(<OwnerRepoProjectPage />);
  await waitFor(() =>
    expect(mocks.fetchProjectWorkspaces).toHaveBeenLastCalledWith(
      'proj_outside_list',
      'main',
      expect.any(AbortSignal)
    )
  );
  expect(screen.queryByText(/older-workspace/)).toBeNull();
  mocks.fetchProjectWorkspaces.mockResolvedValueOnce([{ id: 'new-workspace' }]);
  mocks.params.repoPath = ['Repo', 'branches', 'feature/release', 'workspace-shell'];
  mocks.pathname = '/alice/Repo/branches/feature%2Frelease/workspace-shell';
  view.rerender(<OwnerRepoProjectPage />);
  await screen.findByText(/new-workspace/);
  expect(mocks.fetchProjectWorkspaces).toHaveBeenLastCalledWith(
    'proj_outside_list',
    'feature/release',
    expect.any(AbortSignal)
  );
  await act(async () => finish([{ id: 'late-main' }]));
  expect(screen.getByTestId('view-data')).toHaveTextContent('new-workspace');
  expect(screen.queryByText(/late-main/)).toBeNull();
  expect(mocks.replace).not.toHaveBeenCalled();
});

it('starts the exact bound Schema while the repository page and branch list are still loading', async () => {
  mocks.query = '';
  mocks.listBranches.mockReturnValue(new Promise(() => {}));
  mocks.fetchProjectWorkspaces.mockResolvedValue([
    {
      id: 'main-workspace',
      targetBranch: 'main',
      revision: 8,
      status: 'draft',
      schemaBindings: [{ schemaHash: 'main-schema' }],
      schemaActivity: { hasEditCandidate: false, hasPendingTask: false },
    },
  ]);
  mocks.previewStudioSelection.mockImplementation(() => new Promise(() => {}));
  const view = render(<OwnerRepoProjectPage />);
  await waitFor(() => expect(screen.getByTestId('view-data')).toHaveTextContent('main-workspace'));
  expect(mocks.previewStudioSelection).not.toHaveBeenCalled();

  mocks.params.repoPath = ['Repo', 'branches', 'feature', 'schemas'];
  mocks.query = 'workspace=main-workspace';
  view.rerender(
    <OwnerRepoProjectPage>
      <RepositoryLoading />
    </OwnerRepoProjectPage>
  );
  expect(mocks.previewStudioSelection).not.toHaveBeenCalled();

  mocks.params.repoPath = ['Repo', 'branches', 'main', 'schemas'];
  mocks.query = '';
  view.rerender(
    <OwnerRepoProjectPage>
      <RepositoryLoading />
    </OwnerRepoProjectPage>
  );
  expect(screen.getByText('Loading view…')).toBeInTheDocument();
  await waitFor(() =>
    expect(mocks.previewStudioSelection).toHaveBeenCalledExactlyOnceWith('proj_outside_list', {
      candidateIds: [],
      workspaceId: 'main-workspace',
    })
  );
});

it('starts project details from the directory selection and waits for matching address access', async () => {
  mocks.query = '';
  let resolveAddress!: (value: unknown) => void;
  const address = new Promise((resolve) => {
    resolveAddress = resolve;
  }) as NonNullable<ReturnType<typeof useProjectStore.getState>['directoryStateEntry']>['address'];
  useProjectStore.setState({
    directoryStateEntry: {
      project: {
        id: 'proj_outside_list',
        name: 'Directory summary',
        canonical_path: '/alice/Repo',
      } as ProjectSummary,
      userId: null,
      readEpoch: 0,
      expiresAt: Date.now() + 15_000,
      head: Promise.resolve([]),
      address,
    },
  });
  render(<OwnerRepoProjectPage />);
  expect(mocks.resolve).not.toHaveBeenCalled();
  expect(screen.getByRole('link', { name: 'Directory summary' })).toBeInTheDocument();
  expect(screen.queryByTestId('detail')).not.toBeInTheDocument();
  expect(mocks.fetchProject).toHaveBeenCalledExactlyOnceWith('proj_outside_list');
  await act(async () =>
    resolveAddress({
      project_id: 'proj_outside_list',
      namespace: 'alice',
      canonical_path: '/alice/Repo',
      path_status: 'ready',
      redirect: false,
    })
  );
  expect(screen.getByTestId('detail')).toBeInTheDocument();
  expect(mocks.fetchProject).toHaveBeenCalledOnce();
});

it('checks the new repository before rendering its content', async () => {
  const view = render(<OwnerRepoProjectPage />);
  expect(await screen.findByTestId('detail')).toHaveTextContent('proj_outside_list');
  expect(screen.getByRole('navigation', { name: 'Project views' })).toBeInTheDocument();
  mocks.resolve.mockRejectedValueOnce(Object.assign(new Error('No access'), { code: 'FORBIDDEN' }));
  mocks.params.repoPath = ['Other', 'schemas'];
  view.rerender(<OwnerRepoProjectPage />);
  expect(screen.queryByTestId('detail')).not.toBeInTheDocument();
  expect(await screen.findByText('Repository unavailable')).toBeInTheDocument();
  expect(screen.queryByRole('navigation', { name: 'Project views' })).not.toBeInTheDocument();
  expect(mocks.resolve).toHaveBeenLastCalledWith('alice', 'Other');
});
it('resolves directly, without any list cache or pagination', async () => {
  mocks.params.repoPath = ['Repo'];
  render(<OwnerRepoProjectPage />);
  expect(await screen.findByTestId('detail')).toHaveTextContent('proj_outside_list alice state');
  expect(mocks.resolve).toHaveBeenCalledWith('alice', 'Repo');
  expect(mocks.replace).not.toHaveBeenCalled();
});
it('opens a branch Workspace from a single encoded path segment', async () => {
  mocks.params.repoPath = ['Repo', 'branches', 'feature/release', 'workspaces'];
  mocks.pathname = '/alice/Repo/branches/feature%2Frelease/workspaces';
  mocks.query = 'workspaceMode=review&reviewPane=yaml';
  render(<OwnerRepoProjectPage />);
  expect(await screen.findByTestId('detail')).toHaveTextContent(
    'workspaces branch=feature/release'
  );
  expect(mocks.replace).not.toHaveBeenCalled();
});

it('passes the exact stored object behind a numbered Review address to the review page', async () => {
  const id = `rvs_${'2'.repeat(32)}`;
  mocks.params.repoPath = ['Repo', 'reviews', '17'];
  mocks.query = 'reviewPane=yaml';
  mocks.resolveObject.mockResolvedValueOnce({
    id,
    number: '17',
    workspaceId: 'workspace_branch:feature%2Frelease',
    branch: 'feature/release',
  });
  render(<OwnerRepoProjectPage />);
  expect(await screen.findByTestId('detail')).toHaveTextContent(
    `workspaces branch=feature/release review=${id} workspace=workspace_branch:feature%2Frelease`
  );
  expect(mocks.resolveObject).toHaveBeenCalledWith('proj_outside_list', 'review', '17');
});

it('releases a live inventory when navigating to an external fixed Review in the same tab', async () => {
  mocks.params.repoPath = ['Repo', 'branches', 'main', 'workspaces'];
  mocks.query = '';
  const view = render(<OwnerRepoProjectPage />);
  await waitFor(() => expect(mocks.fetchProjectWorkspaces).toHaveBeenCalledOnce());
  const id = 'rvs_' + 'a'.repeat(32);
  mocks.resolveObject.mockResolvedValueOnce({ id, number: '18', workspaceId: 'ws:main' });
  mocks.params.repoPath = ['Repo', 'reviews', '18'];
  view.rerender(<OwnerRepoProjectPage />);
  await waitFor(() => expect(screen.getByTestId('detail')).toHaveTextContent('review=' + id));
  mocks.fetchProjectWorkspaces.mockClear();
  await act(async () => {
    window.dispatchEvent(new Event('focus'));
  });
  expect(mocks.fetchProjectWorkspaces).not.toHaveBeenCalled();
});

it('does not convert a legacy fixed Review to another Workspace', async () => {
  const id = `rvs_${'3'.repeat(32)}`;
  mocks.params.repoPath = ['Repo', 'workspaces'];
  mocks.query = new URLSearchParams({ workspace: 'wrong', reviewSnapshot: id }).toString();
  mocks.resolveObject.mockResolvedValueOnce({ id, number: '17', workspaceId: 'expected' });
  render(<OwnerRepoProjectPage />);
  await waitFor(() =>
    expect(mocks.resolveObject).toHaveBeenCalledWith('proj_outside_list', 'review', id)
  );
  expect(mocks.replace).not.toHaveBeenCalled();
});
it('canonicalizes historical/case addresses preserving child and query context', async () => {
  mocks.params = { owner: 'ALICE', repoPath: ['Old', 'pull-requests'] };
  window.location.hash = '#discussion';
  render(<OwnerRepoProjectPage />);
  await waitFor(() =>
    expect(mocks.replace).toHaveBeenCalledWith(
      '/alice/Repo/pull-requests?workspace=w&conversation=c&pr=9#discussion',
      { scroll: false }
    )
  );
});
it('keeps an explicit section when a legacy tab parameter disagrees', async () => {
  mocks.params.repoPath = ['Repo', 'schemas'];
  mocks.query = 'tab=workspaces&branch=feature%2Frelease&workspace=ws%3Amain';
  window.location.hash = '#fields';
  const { rerender } = render(<OwnerRepoProjectPage />);
  await waitFor(() =>
    expect(mocks.replace).toHaveBeenCalledExactlyOnceWith(
      '/alice/Repo/branches/feature%2Frelease/schemas?workspace=ws%3Amain#fields',
      { scroll: false }
    )
  );
  expect(screen.queryByTestId('detail')).not.toBeInTheDocument();
  mocks.params.repoPath = ['Repo', 'branches', 'feature/release', 'schemas'];
  mocks.pathname = '/alice/Repo/branches/feature%2Frelease/schemas';
  mocks.query = 'workspace=ws%3Amain';
  rerender(<OwnerRepoProjectPage />);
  expect(await screen.findByTestId('detail')).toHaveTextContent('schemas');
  expect(mocks.replace).toHaveBeenCalledTimes(1);
});

it('opens the pull requests route generated by repository navigation', async () => {
  mocks.params.repoPath = ['Repo', 'pull-requests'];
  render(<OwnerRepoProjectPage />);
  expect(await screen.findByTestId('detail')).toHaveTextContent('proj_outside_list alice reviews');
  expect(screen.queryByText('This page does not exist')).not.toBeInTheDocument();
  expect(mocks.replace).not.toHaveBeenCalled();
});
it.each([
  'schemas',
  'discover',
  'browse',
])('opens the canonical %s route without a redirect', async (view) => {
  mocks.params.repoPath = ['Repo', 'branches', 'feature/release', view];
  mocks.pathname = `/alice/Repo/branches/feature%2Frelease/${view}`;
  mocks.query = 'workspace=workspace_branch%3Afeature%2Frelease';
  render(<OwnerRepoProjectPage />);
  expect(await screen.findByTestId('detail')).toHaveTextContent(`proj_outside_list alice ${view}`);
  expect(screen.queryByText('This page does not exist')).not.toBeInTheDocument();
  expect(mocks.replace).not.toHaveBeenCalled();
});
it.each([
  { schemaView: 'discover', view: 'discover', retainedView: null },
  { schemaView: 'browse', view: 'browse', retainedView: null },
  { schemaView: 'active', view: 'schemas', retainedView: 'active' },
  { schemaView: 'release', view: 'browse', retainedView: 'release' },
])('migrates a historical Schemas $schemaView address and then settles', async ({
  schemaView,
  view,
  retainedView,
}) => {
  mocks.params = { owner: 'ALICE', repoPath: ['Old', 'schemas'] };
  const context =
    'branch=feature%2Frelease&workspace=workspace_branch%3Afeature%2Frelease&q=dog+care&catalogName=team%2Fschema&catalogVersion=1.2.3&catalogHash=sha256%3Aabc';
  mocks.query = `schemaView=${schemaView}&${context}`;
  window.location.hash = '#definition';
  const expectedQuery = `${retainedView ? `schemaView=${retainedView}&` : ''}${context.replace('branch=feature%2Frelease&', '')}`;
  const { rerender } = render(<OwnerRepoProjectPage />);
  await waitFor(() =>
    expect(mocks.replace).toHaveBeenCalledWith(
      `/alice/Repo/branches/feature%2Frelease/${view}?${expectedQuery}#definition`,
      {
        scroll: false,
      }
    )
  );

  mocks.replace.mockClear();
  mocks.params = { owner: 'alice', repoPath: ['Repo', 'branches', 'feature/release', view] };
  mocks.pathname = `/alice/Repo/branches/feature%2Frelease/${view}`;
  mocks.query = expectedQuery;
  rerender(<OwnerRepoProjectPage />);
  expect(await screen.findByTestId('detail')).toHaveTextContent(`proj_outside_list alice ${view}`);
  expect(mocks.replace).not.toHaveBeenCalled();
});
it('canonicalizes pull request query links while preserving the selected PR and branch', async () => {
  mocks.query = 'tab=pull-requests&branch=feature%2Frelease&pr=9';
  render(<OwnerRepoProjectPage />);
  await waitFor(() =>
    expect(mocks.replace).toHaveBeenCalledWith('/alice/Repo/pull-requests?pr=9', { scroll: false })
  );
});
it('uses the namespace returned by the backend after a transfer', async () => {
  mocks.resolve.mockResolvedValue({
    project_id: 'moved',
    namespace: 'bob',
    name: 'Repo',
    canonical_path: '/bob/Repo',
    path_status: 'ready',
    redirect: true,
  });
  render(<OwnerRepoProjectPage />);
  await waitFor(() =>
    expect(mocks.replace).toHaveBeenCalledWith('/bob/Repo?workspace=w&conversation=c&pr=9', {
      scroll: false,
    })
  );
});
it('forwards a legacy Settings return source and fragment to the resolved Settings page', async () => {
  mocks.params.repoPath = ['Old', 'settings'];
  mocks.query = 'returnTo=%2Falice%2FRepo%2Fcommunity';
  window.location.hash = '#integrity';
  render(<OwnerRepoProjectPage />);
  await waitFor(() =>
    expect(mocks.replace).toHaveBeenCalledExactlyOnceWith(
      '/alice/Repo/settings?returnTo=%2Falice%2FRepo%2Fcommunity#integrity',
      { scroll: false }
    )
  );
});

it('opens canonical settings and nested changes without bouncing to an ID URL', async () => {
  mocks.params.repoPath = ['Repo', 'settings'];
  render(<OwnerRepoProjectPage />);
  expect(await screen.findByTestId('nested')).toHaveTextContent('proj_outside_list settings');
  expect(mocks.replace).not.toHaveBeenCalled();
});
it.each([
  'history',
  'diff',
])('keeps %s under State while loading and opens its nested route', async (view) => {
  mocks.params.repoPath = ['Repo', 'branches', 'feature/release', view];
  mocks.pathname = `/alice/Repo/branches/feature%2Frelease/${view}`;
  mocks.query = 'commit=sha256%3Aabc&view=list';
  useProjectStore.setState({
    projects: [
      {
        id: 'proj_outside_list',
        name: 'Repo',
        canonical_path: '/alice/Repo',
        namespace: 'alice',
        status: 'active',
      } as ProjectSummary,
    ],
  });
  let resolveAddress!: (value: unknown) => void;
  mocks.resolve.mockReturnValue(
    new Promise((resolve) => {
      resolveAddress = resolve;
    })
  );
  render(<OwnerRepoProjectPage />);
  expect(screen.getByRole('link', { name: 'State' })).toHaveAttribute('aria-current', 'page');
  await act(async () =>
    resolveAddress({
      project_id: 'proj_outside_list',
      namespace: 'alice',
      name: 'Repo',
      canonical_path: '/alice/Repo',
      path_status: 'ready',
      redirect: false,
    })
  );
  expect(await screen.findByTestId('nested')).toHaveTextContent(`proj_outside_list ${view}`);
  expect(mocks.replace).not.toHaveBeenCalled();
});
it('canonicalizes History bookmarks without losing filters or nested return context', async () => {
  const context = new URLSearchParams({
    branch: 'feature/100%',
    commit: 'sha256:abc',
    view: 'list',
    q: 'retry payment',
    author: 'Maya Chen',
    returnTo: '/alice/Repo/community?branch=feature%2F100%25',
  }).toString();
  mocks.query = `tab=history&${context}`;
  window.location.hash = '#changes';
  render(<OwnerRepoProjectPage />);
  await waitFor(() =>
    expect(mocks.replace).toHaveBeenCalledWith(
      `/alice/Repo/branches/feature%2F100%25/history?${context.replace('branch=feature%2F100%25&', '')}#changes`,
      {
        scroll: false,
      }
    )
  );
});
it.each([
  'workspace_branch:main',
  'workspace_branch%3Amain',
])('keeps the canonical review URL stable when route params contain %s', async (workspaceId) => {
  mocks.params.repoPath = ['Repo', 'changes', workspaceId, 'rvs_review'];
  mocks.pathname = '/alice/Repo/changes/workspace_branch%3Amain/rvs_review';
  const { rerender } = render(<OwnerRepoProjectPage />);
  expect(await screen.findByTestId('nested')).toHaveTextContent(
    `changes/${workspaceId}/rvs_review`
  );
  expect(mocks.replace).not.toHaveBeenCalled();
  rerender(<OwnerRepoProjectPage />);
  expect(mocks.replace).not.toHaveBeenCalled();
});
it('preserves encoded review identifiers across a repository rename and then stops redirecting', async () => {
  const workspaceId = 'workspace_branch%3Afeature%2F100%25';
  mocks.params = { owner: 'ALICE', repoPath: ['Old', 'changes', workspaceId, 'rvs_review'] };
  mocks.pathname = `/ALICE/Old/changes/${workspaceId}/rvs_review`;
  mocks.query = 'branch=feature%2F100%25&returnTo=%2Falice%2FOld';
  window.location.hash = '#checks';
  const { rerender } = render(<OwnerRepoProjectPage />);
  await waitFor(() =>
    expect(mocks.replace).toHaveBeenCalledWith(
      `/alice/Repo/changes/${workspaceId}/rvs_review?returnTo=%2Falice%2FOld#checks`,
      { scroll: false }
    )
  );
  mocks.replace.mockClear();
  mocks.params = { owner: 'alice', repoPath: ['Repo', 'changes', workspaceId, 'rvs_review'] };
  mocks.pathname = `/alice/Repo/changes/${workspaceId}/rvs_review`;
  mocks.query = 'returnTo=%2Falice%2FOld';
  rerender(<OwnerRepoProjectPage />);
  expect(await screen.findByTestId('nested')).toHaveTextContent(
    `changes/${workspaceId}/rvs_review`
  );
  expect(mocks.replace).not.toHaveBeenCalled();
});
it.each([
  ['workspace_branch%3Amain', 'workspace_branch%3Amain'],
  ['workspace_branch:main', 'workspace_branch%3Amain'],
  ['workspace_branch:feature/owner', 'workspace_branch%3Afeature%2Fowner'],
  ['workspace_branch:feature%2Fowner', 'workspace_branch%3Afeature%252Fowner'],
  ['workspace_branch%3A100%25', 'workspace_branch%3A100%25'],
  ['workspace_branch:计划', 'workspace_branch%3A%E8%AE%A1%E5%88%92'],
  ['workspace_branch%2525253Amain', 'workspace_branch%2525253Amain'],
])('keeps an encoded review URL stable with route param %s', async (workspaceId, pathSegment) => {
  mocks.params.repoPath = ['Repo', 'changes', workspaceId, 'rvs_snapshot'];
  mocks.pathname = `/alice/Repo/changes/${pathSegment}/rvs_snapshot`;
  const view = render(<OwnerRepoProjectPage />);
  expect(await screen.findByTestId('nested')).toHaveTextContent(
    `proj_outside_list changes/${workspaceId}/rvs_snapshot`
  );
  view.rerender(<OwnerRepoProjectPage />);
  expect(mocks.replace).not.toHaveBeenCalled();
});
it('redirects an encoded review URL only once when its repository address changes', async () => {
  mocks.params = {
    owner: 'ALICE',
    repoPath: ['Old', 'changes', 'workspace_branch%3Afeature%252Fowner', 'rvs_snapshot'],
  };
  mocks.pathname = '/ALICE/Old/changes/workspace_branch%3Afeature%252Fowner/rvs_snapshot';
  window.location.hash = '#diff';
  const view = render(<OwnerRepoProjectPage />);
  await waitFor(() =>
    expect(mocks.replace).toHaveBeenCalledWith(
      '/alice/Repo/changes/workspace_branch%3Afeature%252Fowner/rvs_snapshot?workspace=w&conversation=c&pr=9#diff',
      { scroll: false }
    )
  );
  mocks.params = {
    ...mocks.params,
    owner: 'alice',
    repoPath: ['Repo', ...mocks.params.repoPath.slice(1)],
  };
  mocks.pathname = '/alice/Repo/changes/workspace_branch%3Afeature%252Fowner/rvs_snapshot';
  view.rerender(<OwnerRepoProjectPage />);
  await waitFor(() => expect(mocks.resolve).toHaveBeenLastCalledWith('alice', 'Repo'));
  expect(await screen.findByTestId('nested')).toBeInTheDocument();
  expect(mocks.replace).toHaveBeenCalledTimes(1);
});
it('does not guess a page for unsupported suffixes', async () => {
  mocks.params.repoPath = ['Repo', 'changes', 'missing-snapshot'];
  render(<OwnerRepoProjectPage />);
  expect(await screen.findByText('This page does not exist')).toBeInTheDocument();
  expect(mocks.replace).not.toHaveBeenCalled();
});
it('shows authorization failures without rendering cached repository content', async () => {
  mocks.resolve.mockRejectedValue(new Error('Access denied'));
  render(<OwnerRepoProjectPage />);
  expect(await screen.findByText('Access denied')).toBeInTheDocument();
  expect(screen.queryByTestId('detail')).not.toBeInTheDocument();
});
it('keeps the known header while checking access without exposing the review early', async () => {
  mocks.params.repoPath = ['Repo', 'changes', 'workspace_branch%3Amain', 'rvs_review'];
  let rejectLookup!: (error: Error) => void;
  mocks.resolve.mockReturnValue(
    new Promise((_, reject) => {
      rejectLookup = reject;
    })
  );
  useProjectStore.setState({
    details: {
      proj_outside_list: {
        id: 'proj_outside_list',
        name: 'Repo',
        namespace: 'alice',
        canonical_path: '/alice/Repo',
        visibility: 'private',
      } as ProjectSummary,
    },
  });
  render(<OwnerRepoProjectPage />);
  expect(screen.getByRole('link', { name: 'Repo', exact: true })).toBeInTheDocument();
  expect(screen.getByText('Private')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Workspace' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByText('Loading view…')).toBeInTheDocument();
  expect(screen.queryByTestId('nested')).not.toBeInTheDocument();
  await act(async () => rejectLookup(new Error('Access denied')));
  expect(await screen.findByText('Access denied')).toBeInTheDocument();
  expect(screen.queryByTestId('nested')).not.toBeInTheDocument();
  // The address still names the repository. Nothing saved about it is shown.
  expect(screen.queryByText('Private')).not.toBeInTheDocument();
});
it('leaves namespace directory and new-repository routes out of repository resolution', () => {
  const directory = render(<OwnerPage />);
  expect(screen.getByText('Directory')).toBeInTheDocument();
  directory.unmount();
  mocks.params.repoPath = ['new'];
  render(<OwnerRepoProjectPage />);
  expect(screen.getByText('New repository')).toBeInTheDocument();
  expect(mocks.resolve).not.toHaveBeenCalled();
});

it.each([
  { segments: ['outputs'], query: '' },
  { segments: ['knowledge-graph'], query: '' },
  { segments: ['leaf', 'old'], query: '' },
  { segments: [], query: 'tab=outputs&leaf=old' },
])('returns not found for retired repository view $segments $query', ({ segments, query }) => {
  mocks.params.repoPath = ['Repo', ...segments];
  mocks.query = query;
  expect(() => render(<OwnerRepoProjectPage />)).toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
  expect(mocks.replace).not.toHaveBeenCalled();
  expect(mocks.resolve).not.toHaveBeenCalled();
});

it('mounts branch Schema while the branch inventory is still pending', async () => {
  mocks.params.repoPath = ['Repo', 'branches', 'main', 'schemas'];
  mocks.query = '';
  let completeBranches!: (value: { branches: { name: string }[] }) => void;
  mocks.listBranches.mockReturnValueOnce(
    new Promise((resolve) => {
      completeBranches = resolve;
    })
  );
  render(<OwnerRepoProjectPage />);
  expect(await screen.findByTestId('detail')).toHaveTextContent('schemas');
  expect(screen.queryByText('Loading branch…')).not.toBeInTheDocument();
  await act(async () => completeBranches({ branches: [{ name: 'main' }] }));
  expect(screen.getByTestId('detail')).toHaveTextContent('schemas');
});

it('rejects an unknown branch without rendering State or falling back to main', async () => {
  mocks.params.repoPath = ['Repo', 'branches', 'missing', 'schemas'];
  mocks.query = '';
  render(<OwnerRepoProjectPage />);
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'There is no branch called missing. It may have been deleted. Go to main'
  );
  expect(screen.queryByTestId('detail')).not.toBeInTheDocument();
  expect(mocks.replace).not.toHaveBeenCalled();
});
it('resolves an old graph commit digest to numbered State without opening the branch tip', async () => {
  const id = 'sha256:' + 'a'.repeat(64);
  mocks.query = new URLSearchParams({
    view: 'canvas',
    commit: id,
    returnTo: '/alice/Repo/history',
  }).toString();
  mocks.resolveObject.mockResolvedValueOnce({ id, number: '27' });
  render(<OwnerRepoProjectPage />);
  await waitFor(() =>
    expect(mocks.replace).toHaveBeenCalledWith(
      '/alice/Repo/commits/27?view=structure&returnTo=%2Falice%2FRepo%2Fhistory',
      { scroll: false }
    )
  );
  expect(mocks.resolveObject).toHaveBeenCalledWith('proj_outside_list', 'commit', id);
  expect(screen.queryByTestId('detail')).not.toBeInTheDocument();
});

it.each([
  ['branch list', ['Repo', 'branches', 'main', 'history']],
  ['shared preview', ['Repo', 'history', '43']],
] as const)('keeps History mounted from a %s across preview selections and Back', async (_, segments) => {
  mocks.params.repoPath = [...segments];
  mocks.query = 'view=list';
  const view = render(<OwnerRepoProjectPage />);
  const list = await screen.findByTestId('nested');
  expect(mocks.listBranches).toHaveBeenCalledTimes(1);
  // The mounted catch-all params stay on the original route as the URL changes.
  for (const path of ['history/42', 'history/41', 'branches/main/history']) {
    mocks.pathname = '/alice/Repo/' + path;
    view.rerender(<OwnerRepoProjectPage />);
    expect(screen.getByTestId('nested')).toBe(list);
    expect(list).toHaveTextContent('proj_outside_list ' + path.replace('branches/main/', ''));
  }
  expect(mocks.resolveObject).not.toHaveBeenCalled();
  expect(mocks.listBranches).toHaveBeenCalledTimes(1);
  expect(mocks.replace).not.toHaveBeenCalled();
});

it('still resolves an exact History record outside the list', async () => {
  mocks.params.repoPath = ['Repo', 'history', '42'];
  mocks.query = 'view=record';
  mocks.resolveObject.mockResolvedValueOnce({ id: 'sha256:' + 'a'.repeat(64), number: '42' });
  render(<OwnerRepoProjectPage />);
  expect(await screen.findByTestId('nested')).toHaveTextContent('history/42');
  expect(mocks.resolveObject).toHaveBeenCalledWith('proj_outside_list', 'commit', '42');
  expect(mocks.listBranches).not.toHaveBeenCalled();
});

it('redirects a graph bookmark to History before rendering State', async () => {
  mocks.query = 'view=canvas&zoom=2';
  render(<OwnerRepoProjectPage />);
  await waitFor(() =>
    expect(mocks.replace).toHaveBeenCalledWith('/alice/Repo/history', { scroll: false })
  );
  expect(screen.queryByTestId('detail')).not.toBeInTheDocument();
});
it('uses the path branch and retains the view and fragment when a query disagrees', async () => {
  mocks.params.repoPath = ['Repo', 'branches', 'feature/release'];
  mocks.pathname = '/alice/Repo/branches/feature%2Frelease';
  mocks.query = 'branch=main&view=structure';
  window.location.hash = '#field';
  render(<OwnerRepoProjectPage />);
  await waitFor(() =>
    expect(mocks.replace).toHaveBeenCalledWith(
      '/alice/Repo/branches/feature%2Frelease?view=structure#field',
      { scroll: false }
    )
  );
});

it('shortens an explicit main State path while retaining view and fragment', async () => {
  mocks.params.repoPath = ['Repo', 'branches', 'main'];
  mocks.query = 'branch=feature%2Frelease&view=structure';
  window.location.hash = '#field';
  render(<OwnerRepoProjectPage />);
  await waitFor(() =>
    expect(mocks.replace).toHaveBeenCalledWith('/alice/Repo?view=structure#field', {
      scroll: false,
    })
  );
});
it('does not treat a missing main branch as empty State on the short address', async () => {
  mocks.params.repoPath = ['Repo'];
  mocks.listBranches.mockResolvedValue({ branches: [{ name: 'feature/release' }] });
  mocks.query = '';
  render(<OwnerRepoProjectPage />);
  expect(await screen.findByRole('alert')).toHaveTextContent('There is no branch called main.');
  expect(screen.queryByTestId('detail')).not.toBeInTheDocument();
  expect(mocks.replace).not.toHaveBeenCalled();
});
