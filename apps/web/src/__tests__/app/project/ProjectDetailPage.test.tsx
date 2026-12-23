// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COMMIT_CREATED_EVENT } from '@/hooks/commits/commitEvents';

const stateHookMocks = vi.hoisted(() => ({
  loadCommits: vi.fn(),
  loadCommit: vi.fn(),
  branchHeads: { main: null } as Record<string, string | null>,
  isStateHeadCurrent: () => true,
  loadOperations: vi.fn(),
  refreshBranches: vi.fn(),
  refreshWorkspaces: vi.fn(),
}));

const canvasSurfaceMocks = vi.hoisted(() => ({
  fetchPins: vi.fn(),
  loadCanvas: vi.fn(),
  wireDeletion: vi.fn(),
}));

const replaceMock = vi.fn();
const pushMock = vi.fn();
let searchParamsValue = new URLSearchParams('view=structure');
let routeParamsValue: Record<string, string> = { projectId: 'proj_test' };
let pathnameValue = '/t3x-dev/test-project';

vi.mock('next/navigation', () => ({
  useParams: () => routeParamsValue,
  usePathname: () => pathnameValue,
  useSearchParams: () => searchParamsValue,
  useRouter: () => ({ replace: replaceMock, push: pushMock }),
}));

vi.mock('@/hooks/schemas/useSchemaCatalog', () => ({
  useSchemaCatalog: () => ({ data: { items: [], has_more: false }, loading: false }),
  useSchemaCollections: () => [],
  useSchemaIntroduction: () => ({ loading: false }),
}));

vi.mock('@/hooks/schemas/useProjectYSchemaVersions', () => ({
  useProjectYSchemaVersions: () => ({
    error: undefined,
    pending: false,
    refresh: vi.fn(),
    versions: [],
  }),
}));

vi.mock('@/hooks/materials/useProjectMaterials', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/materials/useProjectMaterials')>()),
  useProjectMaterials: () => ({
    error: null,
    loading: false,
    materials: [],
    refresh: vi.fn(),
  }),
}));

vi.mock('@/components/canvas', () => ({
  CanvasWorkspace: ({
    embedded,
    focusedBranch,
    projectName,
  }: {
    embedded?: boolean;
    focusedBranch?: string;
    projectName: string;
  }) => (
    <div
      data-embedded={String(embedded)}
      data-focused-branch={focusedBranch}
      data-testid="canvas-workspace"
    >
      {projectName}
    </div>
  ),
}));

vi.mock('@/components/onboarding/ProjectDemoTourOverlay', () => ({
  ProjectDemoTourOverlay: ({ open }: { open: boolean }) => (
    <div data-open={String(open)} data-testid="project-demo-tour" />
  ),
}));

vi.mock('@/hooks/canvas/useCanvasDeletionWiring', () => ({
  useCanvasDeletionWiring: canvasSurfaceMocks.wireDeletion,
}));

vi.mock('@/hooks/canvas/useCanvasNodeActions', () => ({
  useCanvasNodeActions: () => ({ load: canvasSurfaceMocks.loadCanvas }),
}));

vi.mock('@/hooks/pins/usePinsCrud', () => ({
  usePinsCrud: () => ({ fetch: canvasSurfaceMocks.fetchPins }),
}));

vi.mock('@/hooks/shared/useBranches', () => ({
  useBranches: () => ({
    branches: ['main'],
    branchHeads: stateHookMocks.branchHeads,
    awaitingStateHead: false,
    isStateHeadCurrent: stateHookMocks.isStateHeadCurrent,
    create: vi.fn(),
    loading: false,
    refresh: stateHookMocks.refreshBranches,
  }),
}));

vi.mock('@/hooks/workspaces/useProjectWorkspaces', () => ({
  useProjectWorkspaces: () => ({
    error: null,
    loading: false,
    refresh: stateHookMocks.refreshWorkspaces,
    revalidate: vi.fn(),
    workspaces: [],
  }),
}));

vi.mock('@/hooks/commits/useCommitByHash', () => ({
  useCommitByHash: () => ({ loadCommit: stateHookMocks.loadCommit }),
}));

vi.mock('@/hooks/commits/useCommitsList', () => ({
  useCommitsList: () => ({ loadCommits: stateHookMocks.loadCommits }),
}));

vi.mock('@/hooks/commits/useCommitOperations', () => ({
  useCommitOperations: () => ({ loadOperations: stateHookMocks.loadOperations }),
}));

vi.mock('@/hooks/projects/useProjectCrud', () => ({
  useProjectCrud: () => ({ list: vi.fn() }),
}));

vi.mock('@/queries/project', () => ({
  fetchProject: vi.fn(),
}));

vi.mock('@/queries/workspaces', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/queries/workspaces')>()),
  saveWorkspaceDraft: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/queries/yschemaValidation', () => ({
  fetchLatestYSchemaValidation: vi.fn(),
  runYSchemaValidation: vi.fn(),
}));

import ProjectDetailPage, { ProjectDetailPageContent } from '@/app/project/[projectId]/page';
import { fetchProject } from '@/queries/project';
import { fetchLatestYSchemaValidation, runYSchemaValidation } from '@/queries/yschemaValidation';
import { useCanvasStore } from '@/store/canvasStore';
import { useChatStore } from '@/store/chatStore';
import { useProjectStore } from '@/store/projectStore';
import type { ApiCommit } from '@/types/api';

const TEST_PROJECT = {
  project_id: 'proj_test',
  name: 'Test Project',
  created_at: '2026-05-28T00:00:00.000Z',
  conversations_count: 0,
  commits_count: 0,
  turns_count: 0,
  branches_count: 0,
  metadata: {},
};

const STATE_COMMIT: ApiCommit = {
  author: { type: 'agent', name: 'T3X' },
  branch: 'main',
  committed_at: '2026-07-02T00:00:00.000Z',
  content: {
    trees: [
      {
        key: 'prd',
        slots: { title: 'Committed PRD state' },
        children: [
          {
            key: 'summary',
            slots: { problem: 'A problem', audience: 'A team', outcome: 'A result' },
            children: [],
          },
          { key: 'requirements', slots: {}, children: [] },
        ],
      },
    ],
    relations: [],
  },
  hash: 'sha256:abcdef1234567890',
  message: 'Committed PRD state',
  parents: [],
  project_id: 'proj_test',
  provenance: { method: 'workspace' },
  schema: 't3x/commit/v2',
  sources: [],
  yops_log_ids: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState({}, '', '/');
  canvasSurfaceMocks.fetchPins.mockResolvedValue(undefined);
  canvasSurfaceMocks.loadCanvas.mockResolvedValue(undefined);
  stateHookMocks.branchHeads = { main: null };
  stateHookMocks.loadCommit.mockReset();
  stateHookMocks.loadCommits.mockResolvedValue([]);
  stateHookMocks.loadOperations.mockResolvedValue({
    commit_hash: STATE_COMMIT.hash,
    operations: [],
  });
  stateHookMocks.refreshBranches.mockResolvedValue(undefined);
  stateHookMocks.refreshWorkspaces.mockResolvedValue(undefined);
  searchParamsValue = new URLSearchParams('view=structure');
  pathnameValue = '/t3x-dev/test-project';
  routeParamsValue = { projectId: 'proj_test' };
  useChatStore.setState({ activeProjectId: null, activeConversationId: null });
  vi.mocked(fetchProject).mockResolvedValue(TEST_PROJECT as never);
  vi.mocked(fetchLatestYSchemaValidation).mockResolvedValue(null);
  vi.mocked(runYSchemaValidation).mockReset();
  useProjectStore.setState({
    details: {},
    projects: [{ id: 'proj_test', name: 'Test Project' } as never],
    initialized: true,
    loading: false,
  });
  useCanvasStore.setState({
    nodes: [],
    edges: [],
    loading: false,
    loadError: null,
    projectId: 'proj_test',
    openNodeId: null,
    modalViewMode: null,
  });
});

afterEach(() => {
  window.history.replaceState({}, '', '/');
  useChatStore.setState({ activeProjectId: null, activeConversationId: null });
  useProjectStore.setState({ details: {}, projects: [], initialized: false, loading: false });
  useCanvasStore.setState({
    nodes: [],
    edges: [],
    loading: false,
    loadError: null,
    projectId: null,
    openNodeId: null,
    modalViewMode: null,
  });
});

describe('ProjectDetailPage — project-first shell states', () => {
  const renderProjectContent = () =>
    render(<ProjectDetailPageContent projectIdOverride="proj_test" />);

  it('uses the same Settings link on State and a specific PR', async () => {
    const base = '/t3x-dev/test-project';
    useProjectStore.setState({
      projects: [{ id: 'proj_test', name: 'Test Project', canonical_path: base } as never],
    });
    vi.mocked(fetchProject).mockResolvedValue({
      project_id: 'proj_test',
      name: 'Test Project',
      canonical_path: base,
      created_at: '2026-05-28T00:00:00.000Z',
    } as never);
    routeParamsValue = {};
    searchParamsValue = new URLSearchParams();
    const view = render(<ProjectDetailPageContent projectIdOverride="proj_test" />);
    expect(await screen.findByRole('link', { name: 'Settings' })).toHaveAttribute(
      'href',
      `${base}/settings`
    );

    pathnameValue = `${base}/pull-requests`;
    searchParamsValue = new URLSearchParams('pr=7&prTab=checks');
    view.rerender(
      <ProjectDetailPageContent initialTabOverride="reviews" projectIdOverride="proj_test" />
    );
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute(
      'href',
      `${base}/settings`
    );
  });

  it('keeps project ID routes independent of namespace directory access', async () => {
    searchParamsValue = new URLSearchParams('tab=workspaces&zoom=1.00&x=10&y=20');
    pathnameValue = '/project/proj_test';

    render(<ProjectDetailPage />);

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Test Project' })).toBeInTheDocument()
    );
    expect(replaceMock).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'Schema' })).toHaveAttribute(
      'href',
      '/project/proj_test?tab=schemas'
    );
  });

  it('redirects the legacy project settings query without rendering the old settings panel', () => {
    searchParamsValue = new URLSearchParams('tab=settings');
    pathnameValue = '/project/proj_test';

    const view = render(<ProjectDetailPage />);

    expect(replaceMock).toHaveBeenCalledWith('/project/proj_test/settings');
    expect(view.container).toBeEmptyDOMElement();
  });

  it('renders project detail from an owner/repo route override', async () => {
    routeParamsValue = { owner: 't3x-dev', repo: 'test-project' };
    useChatStore.setState({ activeProjectId: null, activeConversationId: null });

    render(<ProjectDetailPageContent projectIdOverride="proj_test" />);

    const projectNavigation = screen.getByRole('navigation', { name: 'Project views' });
    const projectHeader = within(projectNavigation.closest('header')!);
    expect(projectHeader.getByRole('heading', { name: 'Test Project' })).toBeInTheDocument();
    expect(screen.queryByText('/t3x-dev/test-project')).not.toBeInTheDocument();
    expect(projectHeader.getByRole('link', { name: 'State' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    expect(await screen.findByText('No committed structure')).toBeInTheDocument();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('follows project route changes without preserving a stale active view', async () => {
    const view = render(
      <ProjectDetailPageContent initialTabOverride="schemas" projectIdOverride="proj_test" />
    );

    expect(screen.getByRole('link', { name: 'Schema' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('region', { name: 'Schema experience' })).toBeInTheDocument();

    view.rerender(
      <ProjectDetailPageContent initialTabOverride="workspaces" projectIdOverride="proj_test" />
    );

    expect(screen.getByRole('link', { name: 'Workspace' })).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByRole('region', { name: 'Schema experience' })).not.toBeInTheDocument();
    await act(() => vi.dynamicImportSettled());
    expect(await screen.findByRole('button', { name: 'Open Draft' })).toBeVisible();
  });

  it('renders Canvas only on the independent Canvas surface', async () => {
    render(<ProjectDetailPageContent projectIdOverride="proj_test" surface="canvas" />);

    expect(screen.getByTestId('canvas-workspace')).toHaveTextContent('Test Project');
    expect(screen.getByTestId('project-demo-tour')).toHaveAttribute('data-open', 'false');
    expect(screen.queryByRole('region', { name: 'State overview' })).not.toBeInTheDocument();
    expect(canvasSurfaceMocks.wireDeletion).toHaveBeenLastCalledWith(true);
    await waitFor(() => {
      expect(canvasSurfaceMocks.loadCanvas).toHaveBeenCalledWith('proj_test');
      expect(canvasSurfaceMocks.fetchPins).toHaveBeenCalledWith('proj_test');
    });
  });

  it('refreshes Canvas when a same-window commit event targets this project', async () => {
    render(<ProjectDetailPageContent projectIdOverride="proj_test" surface="canvas" />);

    await waitFor(() => {
      expect(canvasSurfaceMocks.loadCanvas).toHaveBeenCalledWith('proj_test');
    });
    canvasSurfaceMocks.loadCanvas.mockClear();

    window.dispatchEvent(
      new CustomEvent(COMMIT_CREATED_EVENT, {
        detail: {
          type: 'commit.created',
          projectId: 'proj_test',
          branch: 'main',
          payload: { hash: 'sha256:new', branch: 'main' },
        },
      })
    );

    await waitFor(() => {
      expect(canvasSurfaceMocks.loadCanvas).toHaveBeenCalledWith('proj_test', { merge: true });
    });
  });

  it('does not start Canvas I/O on repository surfaces', async () => {
    renderProjectContent();

    expect(await screen.findByRole('tab', { name: 'Structure' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Structure' })).toHaveAttribute('aria-selected', 'true');
    expect(canvasSurfaceMocks.wireDeletion).toHaveBeenLastCalledWith(false);
    expect(canvasSurfaceMocks.loadCanvas).not.toHaveBeenCalled();
    expect(canvasSurfaceMocks.fetchPins).not.toHaveBeenCalled();
  });

  it('renders Canvas inside State and starts Canvas I/O from the canonical repository route', async () => {
    searchParamsValue = new URLSearchParams('view=canvas&branch=main');

    renderProjectContent();

    expect(screen.queryByRole('region', { name: 'State overview' })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Canvas/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('canvas-workspace')).toHaveAttribute('data-embedded', 'true');
    expect(screen.getByTestId('canvas-workspace')).toHaveAttribute('data-focused-branch', 'main');
    expect(canvasSurfaceMocks.wireDeletion).toHaveBeenLastCalledWith(true);
    await waitFor(() => {
      expect(canvasSurfaceMocks.loadCanvas).toHaveBeenCalledWith('proj_test');
      expect(canvasSurfaceMocks.fetchPins).toHaveBeenCalledWith('proj_test');
    });
  });

  it('stops automatic Canvas reloads for an unverifiable CommitV2 ref but keeps manual retry', async () => {
    searchParamsValue = new URLSearchParams('view=canvas&branch=main');
    const intervalSpy = vi.spyOn(globalThis, 'setInterval');
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });
    useCanvasStore.setState({
      nodes: [],
      edges: [],
      loading: false,
      loadError: Object.assign(new Error('Ref main points to an unverifiable commit'), {
        code: 'REF_HEAD_INTEGRITY_INVALID',
      }),
      projectId: 'proj_test',
    });

    renderProjectContent();

    expect(
      await screen.findByText(
        "This repository's branch head cannot be verified as CommitV2. For a pre-cut local database, use a fresh database or reset local development data."
      )
    ).toBeInTheDocument();
    await waitFor(() => expect(canvasSurfaceMocks.loadCanvas).toHaveBeenCalledWith('proj_test'));
    canvasSurfaceMocks.loadCanvas.mockClear();

    document.dispatchEvent(new Event('visibilitychange'));

    expect(canvasSurfaceMocks.loadCanvas).not.toHaveBeenCalled();
    expect(intervalSpy.mock.calls.some(([, delay]) => delay === 30_000)).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(canvasSurfaceMocks.loadCanvas).toHaveBeenCalledWith('proj_test');
    intervalSpy.mockRestore();
  });

  it('renders a verified YSchema badge from the latest validation run', async () => {
    stateHookMocks.branchHeads = { main: STATE_COMMIT.hash };
    stateHookMocks.loadCommit.mockResolvedValue(STATE_COMMIT);
    vi.mocked(fetchLatestYSchemaValidation).mockResolvedValueOnce({
      commit_hash: 'sha256:abcdef1234567890',
      created_at: '2026-07-02T00:00:00.000Z',
      error_count: 0,
      finished_at: '2026-07-02T00:00:01.000Z',
      fix_count: 0,
      gap_count: 0,
      id: 'ysvr_passed',
      project_id: 'proj_test',
      ready: true,
      result: { validation: { gaps: [] } },
      schema_hash: 'sha256:schema',
      schema_name: 't3x/prd',
      schema_version: 'PRD Schema v2',
      started_at: '2026-07-02T00:00:00.000Z',
      status: 'passed',
      valid: true,
      validator_version: 'yschema-p0@0.1',
    });

    render(<ProjectDetailPageContent projectIdOverride="proj_test" />);

    expect((await screen.findAllByText('Validated at HEAD')).length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: 'State' })).toHaveAttribute('aria-current', 'page');
    expect(stateHookMocks.loadCommit).toHaveBeenCalledWith(STATE_COMMIT.hash, 'proj_test');
    expect((await screen.findAllByText('Committed PRD state')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('region', { name: 'State overview' })).not.toBeInTheDocument();
    expect(screen.queryByText('output-ready')).not.toBeInTheDocument();
  });

  it('shows failed YSchema gaps and can rerun validation from State', async () => {
    vi.mocked(fetchProject).mockResolvedValue({ ...TEST_PROJECT, can_edit: true } as never);
    searchParamsValue = new URLSearchParams('tab=state&view=structure');
    stateHookMocks.branchHeads = { main: STATE_COMMIT.hash };
    stateHookMocks.loadCommit.mockResolvedValue(STATE_COMMIT);
    vi.mocked(fetchLatestYSchemaValidation).mockResolvedValueOnce({
      commit_hash: STATE_COMMIT.hash,
      created_at: '2026-07-02T00:00:00.000Z',
      error_count: 0,
      finished_at: '2026-07-02T00:00:01.000Z',
      fix_count: 2,
      gap_count: 2,
      id: 'ysvr_failed',
      project_id: 'proj_test',
      ready: false,
      result: {
        validation: {
          gaps: [
            {
              code: 'REQUIRED_NODE_MISSING',
              message: 'summary is required before commit.',
              path: 'summary',
            },
            {
              code: 'REQUIRED_NODE_MISSING',
              message: 'requirements is required before commit.',
              path: 'requirements',
            },
          ],
        },
      },
      schema_hash: 'sha256:schema',
      schema_name: 't3x/prd',
      schema_version: 'PRD Schema v2',
      started_at: '2026-07-02T00:00:00.000Z',
      status: 'failed',
      valid: true,
      validator_version: 'yschema-p0@0.1',
    });
    vi.mocked(runYSchemaValidation).mockResolvedValueOnce({
      commit_hash: 'sha256:abcdef1234567890',
      created_at: '2026-07-02T00:01:00.000Z',
      error_count: 0,
      finished_at: '2026-07-02T00:01:01.000Z',
      fix_count: 0,
      gap_count: 0,
      id: 'ysvr_passed',
      project_id: 'proj_test',
      ready: true,
      result: { validation: { gaps: [] } },
      schema_hash: 'sha256:schema',
      schema_name: 't3x/prd',
      schema_version: 'PRD Schema v2',
      started_at: '2026-07-02T00:01:00.000Z',
      status: 'passed',
      valid: true,
      validator_version: 'yschema-p0@0.1',
    });

    render(<ProjectDetailPageContent projectIdOverride="proj_test" />);

    expect(screen.getByRole('link', { name: 'State' })).toHaveAttribute('aria-current', 'page');
    expect((await screen.findAllByText('Validation pending')).length).toBeGreaterThan(0);
    expect((await screen.findAllByText(/^missing$/i)).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Run validation' })).toBeVisible();
    expect(screen.queryByRole('region', { name: 'State overview' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Run validation' }));

    await waitFor(() => {
      expect(runYSchemaValidation).toHaveBeenCalledWith('proj_test', {
        commit_hash: STATE_COMMIT.hash,
        schema_name: 't3x/prd',
      });
      expect(screen.getAllByText('Validated at HEAD').length).toBeGreaterThan(0);
    });
    expect(screen.queryByText('output-ready')).not.toBeInTheDocument();
  });

  it('shows an empty committed State with route links to other project views', async () => {
    // Reset chat store to simulate a cold direct-load: no in-memory project.
    useChatStore.setState({ activeProjectId: null, activeConversationId: null });

    renderProjectContent();

    const projectNavigation = screen.getByRole('navigation', { name: 'Project views' });
    const projectBanner = projectNavigation.closest('header')!;
    const projectHeader = within(projectBanner);
    expect(screen.getByRole('link', { name: 'T3X home' })).toHaveAttribute('href', '/');
    expect(projectHeader.getByRole('heading', { name: 'Test Project' })).toBeInTheDocument();
    expect(projectBanner).toHaveRole('banner');
    expect(screen.queryByText('/t3x-dev/test-project')).not.toBeInTheDocument();
    expect(screen.queryByText('repo')).not.toBeInTheDocument();
    expect(projectHeader.getByText('Private')).toBeInTheDocument();
    expect(screen.queryByText('Validation pending')).not.toBeInTheDocument();
    expect(within(projectNavigation).getByRole('link', { name: 'State' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    expect(await screen.findByText('No committed structure')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Structure/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByTestId('canvas-workspace')).not.toBeInTheDocument();
    expect(replaceMock).not.toHaveBeenCalled();

    expect(replaceMock).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'Workspace' })).toHaveAttribute(
      'href',
      '/project/proj_test?tab=workspace-shell'
    );
  });

  it('keeps committed State visible when the project has sources but no commit', async () => {
    useProjectStore.setState({
      details: {},
      projects: [{ id: 'proj_test', name: 'Test Project', drafts: 1 } as never],
      initialized: true,
      loading: false,
    });

    renderProjectContent();

    expect(await screen.findByText('No committed structure')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Structure' })).toBeInTheDocument();
    expect(screen.queryByTestId('canvas-workspace')).not.toBeInTheDocument();
    expect(replaceMock).not.toHaveBeenCalled();
    expect(pushMock).not.toHaveBeenCalled();
  });

  it('mounts the live Workspace on its project ID link without opening an example', async () => {
    searchParamsValue = new URLSearchParams('tab=workspace-shell');
    renderProjectContent();
    expect(screen.getByRole('link', { name: 'Workspace' })).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByRole('link', { name: 'Workspace Shell' })).toBeNull();
    await act(() => vi.dynamicImportSettled());
    const shell = await screen.findByRole('region', { name: 'Workspace' });
    expect(shell.closest('main')).toHaveClass('overflow-hidden');
    expect(shell.closest('[lang]')).toHaveAttribute('lang', 'en');
    expect(shell).not.toHaveTextContent('Sample data');
    expect(shell).not.toHaveTextContent('Connect workspace');
    expect(screen.getByRole('button', { name: 'Open tools' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Open Draft' })).not.toBeInTheDocument();
    expect(stateHookMocks.refreshWorkspaces).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('renders the clean main Workspaces workbench from the query string', async () => {
    searchParamsValue = new URLSearchParams('tab=workspaces');

    renderProjectContent();

    expect(screen.getByRole('link', { name: 'Workspace' })).toHaveAttribute('aria-current', 'page');
    await act(() => vi.dynamicImportSettled());
    expect(await screen.findByRole('button', { name: 'Open Draft' })).toBeVisible();
    expect(screen.getByRole('region', { name: 'Workspace detail' })).toHaveAccessibleDescription(
      'Main workspace'
    );
    expect(screen.queryByText('PRD audience handoff')).not.toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Workspace candidates' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Chat' })).toBeInTheDocument();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('opens the Schema reader with five views and explicit setup when there is no commit', async () => {
    vi.mocked(fetchProject).mockResolvedValue({ ...TEST_PROJECT, can_edit: true } as never);
    searchParamsValue = new URLSearchParams('tab=schemas');
    renderProjectContent();
    expect(screen.getByRole('link', { name: 'Schema' })).toHaveAttribute('aria-current', 'page');
    const reader = screen.getByRole('region', { name: 'Schema experience' });
    expect(reader.closest('main')).toHaveClass('overflow-hidden');
    const views = within(reader).getByRole('tablist', { name: 'Schema views' });
    expect(
      within(views)
        .getAllByRole('tab')
        .map((tab) => tab.textContent)
    ).toEqual(['Structure', 'Relations', 'Rules', 'Changes', 'Versions']);
    expect(within(views).getByRole('tab', { name: 'Structure', selected: true })).toBeVisible();
    expect(await within(reader).findByText('Blank Schema')).toBeVisible();
    expect(within(reader).getByRole('link', { name: 'Open Studio' })).toHaveAttribute(
      'href',
      expect.stringContaining('schemaMode=edit')
    );
    expect(within(reader).getByRole('link', { name: 'Browse library' })).toHaveAttribute(
      'href',
      expect.stringContaining('studioTarget=proj_test')
    );
    expect(screen.queryByRole('heading', { name: 'Curated schemas' })).not.toBeInTheDocument();
  });

  it.each([
    ['tab=discover', 'discover'],
    ['tab=schemas&schemaView=discover', 'discover'],
    ['tab=browse', 'browse'],
    ['tab=schemas&schemaView=browse', 'browse'],
  ])('redirects legacy catalog address %s to global Explore', (query, view) => {
    searchParamsValue = new URLSearchParams(query);
    renderProjectContent();
    const destination = `${view === 'browse' ? '/explore/browse' : '/explore'}?type=schemas&studioTarget=proj_test`;
    expect(replaceMock).toHaveBeenCalledWith(destination);
    expect(screen.getByRole('link', { name: 'Explore' })).toHaveAttribute('href', destination);
    expect(screen.queryByRole('region', { name: 'Schema experience' })).not.toBeInTheDocument();
  });

  it('keeps repository State visible while Canvas is loading', async () => {
    useCanvasStore.setState({
      nodes: [],
      edges: [],
      loading: true,
      loadError: null,
      projectId: 'proj_test',
    });

    renderProjectContent();

    expect(await screen.findByRole('tab', { name: 'Structure' })).toBeInTheDocument();
    expect(screen.queryByTestId('canvas-workspace')).not.toBeInTheDocument();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('keeps the committed State view when legacy canvas nodes exist', async () => {
    useCanvasStore.setState({
      nodes: [
        { id: 'n1', type: 'unit', position: { x: 0, y: 0 }, data: { kind: 'unit' } },
      ] as never,
      edges: [],
      loading: false,
      loadError: null,
      projectId: 'proj_test',
    });

    renderProjectContent();

    expect(await screen.findByText('No committed structure')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Structure/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByTestId('canvas-workspace')).not.toBeInTheDocument();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('ignores selected-node deep links while the intro demo opens committed State', async () => {
    searchParamsValue = new URLSearchParams('view=structure&introDemo=1&selected=sha256%3Aabc123');
    useCanvasStore.setState({
      nodes: [
        { id: 'sha256:abc123', type: 'unit', position: { x: 0, y: 0 }, data: { kind: 'unit' } },
      ] as never,
      edges: [],
      loading: false,
      loadError: null,
      projectId: 'proj_test',
      openNodeId: null,
      modalViewMode: null,
    });

    renderProjectContent();

    expect(await screen.findByText('No committed structure')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Structure' })).toBeInTheDocument();
    expect(screen.queryByTestId('canvas-workspace')).not.toBeInTheDocument();
    expect(useCanvasStore.getState().openNodeId).toBeNull();
    expect(useCanvasStore.getState().modalViewMode).toBeNull();
  });

  it('does not revive commit details from a retired selected-node deep link', async () => {
    searchParamsValue = new URLSearchParams('view=canvas&selected=sha256%3Aabc123');
    useCanvasStore.setState({
      nodes: [
        {
          id: 'sha256:abc123',
          type: 'unit',
          position: { x: 0, y: 0 },
          data: { kind: 'unit', commitStatus: 'committed' },
        },
      ] as never,
      edges: [],
      loading: false,
      loadError: null,
      projectId: 'proj_test',
      openNodeId: null,
      modalViewMode: null,
    });

    renderProjectContent();

    expect(await screen.findByTestId('canvas-workspace')).toBeInTheDocument();
    expect(useCanvasStore.getState().openNodeId).toBeNull();
    expect(useCanvasStore.getState().modalViewMode).toBeNull();
  });

  it('waits for matching project data before rendering Canvas', () => {
    useCanvasStore.setState({
      nodes: [],
      edges: [],
      loading: false,
      loadError: null,
      projectId: 'proj_other', // load completed for a different project
    });

    render(<ProjectDetailPageContent projectIdOverride="proj_test" surface="canvas" />);

    expect(screen.getByText('Loading project data...')).toBeInTheDocument();
    expect(screen.queryByTestId('canvas-workspace')).not.toBeInTheDocument();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('confirms a direct empty project before showing not found', async () => {
    useProjectStore.setState({
      projects: [],
      initialized: true,
      loading: false,
    });
    useChatStore.setState({ activeProjectId: null, activeConversationId: null });

    renderProjectContent();

    expect(screen.getByText(/Loading project/i)).toBeInTheDocument();
    await waitFor(() => {
      expect(fetchProject).toHaveBeenCalledWith('proj_test');
      expect(screen.getByRole('tab', { name: 'Structure' })).toBeInTheDocument();
    });
    expect(await screen.findByText('No committed structure')).toBeInTheDocument();
    expect(screen.queryByTestId('canvas-workspace')).not.toBeInTheDocument();
    expect(screen.queryByText(/Project not found/i)).toBeNull();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('renders a cached summary while loading fresh project statistics', async () => {
    useProjectStore.setState({
      details: { proj_test: { id: 'proj_test', name: 'Cached project', commitsCount: 1 } as never },
      projects: [],
    });
    let resolveDetail!: (detail: Awaited<ReturnType<typeof fetchProject>>) => void;
    vi.mocked(fetchProject).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveDetail = resolve;
        })
    );

    renderProjectContent();

    expect(screen.getByRole('tab', { name: 'Structure' })).toBeInTheDocument();
    expect(screen.queryByText('Loading project...')).not.toBeInTheDocument();
    resolveDetail({
      project_id: 'proj_test',
      name: 'Cached project',
      created_at: '2026-05-28T00:00:00.000Z',
      commits_count: 3,
    } as never);
    await waitFor(() => expect(useProjectStore.getState().details.proj_test.commitsCount).toBe(3));
  });

  it('redirects the History query entry to its standalone page without rendering State', async () => {
    searchParamsValue = new URLSearchParams(
      'tab=history&branch=feature%2Frelease&commit=sha256%3Aabc&view=list&q=fix'
    );
    pathnameValue = '/project/proj_test';
    renderProjectContent();
    await waitFor(() =>
      expect(replaceMock).toHaveBeenCalledWith(
        '/project/proj_test/history?branch=feature%2Frelease&commit=sha256%3Aabc&view=list&q=fix'
      )
    );
    expect(screen.queryByRole('tab', { name: 'Structure' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('canvas-workspace')).not.toBeInTheDocument();
  });
});
