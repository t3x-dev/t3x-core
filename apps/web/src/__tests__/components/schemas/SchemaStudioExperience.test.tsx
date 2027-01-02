// @vitest-environment jsdom
import '@testing-library/jest-dom';
import type {
  StudioCandidate,
  StudioPreview,
  StudioSchemaEditCandidate,
  StudioSchemaEditCandidateRead,
} from '@t3x-dev/api-client';
import { schemaPreparationKeepsContent } from '@t3x-dev/api-client';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { dump, load } from 'js-yaml';
import { beforeEach, expect, it, vi } from 'vitest';
import { SchemaStudioExperience } from '@/components/schemas/SchemaStudioExperience';
import type { WorkspaceSchemaBinding } from '@/types/workspaces';
import { editSchemaRow, schemaRow } from '../../fixtures/schemaRows';

/** The one Save of the page. It keeps the last edit in the draft and makes one commit. */
function saveAction() {
  return within(screen.getByRole('form', { name: 'Save changes' })).getByRole('button', {
    name: 'Save',
    exact: true,
  });
}
/** A field's controls appear in its row after its Edit button is pressed. */
function control(label: string) {
  const present = screen.queryByLabelText(label);
  if (present) return present;
  editSchemaRow(label.replace(/^(Name|Type|Required) /, ''));
  return screen.getByLabelText(label);
}
function openMore() {
  if (!screen.queryByRole('menu'))
    fireEvent.keyDown(screen.getByRole('button', { name: 'More schema actions' }), {
      key: 'Enter',
    });
}
function menuItem(name: string) {
  openMore();
  return screen.getByRole('menuitem', { name, exact: true });
}
/** Without a change there is nothing to save, so the bar shows no Save at all. */
function expectSaveEnabled(enabled: boolean) {
  const save = screen.queryByRole('button', { name: 'Save', exact: true });
  if (enabled) expect(save).toBeEnabled();
  else if (save) expect(save).toBeDisabled();
}
/** While the page still reads the draft, a press on Save is remembered and nothing is committed. */
function expectSaveWaits() {
  fireEvent.click(saveAction());
  expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
  expect(mocks.commit).not.toHaveBeenCalled();
}
/** The end of every save: one commit, and the page reads again. */
async function expectOneCommit() {
  await waitFor(() =>
    expect(mocks.replace).toHaveBeenCalledWith(expect.stringContaining('schemaMode=read'))
  );
  expect(mocks.commit).toHaveBeenCalledTimes(1);
  expect(mocks.push).not.toHaveBeenCalled();
}
/** Keeps the YAML in the draft and closes its editor. The Save of the page comes after it. */
function yamlDone() {
  fireEvent.click(
    within(screen.getByRole('dialog', { name: 'Schema YAML editor' })).getByRole('button', {
      name: 'Done',
    })
  );
}

const mocks = vi.hoisted(() => ({
  apply: vi.fn(),
  ensureAuthoring: vi.fn(),
  livePreview: vi.fn(),
  contentPreview: vi.fn(),
  prepareContent: vi.fn(),
  commit: vi.fn(),
  readDraft: vi.fn(),
  draftView: undefined as unknown,
  draftLoading: false,
  draftError: undefined as string | undefined,
  draftRefresh: vi.fn(),
  schemaEditLoading: false,
  schemaEditError: undefined as string | undefined,
  previewError: undefined as string | undefined,
  readReviewStatus: vi.fn(),
  reviewStatus: { latest: null, loading: false, error: undefined } as {
    latest: unknown;
    loading: boolean;
    error?: string;
  },
  publish: vi.fn(),
  data: undefined as unknown,
  previewResult: undefined as ((input: unknown) => unknown) | undefined,
  pendingSchema: { status: 'none', pending: null } as unknown,
  pathname: '/team/project/schemas',
  pendingSchemaLoading: false,
  pendingSchemaError: undefined as string | undefined,
  refreshPendingSchema: vi.fn(),
  readPendingSchema: vi.fn(),
  query: 'candidate=provider',
  candidatesLoading: false,
  restoredSources: [] as StudioCandidate[],
  restoreSource: vi.fn(),
  branches: [] as string[],
  branchesError: null as string | null,
  branchesLoading: false,
  refreshBranches: vi.fn(),
  workspacesLoading: false,
  workspacesError: null as string | null,
  createBranch: vi.fn(),
  refresh: vi.fn(),
  push: vi.fn(),
  replace: vi.fn(),
  saveDraft: vi.fn(),
  initialize: vi.fn(),
  userId: null as string | null,
  heads: {} as Record<string, string | null>,
  saveSchemaEdit: vi.fn(),
  schemaEditCandidate: null as null | {
    candidateId: string;
    revision: number;
    localContribution: Record<string, unknown>;
    origin: { channel: string };
    baseSources?: StudioSchemaEditCandidate['baseSources'];
    baseDefinition?: StudioSchemaEditCandidate['baseDefinition'];
    authoringDraft?: StudioSchemaEditCandidate['authoringDraft'];
    draftPreview?: StudioSchemaEditCandidateRead['draftPreview'];
  },
  previewInputs: [] as unknown[],
  workspaces: [] as Array<{
    id: string;
    revision?: number;
    status: string;
    targetBranch: string;
    title: string;
    baseCommitHash?: string;
    schemaBindings?: WorkspaceSchemaBinding[];
  }>,
}));
vi.mock('@/hooks/shared/useSession', () => ({
  useSession: () => ({ getUser: () => null }),
  useSessionUserId: () => mocks.userId,
  useSessionUser: () => null,
  useSessionReadEpoch: () => 0,
}));
vi.mock('@/infrastructure/sharedApiClient', async (original) => ({
  ...(await original<object>()),
  getSharedApiClient: () => ({ workspaces: { authoring: { initialize: mocks.initialize } } }),
}));
vi.mock('@/hooks/schemas/useSchemaDraftStatus', () => ({
  useSchemaDraftStatus: () => ({
    view: mocks.draftView,
    loading: mocks.draftLoading,
    error: mocks.draftError,
    refresh: mocks.draftRefresh,
  }),
}));
vi.mock('@/hooks/schemas/useSchemaReviewStatus', () => ({
  useSchemaReviewStatus: (...args: unknown[]) => {
    mocks.readReviewStatus(...args);
    return { ...mocks.reviewStatus, refresh: vi.fn() };
  },
}));
vi.mock('@/hooks/workspaces/useSaveDraft', () => ({
  useSaveDraft: ({
    workspaceId,
    onSaved,
  }: {
    workspaceId: string;
    onSaved: (commit: string) => void;
  }) => ({
    // As the server does it: a schema that fits goes in first, and one with questions comes back.
    save: async (view: unknown, title: string, schema?: object) => {
      if (schema) {
        const plan = await mocks.contentPreview(workspaceId, schema);
        if (!schemaPreparationKeepsContent(plan)) return plan;
        await mocks.prepareContent(workspaceId, { ...schema, previewHash: plan.previewHash });
      }
      await mocks.commit(schema ? await mocks.readDraft(workspaceId) : view, title);
      onSaved('sha256:saved');
    },
    reset: vi.fn(),
    saving: false,
    problem: undefined,
  }),
}));
vi.mock('@/hooks/schemas/useSchemaReviewFlow', () => ({
  useSchemaReviewFlow: () => ({
    ensureAuthoring: mocks.ensureAuthoring,
    preview: mocks.livePreview,
    readDraft: mocks.readDraft,
  }),
}));
vi.mock('@/infrastructure/schemaStudio', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/infrastructure/schemaStudio')>()),
  previewSchemaContentPreparation: (_project: string, workspace: string, input: unknown) =>
    mocks.contentPreview(workspace, input),
  applySchemaContentPreparation: (_project: string, workspace: string, input: unknown) =>
    mocks.prepareContent(workspace, input),
}));
vi.mock('@/components/workspaces/WorkspaceYOpsEditor', () => ({
  WorkspaceYOpsEditor: ({
    ariaLabel,
    value,
    onChange,
  }: {
    ariaLabel: string;
    value: string;
    onChange: (value: string) => void;
  }) => (
    <textarea
      aria-label={ariaLabel}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mocks.push, replace: mocks.replace }),
  usePathname: () => mocks.pathname,
  useSearchParams: () => new URLSearchParams(mocks.query),
}));
vi.mock('@/hooks/schemas/useSchemaSourceIdentities', () => ({
  useSchemaSourceIdentities: () => ({}),
}));
vi.mock('@/hooks/schemas/useStudioCandidates', () => ({
  useStudioCandidates: () => ({
    items: [
      {
        id: 'provider',
        available: true,
        title: 'Shared foundation',
        kind: 'module',
        source: {
          projectId: null,
          artifactVersionId: 'base-v1',
          canonicalName: 'team/base',
          version: '1.0',
          hash: 'sha256:abc',
        },
      },
      ...mocks.restoredSources,
    ],
    loading: mocks.candidatesLoading,
    add: mocks.restoreSource,
    refresh: vi.fn(),
  }),
}));
vi.mock('@/hooks/workspaces/useProjectWorkspaces', () => ({
  useProjectWorkspaces: () => ({
    refresh: mocks.refresh,
    workspaces: mocks.workspaces,
    loading: mocks.workspacesLoading,
    error: mocks.workspacesError,
  }),
}));
vi.mock('@/hooks/shared/useBranches', () => ({
  useBranches: () => ({
    branchHeads: mocks.heads,
    branchInfo: {},
    branches: mocks.branches,
    error: mocks.branchesError,
    loading: mocks.branchesLoading,
    refresh: mocks.refreshBranches,
    create: mocks.createBranch,
  }),
}));
vi.mock('@/queries/workspaces', () => ({
  saveWorkspaceDraft: (...args: unknown[]) => mocks.saveDraft(...args),
}));
vi.mock('@/hooks/schemas/useStudioPreview', () => ({
  useApplyStudioSelection: () => mocks.apply,
  useStudioPreview: (_projectId: string, input: unknown) => {
    mocks.previewInputs.push(input);
    const data = mocks.previewResult ? mocks.previewResult(input) : mocks.data;
    return {
      data,
      error: mocks.previewError,
      loading:
        !data &&
        !!(
          (input as { workspaceId?: string; candidateIds?: string[] }).workspaceId ||
          (input as { candidateIds?: string[] }).candidateIds?.length
        ),
      refresh: vi.fn(),
    };
  },
}));
vi.mock('@/hooks/schemas/usePublishStudioSchema', () => ({
  usePublishStudioSchema: () => mocks.publish,
}));
vi.mock('@/hooks/schemas/useStudioSchemaEditCandidate', () => ({
  useStudioSchemaEditCandidate: () => ({
    candidate: mocks.schemaEditCandidate,
    loading: mocks.schemaEditLoading,
    error: mocks.schemaEditError,
    pending: false,
    save: mocks.saveSchemaEdit,
    refresh: vi.fn(),
  }),
}));
vi.mock('@/hooks/schemas/useWorkspaceSchemaPending', () => ({
  useWorkspaceSchemaPending: (...args: unknown[]) => {
    mocks.readPendingSchema(...args);
    return {
      data: mocks.pendingSchema,
      loading: mocks.pendingSchemaLoading,
      error: mocks.pendingSchemaError,
      refresh: mocks.refreshPendingSchema,
    };
  },
}));
beforeEach(() => {
  localStorage.clear();
  mocks.draftLoading = false;
  mocks.draftError = undefined;
  mocks.draftRefresh.mockReset();
  mocks.schemaEditLoading = false;
  mocks.schemaEditError = undefined;
  mocks.previewError = undefined;
  mocks.pathname = '/team/project/schemas';
  mocks.query = 'candidate=provider';
  mocks.draftView = {
    netDiff: [],
    workspaceRevision: 2,
    compositionRevision: 1,
    hasChanges: true,
    basis: { refName: 'main', refHead: null },
    current: {},
  };
  mocks.reviewStatus = { latest: null, loading: false };
  mocks.ensureAuthoring.mockReset().mockImplementation(async (_workspace, revision) => revision);
  mocks.livePreview.mockReset().mockImplementation(async () => mocks.data);
  mocks.contentPreview.mockReset().mockImplementation(async (_workspace, input) => ({
    canPrepare: true,
    ready: true,
    valid: true,
    previewHash: 'checked',
    schemaHash: (mocks.data as { schemaHash: string }).schemaHash,
    schema: { nodes: {} },
    workspaceRevision: input.ifRevision,
    compositionRevision: 1,
    refHead:
      (mocks.draftView as { basis?: { refHead?: string } } | undefined)?.basis?.refHead ?? null,
    before: {},
    after: {},
    operations: [],
    issues: [],
    impact: {
      items: [],
      status: 'safe',
      canAdopt: true,
      content: { source: 'authoring_ledger', valid: true, ready: true },
    },
  }));
  mocks.prepareContent
    .mockReset()
    .mockResolvedValue({ outcome: 'prepared', workspaceRevision: 4, compositionRevision: 2 });
  mocks.commit.mockReset().mockResolvedValue(undefined);
  // The draft as the server holds it after the last step.
  mocks.readDraft.mockReset().mockImplementation(async () => {
    const prepared = mocks.prepareContent.mock.results.at(-1);
    const checked = await mocks.livePreview.mock.results.at(-1)?.value;
    return {
      ...(mocks.draftView as object),
      hasChanges: true,
      ...(checked?.workspace ? { workspaceRevision: checked.workspace.revision } : {}),
      ...(prepared ? { workspaceRevision: 4, compositionRevision: 2 } : {}),
    };
  });
  mocks.previewResult = undefined;
  mocks.candidatesLoading = false;
  mocks.restoredSources = [];
  mocks.restoreSource.mockReset();
  mocks.apply.mockReset();
  mocks.publish.mockReset();
  mocks.push.mockReset();
  mocks.replace.mockReset();
  mocks.refresh.mockReset();
  mocks.saveDraft.mockReset();
  mocks.initialize.mockReset();
  mocks.userId = null;
  mocks.heads = {};
  mocks.saveSchemaEdit.mockReset();
  mocks.schemaEditCandidate = null;
  mocks.pendingSchema = { status: 'none', pending: null };
  mocks.pendingSchemaLoading = false;
  mocks.pendingSchemaError = undefined;
  mocks.refreshPendingSchema.mockReset();
  mocks.readPendingSchema.mockReset();
  mocks.readReviewStatus.mockReset();
  mocks.previewInputs = [];
  mocks.saveDraft.mockResolvedValue({});
  mocks.saveSchemaEdit.mockImplementation(async (input) => ({
    outcome: 'created',
    workspaceRevision: 2,
    candidate: {
      candidateId: 'schema-edit',
      revision: 1,
      localContribution: input.localContribution,
      origin: { channel: 'studio' },
    },
  }));
  mocks.branchesError = null;
  mocks.branchesLoading = false;
  mocks.branches = [];
  mocks.workspacesLoading = false;
  mocks.workspacesError = null;
  mocks.createBranch.mockReset();
  mocks.workspaces = [];
  mocks.data = {
    samples: [],
    schema: { yschema: '0.1', name: 'studio:test', strict: false, nodes: {} },
    schemaHash: 'definition-hash',
    reviewHash: 'review',
    renderPlan: [],
    origins: {},
    sources: [],
    modules: [{ candidateId: 'provider', requiredBy: ['team/consumer'] }],
    report: {
      valid: false,
      issues: [
        { code: 'REQUIRED_IMPORT_MISSING', message: 'Missing service capability', blocking: true },
      ],
      layers: [
        {
          id: 'composition',
          label: 'Composition dependencies',
          status: 'failed',
          issues: [
            {
              code: 'REQUIRED_IMPORT_MISSING',
              message: 'Missing service capability',
              blocking: true,
            },
          ],
        },
      ],
    },
    adoption: { allowed: true },
    workspace: { id: 'target', revision: 2, changes: [] },
  };
});
it('checks Review status only once a ready definition has Draft changes', async () => {
  mocks.query = 'workspace=workspace_branch%3Amain';
  const workspace = boundWorkspace();
  mocks.workspaces = [workspace];
  const preview = mocks.data;
  const draft = mocks.draftView as object;
  mocks.data = undefined;
  const view = render(<SchemaStudioExperience projectId="p" />);
  expect(mocks.readReviewStatus).not.toHaveBeenCalledWith('p', workspace.id, workspace.revision);

  mocks.data = preview;
  mocks.draftView = {
    netDiff: [],
    ...draft,
    hasChanges: false,
    currentSchema: { status: 'bound', schemaHash: 'definition-hash' },
  };
  view.rerender(<SchemaStudioExperience projectId="p" />);
  expect(mocks.readReviewStatus).not.toHaveBeenCalledWith('p', workspace.id, workspace.revision);

  mocks.draftView = draft;
  view.rerender(<SchemaStudioExperience projectId="p" />);
  await waitFor(() =>
    expect(mocks.readReviewStatus).toHaveBeenCalledWith('p', workspace.id, workspace.revision)
  );
});

it('keeps the selected branch when opening source management', () => {
  mocks.query = 'workspace=saved&candidate=provider&branch=feature%2Frelease';
  mocks.workspaces = [
    { id: 'saved', revision: 2, status: 'draft', targetBranch: 'feature/release', title: 'Saved' },
  ];
  render(<SchemaStudioExperience projectId="p" />);
  openSources();
  expect(screen.getByRole('button', { name: 'Add source…' })).toBeVisible();
  expect(mocks.push).not.toHaveBeenCalled();
  closeSources();
  expect(screen.getByText('feature/release')).toBeVisible();
});
it('synchronizes exact sources and revision when an assistant snapshot replaces the open candidate', async () => {
  mocks.query = 'workspace=saved';
  mocks.workspaces = [
    { id: 'saved', revision: 2, status: 'draft', targetBranch: 'main', title: 'Saved' },
  ];
  const { rerender } = render(<SchemaStudioExperience projectId="p" />);
  openSources();
  mocks.schemaEditCandidate = {
    candidateId: 'assistant-schema',
    revision: 3,
    localContribution: {},
    origin: { channel: 'assistant' },
    baseSources: [
      {
        projectId: null,
        artifactVersionId: 'base-v1',
        canonicalName: 'team/base',
        version: '1.0',
        hash: 'sha256:abc',
      },
    ],
  };
  rerender(<SchemaStudioExperience projectId="p" />);
  await waitFor(() =>
    expect(mocks.previewInputs).toContainEqual({
      candidateIds: ['provider'],
      workspaceId: 'saved',
      schemaEditCandidate: { candidateId: 'assistant-schema', revision: 3 },
    })
  );
  expect(
    screen.queryByRole('checkbox', { name: 'Select Shared foundation 1.0' })
  ).not.toBeInTheDocument();
});
it('restores an exact missing source and reopens the same saved candidate', async () => {
  mocks.query = 'workspace=workspace_branch%3Amain';
  mocks.workspaces = [boundWorkspace()];
  const source = {
    projectId: 'source-project',
    artifactVersionId: 'weekly-goals-v1',
    canonicalName: 't3x/weekly-goals',
    version: '1.0.0',
    hash: 'sha256:weekly-goals',
  };
  mocks.schemaEditCandidate = {
    candidateId: 'saved-weekly-goals',
    revision: 4,
    localContribution: {},
    origin: { channel: 'studio' },
    baseSources: [source],
  };
  mocks.restoreSource.mockRejectedValueOnce(new Error('Source release is unavailable.'));
  mocks.restoreSource.mockImplementationOnce(async () => {
    const restored = {
      id: 'restored',
      available: true,
      title: 'Weekly goals',
      kind: 'schema' as const,
      source,
      projectId: 'p',
      studioId: 'main',
      createdAt: '2026-11-05',
      description: null,
      license: null,
      reason: null,
    };
    mocks.restoredSources = [restored];
    return restored;
  });
  render(<SchemaStudioExperience projectId="p" />);
  expect(screen.getByText(/needs missing sources: t3x\/weekly-goals @ 1.0.0/)).toBeVisible();
  expect(yamlAction()).toHaveAttribute('aria-disabled', 'true');
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  fireEvent.click(screen.getByRole('button', { name: 'Restore pinned sources' }));
  expect(await screen.findByText(/Source release is unavailable/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Restore pinned sources' }));
  await waitFor(() =>
    expect(mocks.previewInputs).toContainEqual({
      candidateIds: ['restored'],
      workspaceId: 'workspace_branch:main',
      schemaEditCandidate: { candidateId: 'saved-weekly-goals', revision: 4 },
    })
  );
  expect(mocks.restoreSource).toHaveBeenLastCalledWith({
    sourceProjectId: source.projectId,
    canonicalName: source.canonicalName,
    version: source.version,
    expectedHash: source.hash,
  });
  expect(screen.queryByText(/needs missing sources/)).not.toBeInTheDocument();
  expect(mocks.saveSchemaEdit).not.toHaveBeenCalled();
  expect(mocks.apply).not.toHaveBeenCalled();
});

it.each([
  'candidate',
  'importSource',
])('keeps a saved source-free draft independent of an incoming %s link', async (parameter) => {
  mocks.pathname = '/team/project/branches/main/schemas';
  mocks.query = `workspace=saved&${parameter}=provider`;
  mocks.workspaces = [
    { id: 'saved', revision: 5, status: 'draft', targetBranch: 'main', title: 'Saved' },
  ];
  mocks.schemaEditCandidate = {
    candidateId: 'saved-edit',
    revision: 2,
    baseSources: [],
    localContribution: {},
    origin: { channel: 'studio' },
  };
  const savedSchema = { nodes: { private_node: { slots: {} } } };
  const incoming = { nodes: { shared_node: { slots: {} } } };
  mocks.previewResult = (value) => {
    const input = value as {
      workspaceId?: string;
      candidateIds: string[];
      schemaEditCandidate?: unknown;
    };
    if (input.schemaEditCandidate && input.candidateIds.length)
      throw new Error('Saved base mismatch');
    return {
      ...mocks.data,
      schema: input.workspaceId ? savedSchema : incoming,
      report: { valid: true, issues: [] },
    };
  };
  render(<SchemaStudioExperience projectId="p" />);
  await waitFor(() =>
    expect(mocks.previewInputs).toContainEqual({
      candidateIds: [],
      workspaceId: 'saved',
      schemaEditCandidate: { candidateId: 'saved-edit', revision: 2 },
    })
  );
  if (parameter === 'candidate') {
    expect(schemaRow('private_node')).toBeVisible();
    openSources();
    expect(
      screen.getByRole('checkbox', { name: 'Select Shared foundation for combination' })
    ).toBeChecked();
  } else {
    const dialog = within(await screen.findByRole('dialog', { name: 'Schema sources' }));
    expect(await dialog.findByText('Shared foundation @ 1.0')).toBeVisible();
    fireEvent.click(dialog.getByRole('button', { name: 'Back' }));
    expect(mocks.replace).toHaveBeenCalledWith(
      '/team/project/branches/main/schemas?workspace=saved',
      { scroll: false }
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  }
  expect(mocks.saveSchemaEdit).not.toHaveBeenCalled();
  expect(mocks.apply).not.toHaveBeenCalled();
});

it.each([
  false,
  true,
])('combines an imported source only on explicit save and keeps the reviewed Workspace revision (stale: %s)', async (stale) => {
  mocks.pathname = '/team/project/branches/main/schemas';
  mocks.query = 'workspace=workspace_branch%3Amain&importSource=second';
  const workspace = boundWorkspace();
  const pin = workspace.schemaBindings[0]!.studioSources![0]!;
  mocks.workspaces = [workspace];
  mocks.restoredSources = [
    {
      id: 'second',
      available: true,
      title: 'Weekly goals',
      kind: 'schema',
      source: {
        ...pin,
        canonicalName: 't3x/weekly-goals',
        artifactVersionId: 'weekly-v1',
        hash: 'sha256:weekly',
      },
      projectId: 'p',
      studioId: 'main',
      createdAt: '2026-12-03',
      description: null,
      license: null,
      reason: null,
    },
  ];
  const base = { nodes: { first: { slots: {} } } };
  const current = { nodes: { ...base.nodes, local: { slots: {} } } };
  const combined = { nodes: { ...base.nodes, incoming: { slots: {} } } };
  mocks.previewResult = (value) => {
    const input = value as { workspaceId?: string; candidateIds: string[] };
    return {
      ...mocks.data,
      schema: input.workspaceId ? current : input.candidateIds.includes('second') ? combined : base,
      sources: [pin],
      report: { valid: true, issues: [] },
    };
  };
  const view = render(<SchemaStudioExperience projectId="p" />);
  const dialog = within(await screen.findByRole('dialog', { name: 'Schema sources' }));
  expect(await dialog.findByText('Shared foundation @ 1.0')).toBeVisible();
  expect(dialog.getByText('Weekly goals @ 1.0')).toBeVisible();
  expect(mocks.saveSchemaEdit).not.toHaveBeenCalled();
  view.unmount();
  const refreshed = render(<SchemaStudioExperience projectId="p" />);
  const reopened = within(await screen.findByRole('dialog', { name: 'Schema sources' }));
  expect(mocks.saveSchemaEdit).not.toHaveBeenCalled();
  if (stale) {
    mocks.workspaces = [{ ...workspace, revision: workspace.revision + 1 }];
    mocks.saveSchemaEdit.mockRejectedValue(new Error('Workspace changed. Check the draft again.'));
    refreshed.rerender(<SchemaStudioExperience projectId="p" />);
  }
  fireEvent.click(await reopened.findByRole('button', { name: 'Save combination' }));
  await waitFor(() => expect(mocks.saveSchemaEdit).toHaveBeenCalledTimes(1));
  expect(mocks.saveSchemaEdit).toHaveBeenCalledWith(
    expect.objectContaining({
      candidateIds: ['provider', 'second'],
      ifRevision: 0,
      ifWorkspaceRevision: 2,
      workspaceId: workspace.id,
      schemaDefinition: { nodes: { ...combined.nodes, local: { slots: {} } } },
    })
  );
  if (stale) {
    expect(await reopened.findByRole('alert')).toHaveTextContent('Workspace changed');
    expect(mocks.replace).not.toHaveBeenCalled();
    fireEvent.click(reopened.getByRole('button', { name: 'Back' }));
  }
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(mocks.replace).toHaveBeenCalledWith(
    '/team/project/branches/main/schemas?workspace=workspace_branch%3Amain',
    { scroll: false }
  );
  expect(mocks.apply).not.toHaveBeenCalled();
});

it('lets the user dismiss an unavailable imported release without changing the editor', async () => {
  mocks.pathname = '/team/project/branches/main/schemas';
  mocks.query = 'workspace=workspace_branch%3Amain&importSource=missing';
  mocks.workspaces = [boundWorkspace()];
  render(<SchemaStudioExperience projectId="p" />);
  expect(
    await screen.findByText('This source is no longer available in this project.')
  ).toBeVisible();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Return to editor' }));
  expect(mocks.replace).toHaveBeenCalledWith(
    '/team/project/branches/main/schemas?workspace=workspace_branch%3Amain',
    { scroll: false }
  );
  expect(mocks.saveSchemaEdit).not.toHaveBeenCalled();
});

it('does not review another Workspace when the deep-linked target is missing', () => {
  mocks.query = 'candidate=provider&workspace=missing';
  render(<SchemaStudioExperience projectId="p" />);
  expect(
    screen.getByRole('complementary', { name: 'This schema cannot be edited here' })
  ).toHaveTextContent('Workspace missing was not found in this project');
  expectSaveEnabled(false);
  expect(screen.queryByRole('button', { name: 'Compose with modules' })).not.toBeInTheDocument();
  expect(mocks.apply).not.toHaveBeenCalled();
});
it('protects an in-use source without treating checkbox selection as an applied draft', () => {
  render(<SchemaStudioExperience projectId="p" />);
  const editor = screen.getByRole('main', { name: 'Schema editor' });
  expect(editor).toContainElement(screen.getByRole('button', { name: /^Modules · / }));
  openSources();
  const selected = screen.getByRole('checkbox', {
    name: 'Select Shared foundation for combination',
  });
  expect(selected).toBeChecked();
  fireEvent.click(selected);
  expect(mocks.saveSchemaEdit).not.toHaveBeenCalled();
  fireEvent.keyDown(screen.getByRole('button', { name: 'Actions for Shared foundation' }), {
    key: 'Enter',
  });
  expect(screen.getByRole('menuitem', { name: 'Remove Shared foundation' })).toHaveAttribute(
    'aria-disabled',
    'true'
  );
  fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Remove Shared foundation' }), {
    key: 'Escape',
  });
  closeSources();
  expect(screen.queryByRole('form', { name: 'Save changes' })).not.toBeInTheDocument();
  expect(mocks.apply).not.toHaveBeenCalled();
});

it.each([
  '',
  'workspace=workspace_branch%3Amain&branch=main',
])('restores the bound snapshot without selecting or applying sources (query: %s)', async (query) => {
  mocks.query = query;
  mocks.workspaces = [boundWorkspace()];
  const { unmount } = render(<SchemaStudioExperience projectId="p" />);
  openSources();
  await expectBoundSnapshot();
  unmount();
  render(<SchemaStudioExperience projectId="p" />);
  openSources();
  await expectBoundSnapshot();
  expect(mocks.apply).not.toHaveBeenCalled();
  expect(mocks.saveDraft).not.toHaveBeenCalled();
});

it.each([
  1, 80,
])('shows an exact bound Schema with %i fields during pending-status checks', async (fieldCount) => {
  mocks.query = 'branch=main&workspace=workspace_branch%3Amain';
  const workspace = boundWorkspace();
  mocks.workspaces = [workspace];
  mocks.workspacesLoading = true;
  mocks.branchesLoading = true;
  mocks.pendingSchemaLoading = true;
  const boundSchema = {
    yschema: '0.1',
    name: 'bound',
    nodes: {
      verified: {
        slots: Object.fromEntries(
          Array.from({ length: fieldCount }, (_, index) => [`field_${index}`, { type: 'string' }])
        ),
      },
    },
  };
  mocks.data = {
    ...(mocks.data as object),
    schema: boundSchema,
    workspace: { id: workspace.id, revision: workspace.revision, boundSchema, changes: [] },
  };
  render(<SchemaStudioExperience projectId="p" />);

  expect(await screen.findByRole('tab', { name: 'Fields', exact: true })).toBeVisible();
  expect(screen.queryByText('Loading Schema definition…')).not.toBeInTheDocument();
  expectSaveWaits();
  expect(mocks.saveSchemaEdit).not.toHaveBeenCalled();
});

it('keeps bound snapshot editing independent of source list refreshes', async () => {
  mocks.query = '';
  mocks.workspaces = [boundWorkspace()];
  mocks.candidatesLoading = true;
  const { rerender } = render(<SchemaStudioExperience projectId="p" />);
  openSources();
  expect(
    screen.queryByRole('checkbox', { name: 'Select Shared foundation 1.0' })
  ).not.toBeInTheDocument();
  mocks.candidatesLoading = false;
  rerender(<SchemaStudioExperience projectId="p" />);
  await expectBoundSnapshot();
  mocks.workspaces = [{ ...boundWorkspace(), revision: 3 }];
  rerender(<SchemaStudioExperience projectId="p" />);
  expect(
    screen.queryByRole('checkbox', { name: 'Select Shared foundation 1.0' })
  ).not.toBeInTheDocument();
});

it.each([
  'hash',
  'artifactVersionId',
  'projectId',
  'canonicalName',
  'version',
] as const)('does not substitute a different bound source %s', (field) => {
  mocks.query = '';
  const workspace = boundWorkspace();
  workspace.schemaBindings[0]!.studioSources![0]![field] = 'different';
  mocks.workspaces = [workspace];
  render(<SchemaStudioExperience projectId="p" />);
  openSources();
  expect(
    screen.queryByRole('checkbox', { name: 'Select Shared foundation 1.0' })
  ).not.toBeInTheDocument();
  expect(mocks.apply).not.toHaveBeenCalled();
});

it('clears restored sources when switching to an unbound Workspace', async () => {
  mocks.query = '';
  mocks.workspaces = [
    boundWorkspace(),
    {
      id: 'workspace_branch:feature',
      revision: 1,
      status: 'draft',
      targetBranch: 'feature',
      title: 'Feature workspace',
      schemaBindings: [],
    },
  ];
  const { rerender } = render(<SchemaStudioExperience projectId="p" />);
  openSources();
  await expectBoundSnapshot();
  closeSources();
  fireEvent.click(screen.getByRole('button', { name: /Switch branches\/tags/ }));
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'feature' }));
  mocks.query = new URL(mocks.push.mock.calls[0][0], 'http://local').search.slice(1);
  rerender(<SchemaStudioExperience projectId="p" />);
  await waitFor(() =>
    expect(
      screen.queryByRole('checkbox', { name: 'Select Shared foundation 1.0' })
    ).not.toBeInTheDocument()
  );
  expect(screen.getByRole('button', { name: 'Create schema' })).toBeVisible();
  expect(mocks.apply).not.toHaveBeenCalled();
});

it('keeps pending Studio selection ahead of the bound sources', async () => {
  mocks.query = '';
  const workspace = boundWorkspace();
  workspace.schemaBindings[0]!.studioSources![0]!.hash = 'different';
  mocks.workspaces = [workspace];
  mocks.pendingSchema = {
    status: 'pending_preparation',
    pending: { source: { kind: 'studio', candidateIds: ['provider'] } },
  };
  render(<SchemaStudioExperience projectId="p" />);
  openSources();
  await expectBoundSelection();
});

it('keeps the saved edit selection ahead of the bound sources', () => {
  mocks.query = '';
  mocks.workspaces = [boundWorkspace()];
  mocks.schemaEditCandidate = {
    candidateId: 'schema-edit',
    revision: 1,
    localContribution: { nodes: {} },
    origin: { channel: 'studio' },
  };
  render(<SchemaStudioExperience projectId="p" />);
  openSources();
  expect(
    screen.queryByRole('checkbox', { name: 'Select Shared foundation 1.0' })
  ).not.toBeInTheDocument();
});

function boundWorkspace() {
  return {
    id: 'workspace_branch:main',
    revision: 2,
    status: 'draft',
    targetBranch: 'main',
    title: 'Main workspace',
    schemaBindings: [
      {
        schemaName: 'team/base',
        version: '1.0',
        mode: 'draft_override',
        studioSources: [
          {
            projectId: null,
            artifactVersionId: 'base-v1',
            canonicalName: 'team/base',
            version: '1.0',
            hash: 'sha256:abc',
          },
        ],
      },
    ] as WorkspaceSchemaBinding[],
  };
}

async function expectBoundSelection() {
  await waitFor(() =>
    expect(
      screen.queryByRole('checkbox', { name: 'Select Shared foundation 1.0' })
    ).not.toBeInTheDocument()
  );
  expect(screen.getByText('team/base · 1.0')).toBeVisible();
  expect(mocks.previewInputs).toContainEqual({
    candidateIds: ['provider'],
    workspaceId: 'workspace_branch:main',
  });
}

it('previews a recovered Schema edit by server-managed candidate revision', async () => {
  mocks.workspaces = [
    {
      id: 'workspace_branch:main',
      revision: 4,
      status: 'draft',
      targetBranch: 'main',
      title: 'Main workspace',
    },
  ];
  mocks.schemaEditCandidate = {
    candidateId: 'schema-edit',
    revision: 3,
    baseSources: boundWorkspace().schemaBindings[0]!.studioSources!,
    localContribution: { nodes: { advantage: { slots: {} } } },
    origin: { channel: 'studio' },
  };
  render(<SchemaStudioExperience projectId="p" />);
  await waitFor(() =>
    expect(mocks.previewInputs).toContainEqual({
      candidateIds: ['provider'],
      workspaceId: 'workspace_branch:main',
      schemaEditCandidate: { candidateId: 'schema-edit', revision: 3 },
    })
  );
  expect(saveAction()).toBeEnabled();
});

it('does not offer the selected candidate as its own comparison', () => {
  render(<SchemaStudioExperience projectId="p" />);
  openSources();
  expect(screen.queryByRole('option', { name: 'Shared foundation · 1.0' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Combine selected…' })).toBeDisabled();
});

it('compares against the exact original module so a removed requirement stays removed after combination', async () => {
  const workspace = boundWorkspace();
  const pin = workspace.schemaBindings[0]!.studioSources![0]!;
  mocks.workspaces = [workspace];
  const current = { nodes: { list: { slots: { title: { type: 'string' } } } } };
  const base = { nodes: { list: { ...current.nodes.list, required: true } } };
  mocks.previewResult = (input) => {
    const targeted = (input as { workspaceId?: string }).workspaceId;
    return {
      ...(mocks.data as object),
      schema: targeted ? current : base,
      sources: [pin],
      report: { valid: true, issues: [] },
      ...(targeted
        ? {
            workspace: {
              id: workspace.id,
              revision: workspace.revision,
              boundSchema: current,
              changes: [],
            },
          }
        : {}),
    };
  };
  render(<SchemaStudioExperience projectId="p" />);
  openSources();
  const dialog = within(screen.getByRole('dialog', { name: 'Schema sources' }));
  expect(
    dialog.getByRole('checkbox', { name: 'Select Shared foundation for combination' })
  ).toBeChecked();
  fireEvent.click(dialog.getByRole('button', { name: 'Combine selected…' }));
  await dialog.findByText(/No changes to the definition/);
  expect(mocks.saveSchemaEdit).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole('button', { name: 'Save combination' }));
  await waitFor(() =>
    expect(mocks.saveSchemaEdit).toHaveBeenCalledWith(
      expect.objectContaining({ schemaDefinition: current, ifWorkspaceRevision: 2 })
    )
  );
  expect(mocks.apply).not.toHaveBeenCalled();
});

it('preserves a prepared definition with no source pins when combining sources', async () => {
  const workspace = boundWorkspace();
  workspace.schemaBindings = [
    { schemaName: 'prepared', version: '1', mode: 'draft_override', compositionId: 'prepared' },
  ];
  mocks.workspaces = [workspace];
  const incoming = {
    yschema: '0.1',
    nodes: { items: { slots: { task: { type: 'string', minLength: 1 } } } },
  };
  const boundSchema = {
    yschema: '0.1',
    nodes: {
      items: { slots: { task: { type: 'string', minLength: 2 } } },
      item2: { slots: {} },
    },
  };
  mocks.previewResult = (input) => ({
    ...(mocks.data as object),
    schema: incoming,
    report: { valid: true, issues: [] },
    ...((input as { workspaceId?: string }).workspaceId
      ? { workspace: { id: workspace.id, revision: workspace.revision, boundSchema, changes: [] } }
      : {}),
  });
  render(<SchemaStudioExperience projectId="p" />);
  await waitFor(() => expect(schemaRow('item2')).toBeVisible());
  openSources();
  const dialog = within(screen.getByRole('dialog', { name: 'Schema sources' }));
  fireEvent.click(dialog.getByRole('button', { name: 'Combine selected…' }));
  expect(await dialog.findByText(/nodes\/items\/slots\/task\/minLength/)).toBeVisible();
  fireEvent.click(dialog.getByRole('button', { name: 'Keep my changes' }));
  fireEvent.click(dialog.getByRole('button', { name: 'Save combination' }));
  await waitFor(() =>
    expect(mocks.saveSchemaEdit).toHaveBeenCalledWith(
      expect.objectContaining({ schemaDefinition: boundSchema })
    )
  );
});

it('opens source composition without applying or discarding the current candidate', async () => {
  mocks.workspaces = [boundWorkspace()];
  render(
    <SchemaStudioExperience projectId="p">
      <div>Module workbench content</div>
    </SchemaStudioExperience>
  );
  openSources();
  fireEvent.click(screen.getByRole('button', { name: 'Combine selected…' }));
  const dialog = screen.getByRole('dialog', { name: 'Schema sources' });
  expect(await within(dialog).findByText('Shared foundation @ 1.0')).toBeVisible();
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  expect(within(dialog).queryByText('Module workbench content')).not.toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(mocks.apply).not.toHaveBeenCalled();
});

it('opens the embedded definition workbench and saves the YAML candidate', async () => {
  mocks.workspaces = [
    {
      id: 'workspace_branch:main',
      revision: 1,
      status: 'draft',
      targetBranch: 'main',
      title: 'Main workspace',
    },
  ];
  render(<SchemaStudioExperience projectId="p" />);
  openSources();
  openYaml();
  const dialog = await screen.findByRole('dialog', { name: 'Schema YAML editor' });
  expect(within(dialog).queryByText('Base (immutable)')).not.toBeInTheDocument();
  expect(within(dialog).queryByText('Result preview')).not.toBeInTheDocument();
  const yaml = within(dialog).getByLabelText(
    'Schema definition YAML editor'
  ) as HTMLTextAreaElement;
  fireEvent.change(yaml, {
    target: {
      value: dump({ ...(load(yaml.value) as object), nodes: { new_node: { slots: {} } } }),
    },
  });
  yamlDone();
  await waitFor(() =>
    expect(mocks.saveSchemaEdit).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: 'workspace_branch:main',
        candidateIds: ['provider'],
        ifRevision: 0,
        origin: 'studio',
        localContribution: {},
        schemaDefinition: expect.objectContaining({ nodes: { new_node: { slots: {} } } }),
      })
    )
  );
});

it('selects the only draft workspace once instead of duplicating Main workspace', () => {
  mocks.workspaces = [
    {
      id: 'workspace_branch:main',
      revision: 1,
      status: 'draft',
      targetBranch: 'main',
      title: 'Main workspace',
    },
  ];
  render(<SchemaStudioExperience projectId="p" />);
  expect(screen.queryByLabelText('Target Workspace')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /current branch main/ }));
  expect(screen.getAllByRole('menuitemradio')).toHaveLength(1);
  expect(screen.getByRole('menuitemradio', { name: /main/ })).toHaveAttribute(
    'aria-checked',
    'true'
  );
});

it('starts a new branch editor from its inherited bound definition, not the original source schema', async () => {
  mocks.query = 'candidate=provider&workspace=workspace_branch%3Afeature';
  mocks.workspaces = [
    {
      id: 'workspace_branch:feature',
      revision: 2,
      status: 'draft',
      targetBranch: 'feature',
      title: 'Feature workspace',
    },
  ];
  const inherited = {
    yschema: '0.1',
    name: 'inherited',
    strict: true,
    nodes: {
      product: {
        slots: { owner: { type: 'string' }, existing_local: { type: 'string', maxWords: 40 } },
      },
    },
  };
  mocks.data = {
    ...(mocks.data as object),
    schemaHash: 'inherited-hash',
    workspace: { id: 'workspace_branch:feature', revision: 2, changes: [], boundSchema: inherited },
  };
  render(<SchemaStudioExperience projectId="p" />);
  openSources();
  openYaml();
  const yaml = (await screen.findByLabelText(
    'Schema definition YAML editor'
  )) as HTMLTextAreaElement;
  expect(load(yaml.value)).toEqual(inherited);
  fireEvent.change(yaml, { target: { value: yaml.value.replace('type: string', 'type: number') } });
  yamlDone();
  await waitFor(() =>
    expect(mocks.saveSchemaEdit).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: 'workspace_branch:feature',
        baseSchemaHash: 'inherited-hash',
        schemaDefinition: {
          ...inherited,
          nodes: {
            product: {
              slots: {
                owner: { type: 'number' },
                existing_local: { type: 'string', maxWords: 40 },
              },
            },
          },
        },
      })
    )
  );
});

it('edits existing fields against a frozen Base and retains unsaved input while preview is revalidating', async () => {
  mocks.workspaces = [
    {
      id: 'workspace_branch:main',
      revision: 1,
      status: 'draft',
      targetBranch: 'main',
      title: 'Main workspace',
    },
  ];
  mocks.data = {
    ...(mocks.data as object),
    schema: {
      yschema: '0.1',
      name: 'studio:test',
      strict: true,
      nodes: { product: { slots: { title: { type: 'string' } } } },
    },
  };
  const { rerender } = render(<SchemaStudioExperience projectId="p" />);
  openSources();
  openYaml();
  const yaml = (await screen.findByLabelText(
    'Schema definition YAML editor'
  )) as HTMLTextAreaElement;
  const editedYaml = yaml.value.replace('type: string', 'type: number');
  fireEvent.change(yaml, { target: { value: editedYaml } });
  mocks.data = undefined;
  rerender(<SchemaStudioExperience projectId="p" />);
  expect(screen.getByLabelText('Schema definition YAML editor')).toHaveValue(editedYaml);
  yamlDone();
  await waitFor(() =>
    expect(mocks.saveSchemaEdit).toHaveBeenCalledWith(
      expect.objectContaining({
        baseSchemaHash: 'definition-hash',
        localContribution: {},
        schemaDefinition: expect.objectContaining({
          strict: true,
          nodes: { product: { slots: { title: { type: 'number' } } } },
        }),
      })
    )
  );
});

it.each([
  false,
  true,
])('commits a pending candidate that already is in the draft (local edit: %s)', async (localEdit) => {
  mocks.query = 'workspace=workspace_branch%3Amain';
  mocks.pendingSchema = {
    status: 'pending_preparation',
    pending: { source: { kind: 'studio', candidateIds: ['provider'] } },
  };
  if (localEdit)
    mocks.schemaEditCandidate = {
      candidateId: 'saved-local',
      revision: 3,
      baseSources: boundWorkspace().schemaBindings[0]!.studioSources!,
      localContribution: { nodes: { advantage: { slots: {} } } },
      origin: { channel: 'studio' },
    };
  mocks.branches = ['main'];
  mocks.workspaces = [
    {
      id: 'workspace_branch:main',
      revision: 3,
      status: 'draft',
      targetBranch: 'main',
      title: 'Main workspace',
    },
  ];
  mocks.data = {
    samples: [],
    schema: { nodes: {} },
    schemaHash: 'definition-hash',
    reviewHash: 'review',
    renderPlan: [],
    origins: {},
    sources: [],
    modules: [],
    report: { valid: true, issues: [] },
    impact: {
      status: 'safe',
      canAdopt: true,
      canPublish: true,
      changes: [],
      items: [],
      content: { source: 'candidate_fields', hash: null, valid: true, ready: true, issues: [] },
    },
    adoption: { allowed: true },
    workspace: { id: 'workspace_branch:main', revision: 3, changes: [] },
  };
  render(<SchemaStudioExperience projectId="p" />);
  expect(screen.getByRole('button', { name: /current branch main/ })).toBeInTheDocument();
  await waitFor(() =>
    expect(
      screen.queryByRole('checkbox', { name: 'Select Shared foundation 1.0' })
    ).not.toBeInTheDocument()
  );
  fireEvent.click(saveAction());
  await expectOneCommit();
  expect(mocks.livePreview).toHaveBeenCalledWith({
    candidateIds: ['provider'],
    workspaceId: 'workspace_branch:main',
    ...(localEdit ? { schemaEditCandidate: { candidateId: 'saved-local', revision: 3 } } : {}),
  });
  expect(mocks.apply).not.toHaveBeenCalled();
  expect(mocks.prepareContent).not.toHaveBeenCalled();
});

it('offers an explicit field move when the saved unbound draft is missing the Studio root', async () => {
  mocks.query = 'workspace=workspace_branch%3Amain&candidate=provider';
  mocks.workspaces = [
    {
      id: 'workspace_branch:main',
      revision: 2,
      status: 'draft',
      targetBranch: 'main',
      title: 'Main',
      schemaBindings: [],
    },
  ];
  mocks.draftView = { ...(mocks.draftView as object), current: { title: '周会计划' } };
  mocks.data = {
    ...mocks.data,
    report: { valid: true, issues: [] },
    workspace: { id: 'workspace_branch:main', revision: 2, changes: [] },
  };
  mocks.livePreview.mockResolvedValue({
    ...mocks.data,
    adoption: { allowed: true },
    schema: { nodes: { meeting: { slots: { title: { type: 'string' } } } } },
    impact: { status: 'blocked', items: [{ code: 'WORKSPACE_IMPACT_UNAVAILABLE' }] },
  });
  render(<SchemaStudioExperience projectId="p" />);
  fireEvent.click(saveAction());
  const move = await screen.findByRole('dialog', { name: 'Move fields into the Schema structure' });
  expect(within(move).getByRole('combobox')).toHaveValue('candidate/meeting');
  expect(mocks.push).not.toHaveBeenCalled();
  expect(mocks.apply).not.toHaveBeenCalled();
  expect(mocks.prepareContent).not.toHaveBeenCalled();
  expect(mocks.commit).not.toHaveBeenCalled();
});

it.each([
  'definition',
  'authorization',
  'impact',
])('says what to fix instead of preparing or committing when fresh %s checks fail', async (failure) => {
  mocks.query = 'workspace=workspace_branch%3Amain&candidate=provider';
  mocks.workspaces = [
    {
      id: 'workspace_branch:main',
      revision: 3,
      status: 'draft',
      targetBranch: 'main',
      title: 'Main',
    },
  ];
  mocks.data = {
    ...mocks.data,
    report: { valid: true, issues: [] },
    workspace: { id: 'workspace_branch:main', revision: 3, changes: [] },
  };
  mocks.livePreview.mockResolvedValue({
    ...mocks.data,
    ...(failure === 'definition' ? { report: { valid: false, issues: [] } } : {}),
    ...(failure === 'authorization' ? { adoption: { allowed: false } } : {}),
    ...(failure === 'impact' ? { impact: { status: 'blocked', items: [] } } : {}),
  });
  render(<SchemaStudioExperience projectId="p" />);
  fireEvent.click(saveAction());
  expect(
    await screen.findByRole('region', { name: '1 thing to fix before you save' })
  ).toBeVisible();
  expect(screen.getByText('Blocked')).toBeVisible();
  expect(mocks.push).not.toHaveBeenCalled();
  expect(mocks.apply).not.toHaveBeenCalled();
  expect(mocks.prepareContent).not.toHaveBeenCalled();
  expect(mocks.commit).not.toHaveBeenCalled();
});

it.each([
  'unchanged content',
  'content changes',
  'changed candidate',
  'failed review',
] as const)('saves a schema with %s as one commit', async (scenario) => {
  mocks.query = 'workspace=workspace_branch%3Amain&candidate=provider';
  mocks.workspaces = [
    {
      id: 'workspace_branch:main',
      revision: 3,
      status: 'draft',
      targetBranch: 'main',
      title: 'Main workspace',
    },
  ];
  mocks.data = {
    ...(mocks.data as object),
    sources: [],
    report: { valid: true, issues: [] },
    impact: {
      status: 'needs_input',
      canAdopt: true,
      canPublish: false,
      items: [],
      content: { source: 'empty', valid: true, ready: false, issues: [] },
    },
    workspace: {
      id: 'workspace_branch:main',
      revision: 3,
      binding: null,
      canBind: true,
      changes: [],
    },
  };
  if (scenario === 'content changes') {
    const read = mocks.contentPreview.getMockImplementation()!;
    mocks.contentPreview.mockImplementation(async (...args) => ({
      ...(await read(...args)),
      before: { x: 2 },
      after: { x: 3 },
    }));
  } else if (scenario === 'changed candidate') {
    mocks.livePreview.mockResolvedValue({
      ...(mocks.data as object),
      reviewHash: 'different-selection',
    });
  } else if (scenario === 'failed review') {
    mocks.commit.mockRejectedValueOnce(new Error('Snapshot unavailable.'));
  }
  render(<SchemaStudioExperience projectId="p" />);
  const adopt = screen.getByRole('button', { name: 'Save' });
  await waitFor(() => expect(adopt).toBeEnabled());
  expect(mocks.prepareContent).not.toHaveBeenCalled();
  fireEvent.click(adopt);
  if (scenario === 'changed candidate') {
    expect(await screen.findByText('The draft changed. Look at it and save again.')).toBeVisible();
    expect(mocks.prepareContent).not.toHaveBeenCalled();
    expect(mocks.commit).not.toHaveBeenCalled();
    return;
  }
  if (scenario === 'content changes') {
    const migration = await screen.findByRole('region', { name: 'Update your content' });
    const next = within(migration).getByRole('button', { name: 'Save' });
    expect(next).toHaveAccessibleDescription('The schema and these values become one commit.');
    await waitFor(() => expect(next).toBeEnabled());
    expect(mocks.prepareContent).not.toHaveBeenCalled();
    expect(mocks.commit).not.toHaveBeenCalled();
    fireEvent.click(next);
  }
  await waitFor(() =>
    expect(mocks.prepareContent).toHaveBeenCalledWith(
      'workspace_branch:main',
      expect.objectContaining({
        ifRevision: 3,
        commands: [],
        previewHash: 'checked',
      })
    )
  );
  if (scenario === 'failed review') {
    expect(await screen.findByText('Snapshot unavailable.')).toBeVisible();
    expect(mocks.commit).toHaveBeenCalledTimes(1);
    expect(mocks.replace).not.toHaveBeenCalledWith(expect.stringContaining('schemaMode=read'));
    return;
  }
  await expectOneCommit();
  expect(mocks.prepareContent).toHaveBeenCalledTimes(1);
  expect(mocks.apply).not.toHaveBeenCalled();
  expect(mocks.commit).toHaveBeenLastCalledWith(
    expect.objectContaining({ workspaceRevision: 4, compositionRevision: 2 }),
    expect.any(String)
  );
});

it('opens public publication from the checked saved candidate without applying or navigating the Workspace', async () => {
  mocks.query = 'workspace=workspace_branch%3Amain&candidate=provider';
  mocks.workspaces = [
    {
      id: 'workspace_branch:main',
      revision: 3,
      status: 'draft',
      targetBranch: 'main',
      title: 'Main workspace',
    },
  ];
  mocks.schemaEditCandidate = {
    candidateId: 'saved-local',
    revision: 3,
    baseSources: boundWorkspace().schemaBindings[0]!.studioSources!,
    localContribution: { nodes: {} },
    origin: { channel: 'studio' },
  };
  mocks.data = {
    samples: [],
    schema: { nodes: {} },
    schemaHash: `sha256:${'a'.repeat(64)}`,
    reviewHash: `sha256:${'b'.repeat(64)}`,
    renderPlan: [],
    origins: {},
    sources: [],
    modules: [],
    report: { valid: true, issues: [] },
    impact: {
      status: 'safe',
      canAdopt: true,
      canPublish: true,
      items: [],
      content: { source: 'candidate_fields', valid: true, ready: true, issues: [] },
    },
    adoption: { allowed: true },
    workspace: { id: 'workspace_branch:main', revision: 3, changes: [] },
    freshness: { candidateId: 'saved-local', candidateRevision: 3 },
  };
  render(<SchemaStudioExperience projectId="p" />);
  await waitFor(() => expect(saveAction()).toBeEnabled());
  closeSources();
  fireEvent.keyDown(screen.getByRole('button', { name: 'More schema actions' }), { key: 'Enter' });
  fireEvent.click(screen.getByRole('menuitem', { name: 'Publish to public catalog…' }));
  expect(
    await screen.findByRole('dialog', { name: 'Publish schema to public catalog' })
  ).toBeVisible();
  expect(screen.getByRole('button', { name: 'Preview as visitor' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Publish publicly' })).toBeDisabled();
  expect(mocks.apply).not.toHaveBeenCalled();
  expect(mocks.publish).not.toHaveBeenCalled();
  expect(mocks.push).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

it('keeps the draft setup action out of the read-only Studio', async () => {
  mocks.branches = ['main'];
  render(<SchemaStudioExperience projectId="p" canEdit={false} />);
  expect(screen.getByText('Edit access required')).toBeVisible();
  expect(screen.queryByText('Edit schema')).toBeNull();
  expect(mocks.saveDraft).not.toHaveBeenCalled();
});

it('creates only the selected Draft after an explicit start action', async () => {
  mocks.branches = ['main'];
  mocks.refresh.mockResolvedValue(undefined);
  render(<SchemaStudioExperience projectId="p" />);
  expect(screen.getByRole('button', { name: /current branch main/ })).toBeInTheDocument();
  expect(screen.getByText('No draft yet')).toBeVisible();
  expect(screen.queryByText('Select a saved Workspace to edit its Schema.')).toBeNull();
  expect(mocks.saveDraft).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Edit schema' }));
  await waitFor(() => expect(mocks.saveDraft).toHaveBeenCalled());
  expect(mocks.saveDraft).toHaveBeenCalledWith(
    'p',
    'workspace_branch:main',
    expect.objectContaining({ targetBranch: 'main', title: 'Main workspace', status: 'draft' })
  );
  expect(mocks.refresh).toHaveBeenCalled();
});

it.each([
  ['makes their own', undefined],
  ['finishes the one that was only named', { schemaBindings: [] }],
])('starts the draft of a second person with the schema of the branch: %s', async (_, stored) => {
  mocks.query = '';
  mocks.branches = ['main'];
  mocks.heads = { main: 'sha256:head' };
  mocks.userId = 'user_kim';
  mocks.refresh.mockResolvedValue(undefined);
  const id = 'workspace_branch:main:human:user_kim';
  const draft = { id, projectId: 'p', targetBranch: 'main', status: 'draft', revision: 1 };
  mocks.saveDraft.mockResolvedValue({ workspace: draft });
  if (stored) mocks.workspaces = [{ ...draft, ...stored }];
  render(<SchemaStudioExperience projectId="p" />);
  expect(screen.queryByText('No schema yet')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Edit schema' }));
  await waitFor(() =>
    expect(mocks.initialize).toHaveBeenCalledWith(
      'p',
      id,
      expect.objectContaining({
        expected_workspace_revision: 1,
        expected_ref_head: 'sha256:head',
      })
    )
  );
  if (stored) expect(mocks.saveDraft).not.toHaveBeenCalled();
  else expect(mocks.saveDraft).toHaveBeenCalledWith('p', id, expect.anything());
});

it('gives a draft that was only named its schema when a Schema is added to it', async () => {
  mocks.query = 'candidate=provider';
  mocks.branches = ['main'];
  mocks.heads = { main: 'sha256:head' };
  mocks.refresh.mockResolvedValue(undefined);
  mocks.workspaces = [
    {
      id: 'named',
      projectId: 'p',
      targetBranch: 'main',
      status: 'draft',
      revision: 1,
      schemaBindings: [],
    } as never,
  ];
  // The branches can arrive before the page knows that this person may edit.
  const page = render(<SchemaStudioExperience projectId="p" canEdit={false} />);
  expect(mocks.initialize).not.toHaveBeenCalled();
  page.rerender(<SchemaStudioExperience projectId="p" canEdit />);
  await waitFor(() => expect(mocks.initialize).toHaveBeenCalledTimes(1));
  expect(mocks.initialize).toHaveBeenCalledWith('p', 'named', expect.anything());
  expect(mocks.saveDraft).not.toHaveBeenCalled();
});

it('edits Schema fields in the default Data view and saves through the existing candidate API', async () => {
  mocks.workspaces = [
    {
      id: 'workspace_branch:main',
      revision: 1,
      status: 'draft',
      targetBranch: 'main',
      title: 'Main workspace',
    },
  ];
  mocks.data = {
    ...(mocks.data as object),
    schema: {
      yschema: '0.1',
      name: 'checklist',
      strict: true,
      nodes: { checklist: { slots: { title: { type: 'string', maxLength: 50 } } } },
    },
  };
  render(<SchemaStudioExperience projectId="p" />);
  expect(screen.queryByRole('tablist', { name: 'Studio view' })).not.toBeInTheDocument();
  fireEvent.click(control('Required checklist/title'));
  expect(screen.getByRole('button', { name: /Switch branches\/tags/ })).toBeEnabled();
  expect(saveAction()).toBeEnabled();
  openSources();
  expect(
    screen.queryByRole('checkbox', { name: 'Select Shared foundation 1.0' })
  ).not.toBeInTheDocument();
  openYaml();
  fireEvent.click(
    within(screen.getByRole('dialog', { name: 'Schema YAML editor' })).getByRole('button', {
      name: 'Close',
    })
  );
  expect(screen.getByRole('tree', { name: 'Schema fields' })).toBeVisible();
  expect(control('Required checklist/title')).toBeChecked();
  fireEvent.click(saveAction());
  await waitFor(() =>
    expect(mocks.saveSchemaEdit).toHaveBeenCalledWith(
      expect.objectContaining({
        candidateIds: ['provider'],
        workspaceId: 'workspace_branch:main',
        ifRevision: 0,
        baseSchemaHash: 'definition-hash',
        localContribution: {},
        schemaDefinition: {
          yschema: '0.1',
          name: 'checklist',
          strict: true,
          nodes: {
            checklist: {
              slots: { title: { type: 'string', maxLength: 50 } },
              requiredSlots: ['title'],
            },
          },
        },
      })
    )
  );
  expect(mocks.apply).not.toHaveBeenCalled();
});

it('does not replace an unsaved Data edit when another candidate revision arrives', async () => {
  mocks.workspaces = [
    {
      id: 'workspace_branch:main',
      revision: 1,
      status: 'draft',
      targetBranch: 'main',
      title: 'Main workspace',
    },
  ];
  mocks.data = {
    ...(mocks.data as object),
    schema: { yschema: '0.1', nodes: { checklist: { slots: { title: { type: 'string' } } } } },
  };
  const { rerender } = render(<SchemaStudioExperience projectId="p" />);
  fireEvent.change(control('Type checklist/title'), { target: { value: 'number' } });
  mocks.schemaEditCandidate = {
    candidateId: 'remote',
    revision: 2,
    localContribution: {},
    origin: { channel: 'assistant' },
  };
  rerender(<SchemaStudioExperience projectId="p" />);
  expect(control('Type checklist/title')).toHaveValue('number');
  expect(
    screen.getByText('This draft changed somewhere else. Your edits are still here.')
  ).toBeVisible();
  expect(
    screen.queryByRole('complementary', { name: 'Schema changed elsewhere' })
  ).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Save again' })).not.toBeInTheDocument();
  expect(mocks.saveSchemaEdit).not.toHaveBeenCalled();
});

it('waits for the saved candidate preview instead of initializing Data from its base', async () => {
  mocks.workspaces = [
    { id: 'saved', revision: 2, status: 'draft', targetBranch: 'main', title: 'Saved' },
  ];
  mocks.query = 'workspace=saved&candidate=provider';
  mocks.schemaEditCandidate = {
    candidateId: 'saved-edit',
    revision: 2,
    localContribution: {},
    origin: { channel: 'studio' },
  };
  const base = {
    ...(mocks.data as object),
    schema: { yschema: '0.1', nodes: { base: { slots: { title: { type: 'string' } } } } },
  };
  mocks.previewResult = (input) =>
    (input as { schemaEditCandidate?: unknown }).schemaEditCandidate ? undefined : base;
  const view = render(<SchemaStudioExperience projectId="p" />);
  expect(screen.queryByLabelText('Type base/title')).not.toBeInTheDocument();
  expect(screen.getByText('Loading Schema definition…')).toBeVisible();
  mocks.previewResult = (input) =>
    (input as { schemaEditCandidate?: unknown }).schemaEditCandidate
      ? {
          ...base,
          schema: { yschema: '0.1', nodes: { saved: { slots: { title: { type: 'number' } } } } },
        }
      : base;
  view.rerender(<SchemaStudioExperience projectId="p" />);
  await waitFor(() => expect(control('Type saved/title')).toHaveValue('number'));
  expect(screen.queryByLabelText('Type base/title')).not.toBeInTheDocument();
});

it.each([
  false,
  true,
])('opens explicit composition without discarding the saved candidate (missing source: %s)', async (missing) => {
  mocks.workspaces = [
    { id: 'saved', revision: 2, status: 'draft', targetBranch: 'main', title: 'Saved' },
  ];
  mocks.query = 'workspace=saved&candidate=provider';
  mocks.schemaEditCandidate = {
    candidateId: 'saved-edit',
    revision: 2,
    localContribution: {},
    origin: { channel: 'studio' },
    ...(missing
      ? {
          baseSources: [
            {
              projectId: null,
              artifactVersionId: 'missing-v1',
              canonicalName: 'team/missing',
              version: '1.0',
              hash: 'sha256:missing',
            },
          ],
        }
      : {}),
  };
  mocks.data = {
    ...(mocks.data as object),
    modules: [],
    schema: { yschema: '0.1', nodes: { chosen: { slots: { title: { type: 'string' } } } } },
  };
  render(<SchemaStudioExperience projectId="p" />);
  if (missing) {
    expect(
      screen.getByRole('complementary', { name: 'The schema did not load. Your work is safe.' })
    ).toHaveTextContent('team/missing @ 1.0');
    expect(screen.getByRole('button', { name: 'Restore pinned sources' })).toBeVisible();
    expect(screen.queryByText('Loading Schema definition…')).not.toBeInTheDocument();
  } else {
    await waitFor(() => expect(control('Type chosen/title')).toBeVisible());
  }
  openSources();
  expect(
    screen.queryByRole('checkbox', { name: 'Select Shared foundation 1.0' })
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Combine selected…' }));
  expect(screen.getByRole('dialog', { name: 'Schema sources' })).toBeVisible();
  expect(mocks.saveSchemaEdit).not.toHaveBeenCalled();
  expect(mocks.schemaEditCandidate?.candidateId).toBe('saved-edit');
  fireEvent.click(
    within(screen.getByRole('dialog', { name: 'Schema sources' })).getByRole('button', {
      name: 'Back',
    })
  );
  closeSources();
  if (missing)
    expect(
      screen.getByRole('complementary', { name: 'The schema did not load. Your work is safe.' })
    ).toHaveTextContent('team/missing @ 1.0');
  else expect(control('Type chosen/title')).toBeVisible();
});

it('offers no save without a draft', () => {
  render(<SchemaStudioExperience projectId="p" />);
  expect(screen.queryByRole('form', { name: 'Save changes' })).not.toBeInTheDocument();
  expect(mocks.apply).not.toHaveBeenCalled();
  expect(mocks.push).not.toHaveBeenCalled();
});

it('uses the resolved branch target in outbound links without expanding the Studio URL', () => {
  mocks.query =
    'branch=feature&returnTo=%2Fexplore%3FcatalogName%3Dteam%252Fbase%26workspace%3Dold%26branch%3Dmain';
  mocks.workspaces = [
    boundWorkspace(),
    { ...boundWorkspace(), id: 'feature-draft', title: 'Feature', targetBranch: 'feature' },
  ];
  render(<SchemaStudioExperience projectId="p" />);
  expect(screen.getByRole('button', { name: /current branch feature/ })).toBeVisible();
  expect(mocks.replace).not.toHaveBeenCalled();
  const back = screen.getByRole('link', { name: 'Back to source' });
  const url = new URL(back.getAttribute('href')!, 'http://local');
  expect(url.searchParams.get('workspace')).toBe('feature-draft');
  expect(url.searchParams.get('branch')).toBe('feature');
  openSources();
  expect(screen.getByRole('button', { name: 'Add source…' })).toBeVisible();
  closeSources();
});

it('opens an exact saved branch Workspace while branch options and unused sources are loading', async () => {
  mocks.query = 'branch=main';
  mocks.workspaces = [{ ...boundWorkspace(), schemaBindings: [] }];
  mocks.branchesLoading = true;
  mocks.candidatesLoading = true;
  render(<SchemaStudioExperience projectId="p" />);

  expect(await screen.findByText('No schema yet')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Import schema' })).toHaveAttribute(
    'href',
    '/explore?type=schemas&studioTarget=p&branch=main&workspace=workspace_branch%3Amain&schemaTab=structure'
  );
  expect(screen.queryByText('Loading Schema definition…')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Switch branches\/tags/ })).toBeDisabled();
  openMore();
  expect(screen.getByRole('menuitem', { name: 'Schema library' })).toBeVisible();
  expect(screen.getByRole('menuitem', { name: 'Combine modules…' })).toBeVisible();
});

it('starts the default saved Workspace read while a known branch list is refreshing', async () => {
  const main = { ...boundWorkspace(), schemaBindings: [] };
  mocks.query = '';
  mocks.branches = ['main', 'feature'];
  mocks.branchesLoading = true;
  mocks.workspaces = [main, { ...main, id: 'feature-draft', targetBranch: 'feature' }];
  mocks.pendingSchemaLoading = true;
  const { rerender } = render(<SchemaStudioExperience projectId="p" />);

  expect(mocks.readPendingSchema).toHaveBeenCalledWith(
    'p',
    main.id,
    main.revision,
    false,
    undefined
  );
  expect(screen.getByText('Loading Schema definition…')).toBeVisible();

  mocks.pendingSchemaLoading = false;
  rerender(<SchemaStudioExperience projectId="p" />);
  expect(await screen.findByText('No schema yet')).toBeVisible();
  expect(screen.getByRole('button', { name: /Switch branches\/tags/ })).toBeDisabled();
  expect(mocks.saveDraft).not.toHaveBeenCalled();

  mocks.branches = ['feature', 'main'];
  mocks.branchesLoading = false;
  rerender(<SchemaStudioExperience projectId="p" />);
  expect(screen.getByRole('button', { name: /current branch main/ })).toBeVisible();
  expect(mocks.readPendingSchema.mock.calls.some(([, id]) => id === 'feature-draft')).toBe(false);
});

it.each([
  'empty inventory',
  'missing saved default',
  'failed inventory',
] as const)('waits for the branch list before selecting a default when there is %s', (state) => {
  const feature = { ...boundWorkspace(), id: 'feature-draft', targetBranch: 'feature' };
  mocks.query = '';
  mocks.branches = state === 'empty inventory' ? [] : ['main', 'feature'];
  mocks.branchesLoading = true;
  mocks.branchesError = state === 'failed inventory' ? 'Offline' : null;
  mocks.workspaces = state === 'missing saved default' ? [feature] : [boundWorkspace(), feature];
  render(<SchemaStudioExperience projectId="p" />);

  expect(mocks.readPendingSchema).toHaveBeenCalledWith('p', '', undefined, false, undefined);
  expect(mocks.readPendingSchema.mock.calls.every(([, workspaceId]) => workspaceId === '')).toBe(
    true
  );
  expect(mocks.saveDraft).not.toHaveBeenCalled();
});

it('removes the old Studio view flag without changing the explicit Workspace', () => {
  mocks.query = 'branch=main&schemaView=studio&workspace=workspace_branch%3Amain';
  mocks.branches = ['main'];
  mocks.workspaces = [boundWorkspace()];
  render(<SchemaStudioExperience projectId="p" />);
  expect(screen.getByRole('button', { name: /current branch main/ })).toBeVisible();
  expect(mocks.replace).toHaveBeenCalledExactlyOnceWith(
    '/team/project/schemas?branch=main&workspace=workspace_branch%3Amain',
    { scroll: false }
  );
});

it('keeps the short Studio entry and local edits when a refresh makes another Workspace the default', async () => {
  const main = boundWorkspace();
  const feature = { ...main, id: 'feature-draft', title: 'Feature', targetBranch: 'feature' };
  mocks.query = '';
  mocks.branches = ['main', 'feature'];
  mocks.workspaces = [main, feature];
  mocks.data = {
    ...(mocks.data as object),
    schema: { yschema: '0.1', nodes: { checklist: { slots: { title: { type: 'string' } } } } },
  };
  const { rerender } = render(<SchemaStudioExperience projectId="p" />);
  const required = () => control('Required checklist/title');
  fireEvent.click(required());
  expect(required()).toBeChecked();

  mocks.workspaces = [{ ...main, status: 'committed' }, feature];
  rerender(<SchemaStudioExperience projectId="p" />);
  expect(screen.getByRole('button', { name: /current branch main/ })).toBeVisible();
  expect(screen.getByText(/This Workspace is committed/)).toBeVisible();
  expect(required()).toBeChecked();
  expect(mocks.replace).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: /Switch branches\/tags/ }));
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'feature' }));
  expect(screen.getByRole('dialog')).toHaveTextContent('Save schema draft before leaving?');
  expect(mocks.push).not.toHaveBeenCalled();
  expect(mocks.saveSchemaEdit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Discard & continue' }));
  await waitFor(() =>
    expect(mocks.push).toHaveBeenCalledWith(
      '/team/project/branches/feature/schemas?workspace=feature-draft',
      {
        scroll: false,
      }
    )
  );
});

it('preserves an explicit Studio target when the main Workspace is not the default', () => {
  mocks.query = 'branch=main&schemaView=studio&workspace=workspace_branch%3Amain';
  mocks.branches = ['main', 'feature'];
  mocks.workspaces = [
    { ...boundWorkspace(), status: 'committed' },
    { ...boundWorkspace(), id: 'feature-draft', targetBranch: 'feature' },
  ];
  render(<SchemaStudioExperience projectId="p" />);
  expect(mocks.replace).toHaveBeenCalledExactlyOnceWith(
    '/team/project/schemas?branch=main&workspace=workspace_branch%3Amain',
    { scroll: false }
  );
});

it('protects unsaved edits before switching branches', async () => {
  mocks.query = 'workspace=workspace_branch%3Amain&branch=main&candidate=provider';
  mocks.workspaces = [
    boundWorkspace(),
    { ...boundWorkspace(), id: 'feature-draft', title: 'Feature', targetBranch: 'feature' },
  ];
  mocks.data = {
    ...(mocks.data as object),
    schema: { yschema: '0.1', nodes: { checklist: { slots: { title: { type: 'string' } } } } },
  };
  render(<SchemaStudioExperience projectId="p" />);
  fireEvent.click(control('Required checklist/title'));
  fireEvent.click(screen.getByRole('button', { name: /Switch branches\/tags/ }));
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'feature' }));
  expect(screen.getByRole('dialog')).toHaveTextContent('Save schema draft before leaving?');
  expect(mocks.push).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Discard & continue' }));
  await waitFor(() =>
    expect(mocks.push).toHaveBeenCalledWith(
      '/team/project/branches/feature/schemas?workspace=feature-draft',
      { scroll: false }
    )
  );
  expect(mocks.saveSchemaEdit).not.toHaveBeenCalled();
});

function openSources() {
  if (screen.queryByRole('dialog', { name: 'Schema sources' })) return;
  const trigger = menuItem('Combine modules…');
  if (trigger.getAttribute('aria-expanded') !== 'true') fireEvent.click(trigger);
}
function closeSources() {
  const dialog = screen.queryByRole('dialog', { name: 'Schema sources' });
  if (dialog) fireEvent.click(within(dialog).getByRole('button', { name: 'Close', exact: true }));
}
function yamlAction() {
  if (!screen.queryByRole('menuitem', { name: 'Edit as YAML' })) {
    fireEvent.keyDown(screen.getByRole('button', { name: 'More schema actions' }), {
      key: 'Enter',
    });
  }
  return screen.getByRole('menuitem', { name: 'Edit as YAML' });
}
function openYaml() {
  if (screen.queryByRole('dialog', { name: 'Schema YAML editor' })) return;
  closeSources();
  fireEvent.click(yamlAction());
}

it('keeps sources beside the fields and opens YAML directly without nested panels', () => {
  mocks.workspaces = [boundWorkspace()];
  render(<SchemaStudioExperience projectId="p" />);
  const modules = screen.getByRole('button', { name: /^Modules · / });
  expect(modules).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(modules);
  expect(screen.getByRole('complementary', { name: 'Available Schema sources' })).toBeVisible();
  openSources();
  closeSources();
  expect(screen.getByRole('complementary', { name: 'Available Schema sources' })).toBeVisible();
  expect(screen.queryByText('Draft Schema: team/base · 1.0')).not.toBeInTheDocument();
  fireEvent.keyDown(screen.getByRole('button', { name: 'More schema actions' }), { key: 'Enter' });
  expect(
    screen.queryByRole('menuitemcheckbox', { name: 'Schema sources' })
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('menuitem', { name: 'Discard unsaved changes' })
  ).not.toBeInTheDocument();
  expect(screen.getByRole('menuitem', { name: 'Edit as YAML' })).toBeVisible();
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  fireEvent.click(yamlAction());
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  expect(screen.getByLabelText('Schema definition YAML editor')).toBeVisible();
  expect(screen.queryByText('Definition details')).not.toBeInTheDocument();
  expect(screen.queryByText('Advanced editing')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Done' })).toBeVisible();
  expect(mocks.saveSchemaEdit).not.toHaveBeenCalled();
  expect(mocks.apply).not.toHaveBeenCalled();
});

it('downloads the candidate as YAML without applying it', () => {
  mocks.workspaces = [boundWorkspace()];
  const createObjectURL = vi.fn((_blob: Blob) => 'blob:schema');
  const revokeObjectURL = vi.fn();
  let downloadedName = '';
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement
  ) {
    downloadedName = this.download;
  });
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = createObjectURL;
      static revokeObjectURL = revokeObjectURL;
    }
  );
  try {
    render(<SchemaStudioExperience projectId="p" />);
    openYaml();
    fireEvent.click(screen.getByRole('button', { name: 'Download YAML' }));
    expect(createObjectURL.mock.calls[0][0]).toBeInstanceOf(Blob);
    expect(createObjectURL.mock.calls[0][0].type).toBe('application/yaml');
    expect(downloadedName).toBe('schema-studio-definition.yaml');
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:schema');
    expect(mocks.apply).not.toHaveBeenCalled();
  } finally {
    click.mockRestore();
    vi.unstubAllGlobals();
  }
});

async function expectBoundSnapshot() {
  await waitFor(() =>
    expect(mocks.previewInputs).toContainEqual({
      candidateIds: [],
      workspaceId: 'workspace_branch:main',
    })
  );
  expect(
    screen.queryByText('Choose a Schema or Module in Sources to start editing.')
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('checkbox', { name: 'Select Shared foundation 1.0' })
  ).not.toBeInTheDocument();
}

it.each([
  false,
  true,
])('recovers an applied edit from the snapshot with truthful committed status: %s', async (committed) => {
  mocks.query = 'workspace=workspace_branch%3Amain';
  const workspace = boundWorkspace();
  workspace.schemaBindings = [
    { ...workspace.schemaBindings[0], schemaHash: 'snapshot-hash', studioSources: undefined },
  ];
  mocks.workspaces = [workspace];
  mocks.schemaEditCandidate = {
    candidateId: 'applied',
    revision: 2,
    localContribution: {},
    origin: { channel: 'studio' },
    baseSources: [
      {
        projectId: null,
        artifactVersionId: 'removed',
        canonicalName: 'team/removed',
        version: '1.0',
        hash: 'sha256:removed',
      },
    ],
    authoringDraft: {
      resultSchemaHash: 'snapshot-hash',
    } as StudioSchemaEditCandidate['authoringDraft'],
  };
  mocks.draftView = {
    netDiff: [],
    hasChanges: !committed,
    basis: { refHead: committed ? 'sha256:committed-head' : null },
  };
  mocks.data = {
    ...(mocks.data as object),
    schema: { yschema: '0.1', nodes: { item: { slots: { title: { type: 'number' } } } } },
  };
  render(<SchemaStudioExperience projectId="p" />);
  openSources();
  await expectBoundSnapshot();
  expect(schemaRow('item/title')).toHaveTextContent('Number');
  expect(screen.queryAllByText('Draft', { exact: true })).toHaveLength(committed ? 0 : 1);
  expect(screen.queryByText(/needs missing sources/)).not.toBeInTheDocument();
});

it('keeps a failed Review on the editor without navigating to Workspace', async () => {
  mocks.query = 'workspace=workspace_branch%3Amain';
  mocks.workspaces = [boundWorkspace()];
  mocks.data = {
    ...(mocks.data as object),
    report: { valid: true, issues: [] },
    workspace: { id: 'workspace_branch:main', revision: 2, changes: [] },
  };
  mocks.commit.mockRejectedValue(new Error('The branch moved. Review again.'));
  render(<SchemaStudioExperience projectId="p" />);
  fireEvent.click(saveAction());
  expect(
    await screen.findByRole('complementary', { name: 'That change was not made' })
  ).toHaveTextContent('The branch moved. Review again.');
  expect(mocks.push).not.toHaveBeenCalled();
});

it('shows a clean draft after the server says that nothing changed', async () => {
  mocks.query = 'workspace=workspace_branch%3Amain';
  mocks.workspaces = [boundWorkspace()];
  mocks.data = {
    ...mocks.data,
    report: { valid: true, issues: [] },
    workspace: { id: 'workspace_branch:main', revision: 2, binding: {}, changes: [] },
  };
  mocks.commit.mockRejectedValue(
    new Error('No changes to commit. Schema and content match the Base.')
  );
  mocks.draftRefresh.mockImplementation(async () => {
    mocks.draftView = {
      netDiff: [],
      hasChanges: false,
      basis: { refName: 'main', refHead: 'sha256:committed' },
      currentSchema: {
        status: 'bound',
        schemaHash: 'definition-hash',
        definition: {},
        bindings: [],
      },
    };
  });
  render(<SchemaStudioExperience projectId="p" />);
  fireEvent.click(saveAction());
  // The Draft goes once it is refreshed, and the bar has nothing more to save.
  await waitFor(() => expect(screen.queryByText('Draft', { exact: true })).not.toBeInTheDocument());
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: /^Sav(e|ing…)$/ })).not.toBeInTheDocument()
  );
  expect(screen.getByRole('button', { name: 'Undo last change' })).toBeDisabled();
  expect(mocks.commit).toHaveBeenCalledTimes(1);
});

it('prepares a changed source contract even when its field diff is empty', async () => {
  mocks.query = 'workspace=workspace_branch%3Amain';
  const workspace = boundWorkspace();
  workspace.schemaBindings[0].schemaHash = 'committed-hash';
  mocks.workspaces = [workspace];
  mocks.draftView = {
    netDiff: [],
    workspaceRevision: 2,
    compositionRevision: 1,
    hasChanges: false,
    basis: { refName: 'main', refHead: 'sha256:head' },
    currentSchema: { status: 'bound', schemaHash: 'committed-hash', definition: {}, bindings: [] },
  };
  mocks.schemaEditCandidate = {
    candidateId: 'new-source',
    revision: 1,
    localContribution: {},
    origin: { channel: 'studio' },
  };
  mocks.data = {
    ...mocks.data,
    schemaHash: 'new-source-hash',
    report: { valid: true, issues: [] },
    workspace: {
      id: workspace.id,
      revision: 2,
      binding: workspace.schemaBindings[0],
      changes: [],
      canBind: false,
    },
  };
  render(<SchemaStudioExperience projectId="p" />);
  const review = screen.getByRole('button', {
    name: 'Save',
    exact: true,
  });
  expect(review).toBeEnabled();
  fireEvent.click(review);
  await waitFor(() =>
    expect(mocks.contentPreview).toHaveBeenCalledWith(
      workspace.id,
      expect.objectContaining({
        target: expect.objectContaining({
          schemaEditCandidate: { candidateId: 'new-source', revision: 1 },
        }),
      })
    )
  );
  await waitFor(() => expect(mocks.commit).toHaveBeenCalled());
  expect(mocks.prepareContent).toHaveBeenCalledTimes(1);
});

it('starts blank and commits the empty definition', async () => {
  mocks.query = 'workspace=workspace_branch%3Amain';
  const workspace = boundWorkspace();
  workspace.schemaBindings = [];
  mocks.workspaces = [workspace];
  mocks.draftView = { netDiff: [], hasChanges: false, basis: { refHead: null } };
  mocks.data = {
    ...(mocks.data as object),
    report: { valid: true, issues: [] },
    modules: [],
    workspace: { id: workspace.id, revision: 2, binding: null, canBind: false, changes: [] },
  };
  mocks.previewResult = (input) =>
    (input as { workspaceId?: string }).workspaceId ? mocks.data : undefined;
  mocks.saveSchemaEdit.mockImplementation(async () => {
    mocks.schemaEditCandidate = {
      candidateId: 'blank-edit',
      revision: 1,
      baseSources: [],
      localContribution: {},
      origin: { channel: 'studio' },
    } as StudioSchemaEditCandidate;
    return { outcome: 'created', workspaceRevision: 2, candidate: mocks.schemaEditCandidate };
  });
  render(<SchemaStudioExperience projectId="p" />);
  expect(mocks.saveSchemaEdit).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole('button', { name: 'Create schema' }));
  await waitFor(() => expectSaveEnabled(true));
  expect(mocks.saveSchemaEdit).not.toHaveBeenCalled();
  fireEvent.click(saveAction());
  await expectOneCommit();
  expect(mocks.saveSchemaEdit).toHaveBeenCalledWith(
    expect.objectContaining({
      candidateIds: [],
      schemaDefinition: expect.objectContaining({ nodes: {} }),
      baseSchemaHash: 'definition-hash',
    })
  );
  expect(mocks.prepareContent).toHaveBeenCalledTimes(1);
});

it.each([
  false,
  true,
])('hides Ready for review while the editor has pending changes (invalid: %s)', (invalid) => {
  mocks.query = 'workspace=workspace_branch%3Amain';
  mocks.workspaces = [boundWorkspace()];
  mocks.data = {
    ...mocks.data,
    schema: { nodes: { task: { slots: { title: { type: 'string' } } } } },
    report: { valid: true, issues: [] },
    workspace: { id: 'workspace_branch:main', revision: 2, changes: [] },
  };
  mocks.reviewStatus.latest = {
    snapshot_id: 'current-review',
    schema_review: { draft: { status: 'bound', schemaHash: 'definition-hash' }, draftContent: {} },
    snapshot: {
      review: { precondition: { workspaceRevision: 2, refName: 'main', refHead: null } },
    },
  };
  render(<SchemaStudioExperience projectId="p" />);
  expect(screen.getByText('Ready', { exact: true })).toBeVisible();
  editSchemaRow('task/title');
  if (invalid) {
    fireEvent.change(screen.getByLabelText('Name task/title'), { target: { value: '1title' } });
  } else {
    fireEvent.change(screen.getByLabelText('Description for slot task/title'), {
      target: { value: 'Unsaved description' },
    });
  }
  expect(screen.queryByText('Ready', { exact: true })).not.toBeInTheDocument();
  expect(mocks.saveSchemaEdit).not.toHaveBeenCalled();
});

it('keeps rejected Review status visible while hiding Schema Review navigation', () => {
  mocks.query = 'workspace=workspace_branch%3Amain';
  mocks.workspaces = [boundWorkspace()];
  mocks.reviewStatus.latest = {
    snapshot_id: 'rejected-review',
    schema_review: { draft: { status: 'bound', schemaHash: 'definition-hash' }, draftContent: {} },
    snapshot: {
      review: { precondition: { workspaceRevision: 2, refName: 'main', refHead: null } },
      transition: {
        mode: 'transition',
        decision: { observation: 'supplied', outcome: 'rejected' },
      },
    },
  };
  render(<SchemaStudioExperience projectId="p" />);
  expect(screen.queryByText('Ready', { exact: true })).not.toBeInTheDocument();
  expectSaveEnabled(false);
  expect(screen.queryByRole('tab', { name: 'Review', exact: true })).not.toBeInTheDocument();
  expect(mocks.push).not.toHaveBeenCalled();
  expect(mocks.commit).not.toHaveBeenCalled();
  expect(mocks.saveSchemaEdit).not.toHaveBeenCalled();
});

it.each(['loading', 'error'])('saves nothing while the review status is %s', (status) => {
  mocks.query = 'workspace=workspace_branch%3Amain';
  mocks.workspaces = [boundWorkspace()];
  mocks.reviewStatus = {
    latest: null,
    loading: status === 'loading',
    error: status === 'error' ? 'Offline' : undefined,
  };
  render(<SchemaStudioExperience projectId="p" />);
  if (status === 'loading') expectSaveWaits();
  else expectSaveEnabled(false);
  expect(screen.queryByRole('tab', { name: 'Review', exact: true })).not.toBeInTheDocument();
  if (status === 'error') expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible();
});

it('does not treat a saved candidate reference as a pending net change', () => {
  mocks.query = 'workspace=workspace_branch%3Amain';
  mocks.workspaces = [boundWorkspace()];
  mocks.draftView = { netDiff: [], hasChanges: false, basis: { refName: 'main', refHead: null } };
  mocks.schemaEditCandidate = {
    candidateId: 'saved',
    revision: 1,
    localContribution: {},
    origin: { channel: 'studio' },
  };
  render(<SchemaStudioExperience projectId="p" />);
  expectSaveEnabled(false);
  expect(screen.queryByText('Draft', { exact: true })).not.toBeInTheDocument();
});

it.each([
  false,
  true,
])('updates the editor baseline after Commit without losing unsaved edits: %s', async (dirty) => {
  mocks.query = 'workspace=workspace_branch%3Amain';
  const workspace = { ...boundWorkspace(), baseCommitHash: 'sha256:before' };
  workspace.schemaBindings[0].schemaHash = 'definition-hash';
  mocks.workspaces = [workspace];
  const schema = { nodes: { task: { slots: { title: { type: 'string' } } } } };
  mocks.draftView = {
    netDiff: [],
    hasChanges: false,
    basis: { refName: 'main', refHead: 'sha256:before' },
    currentSchema: {
      status: 'bound',
      schemaHash: 'definition-hash',
      definition: schema,
      bindings: [],
    },
  };
  mocks.data = {
    ...mocks.data,
    schema,
    report: { valid: true, issues: [] },
    workspace: { id: workspace.id, revision: 2, binding: workspace.schemaBindings[0], changes: [] },
  };
  const view = render(<SchemaStudioExperience projectId="p" />);
  fireEvent.change(control('Type task/title'), { target: { value: 'number' } });
  if (!dirty) fireEvent.change(control('Type task/title'), { target: { value: 'string' } });
  expect(screen.getByRole('button', { name: 'Undo last change' })).toBeEnabled();
  const nextSchema = { nodes: { task: { slots: { title: { type: 'boolean' } } } } };
  mocks.workspaces = [
    {
      ...workspace,
      revision: 3,
      baseCommitHash: 'sha256:after',
      schemaBindings: [{ ...workspace.schemaBindings[0], schemaHash: 'next-hash' }],
    },
  ];
  mocks.draftView = {
    netDiff: [],
    hasChanges: false,
    basis: { refName: 'main', refHead: 'sha256:after' },
    currentSchema: {
      status: 'bound',
      schemaHash: 'next-hash',
      definition: nextSchema,
      bindings: [],
    },
  };
  mocks.data = {
    ...mocks.data,
    schema: nextSchema,
    schemaHash: 'next-hash',
    workspace: {
      id: workspace.id,
      revision: 3,
      binding: mocks.workspaces[0].schemaBindings![0],
      changes: [],
    },
  };
  view.rerender(<SchemaStudioExperience projectId="p" />);
  await waitFor(() => expect(control('Type task/title')).toHaveValue(dirty ? 'number' : 'boolean'));
  if (dirty) expect(screen.queryByRole('button', { name: 'Save again' })).not.toBeInTheDocument();
  else expectSaveEnabled(false);
  expectSaveEnabled(false);
  if (dirty) {
    expect(
      screen.getByText('This draft changed somewhere else. Your edits are still here.')
    ).toBeVisible();
    expect(
      screen.queryByRole('complementary', { name: 'Schema changed elsewhere' })
    ).not.toBeInTheDocument();
  } else expect(screen.getByRole('button', { name: 'Undo last change' })).toBeDisabled();
  expect(mocks.saveSchemaEdit).not.toHaveBeenCalled();
});

it.each([
  'loading',
  'error',
])('waits for the saved edit before saving when recovery is %s', (status) => {
  mocks.query = 'workspace=workspace_branch%3Amain';
  mocks.workspaces = [boundWorkspace()];
  mocks.schemaEditLoading = status === 'loading';
  mocks.schemaEditError = status === 'error' ? 'Candidate unavailable' : undefined;
  render(<SchemaStudioExperience projectId="p" />);
  expectSaveEnabled(false);
  expect(mocks.commit).not.toHaveBeenCalled();
});

it('shows a retry for unknown Draft changes instead of reporting a clean Draft', () => {
  mocks.query = 'workspace=workspace_branch%3Amain';
  mocks.workspaces = [boundWorkspace()];
  mocks.draftView = undefined;
  mocks.draftError = 'Offline';
  render(<SchemaStudioExperience projectId="p" />);
  expectSaveEnabled(false);
  expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible();
  expect(screen.queryByText('No changes to review')).not.toBeInTheDocument();
});

it('groups editing tools separately from next steps and opens global rules from More', async () => {
  mocks.query = 'workspace=workspace_branch%3Amain';
  mocks.workspaces = [boundWorkspace()];
  mocks.data = {
    ...mocks.data,
    schema: { nodes: { task: { slots: { title: { type: 'string' } } } } },
    report: { valid: true, issues: [] },
    workspace: { id: 'workspace_branch:main', revision: 2, changes: [] },
  };
  render(<SchemaStudioExperience projectId="p" />);
  const undo = screen.getByRole('button', { name: 'Undo last change' });
  expect(undo).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Save draft' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Save' })).toBeVisible();
  expect(screen.getAllByRole('button', { name: 'Undo last change' })).toHaveLength(1);
  expect(screen.queryByRole('button', { name: 'Relationships & rules…' })).not.toBeInTheDocument();
  editSchemaRow('task/title');
  fireEvent.change(screen.getByLabelText('Description for slot task/title'), {
    target: { value: 'Edited title' },
  });
  expect(undo).toBeEnabled();
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Rules' }), { button: 0, ctrlKey: false });
  expect(screen.getByRole('region', { name: 'Shared rules' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Add rule' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Properties', exact: true })).not.toBeInTheDocument();
  fireEvent.click(undo);
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Fields' }), {
    button: 0,
    ctrlKey: false,
  });
  editSchemaRow('task/title');
  expect(screen.getByLabelText('Description for slot task/title')).toHaveValue('');
  expect(mocks.saveSchemaEdit).not.toHaveBeenCalled();
  expect(mocks.apply).not.toHaveBeenCalled();
});

it.each([
  false,
  true,
])('keeps discard available in More and restores saved content (invalid input: %s)', async (invalid) => {
  mocks.query = 'workspace=workspace_branch%3Amain';
  mocks.workspaces = [boundWorkspace()];
  mocks.data = {
    ...mocks.data,
    schema: { nodes: { task: { slots: { title: { type: 'string' } } } } },
    report: { valid: true, issues: [] },
    workspace: { id: 'workspace_branch:main', revision: 2, changes: [] },
  };
  render(<SchemaStudioExperience projectId="p" />);
  editSchemaRow('task/title');
  fireEvent.change(screen.getByLabelText('Description for slot task/title'), {
    target: { value: 'Unsaved description' },
  });
  fireEvent.change(control('Type task/title'), { target: { value: 'number' } });
  fireEvent.click(screen.getByRole('button', { name: 'Undo last change' }));
  expect(control('Type task/title')).toHaveValue('string');
  expect(screen.getByLabelText('Description for slot task/title')).toHaveValue(
    'Unsaved description'
  );
  if (invalid) {
    fireEvent.change(screen.getByLabelText('Add rule'), { target: { value: 'maxLength' } });
    fireEvent.change(screen.getByLabelText('Most characters for slot task/title'), {
      target: { value: 'many' },
    });
  }
  if (invalid) expect(screen.getByRole('button', { name: 'Undo last change' })).toBeDisabled();
  fireEvent.keyDown(screen.getByRole('button', { name: 'More schema actions' }), { key: 'Enter' });
  expect(screen.getByRole('menuitem', { name: 'Discard unsaved changes' })).not.toHaveAttribute(
    'aria-disabled',
    'true'
  );
  fireEvent.click(screen.getByRole('menuitem', { name: 'Discard unsaved changes' }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Undo last change' })).toBeDisabled()
  );
  editSchemaRow('task/title');
  expect(screen.getByLabelText('Description for slot task/title')).toHaveValue('');
  expect(screen.queryByLabelText('Most characters for slot task/title')).not.toBeInTheDocument();
  expect(mocks.saveSchemaEdit).not.toHaveBeenCalled();
  expect(mocks.apply).not.toHaveBeenCalled();
});

function setupSavedDraftDiscard(contentChanged = false) {
  mocks.query = 'workspace=workspace_branch%3Amain';
  const workspace = boundWorkspace();
  workspace.schemaBindings[0].schemaHash = 'bound-hash';
  mocks.workspaces = [workspace];
  const schema = {
    yschema: '0.1',
    name: 'bound',
    nodes: { task: { slots: { title: { type: 'boolean' } } } },
  };
  const bound = {
    ...(mocks.data as object),
    schema,
    schemaHash: 'bound-hash',
    report: { valid: true, issues: [] },
    workspace: { id: workspace.id, revision: 2, binding: workspace.schemaBindings[0], changes: [] },
  };
  mocks.draftView = {
    netDiff: [],
    workspaceRevision: 2,
    hasChanges: contentChanged,
    basis: { refName: 'main', refHead: 'committed' },
    currentSchema: { status: 'bound', schemaHash: 'bound-hash', definition: schema, bindings: [] },
  };
  mocks.schemaEditCandidate = {
    candidateId: 'saved-combination',
    revision: 13,
    localContribution: {},
    origin: { channel: 'studio' },
    baseSources: workspace.schemaBindings[0]
      .studioSources as StudioSchemaEditCandidate['baseSources'],
    authoringDraft: {
      base: { kind: 'composition', schemaHash: 'source-hash' },
      resultSchemaHash: 'saved-hash',
    } as StudioSchemaEditCandidate['authoringDraft'],
  };
  const saved = {
    ...bound,
    schema: { ...schema, nodes: { task: { slots: { title: { type: 'string' } } } } },
    schemaHash: 'saved-hash',
  };
  mocks.previewResult = (input) => {
    const request = input as {
      schemaEditCandidate?: unknown;
      schemaDefinition?: unknown;
      candidateIds: string[];
    };
    return request.schemaDefinition
      ? { ...saved, schema: request.schemaDefinition }
      : request.schemaEditCandidate || request.candidateIds.length
        ? saved
        : bound;
  };
  mocks.livePreview.mockResolvedValue(bound);
  mocks.saveSchemaEdit.mockImplementation(async () => {
    mocks.schemaEditCandidate = {
      ...mocks.schemaEditCandidate!,
      revision: 14,
      authoringDraft: {
        base: { kind: 'composition', schemaHash: 'bound-hash' },
        resultSchemaHash: 'bound-hash',
      } as StudioSchemaEditCandidate['authoringDraft'],
    };
    return { outcome: 'updated', candidate: mocks.schemaEditCandidate };
  });
  return { bound, ...render(<SchemaStudioExperience projectId="p" />) };
}

function openSavedDraftDiscard() {
  fireEvent.keyDown(screen.getByRole('button', { name: 'More schema actions' }), { key: 'Enter' });
  fireEvent.click(screen.getByRole('menuitem', { name: 'Discard all schema changes…' }));
  return screen.getByRole('dialog', { name: 'Discard all schema changes?' });
}

it('allows abandoning a saved source combination even without local undo history', () => {
  setupSavedDraftDiscard();
  // What an earlier visit left in the draft can be saved as it is.
  expectSaveEnabled(true);
  expect(screen.getByRole('button', { name: 'Undo last change' })).toBeDisabled();
  fireEvent.keyDown(screen.getByRole('button', { name: 'More schema actions' }), { key: 'Enter' });
  expect(
    screen.queryByRole('menuitem', { name: 'Discard unsaved changes' })
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Discard all schema changes…' }));
  fireEvent.click(screen.getByRole('button', { name: 'Keep changes' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(control('Type task/title')).toHaveValue('string');
  expect(mocks.saveSchemaEdit).not.toHaveBeenCalled();
});

it.each([
  false,
  true,
])('restores the exact bound schema and retains content review state: %s', async (contentChanged) => {
  const { bound } = setupSavedDraftDiscard(contentChanged);
  fireEvent.change(control('Type task/title'), { target: { value: 'number' } });
  openSavedDraftDiscard();
  fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(mocks.livePreview).toHaveBeenCalledWith({
    workspaceId: 'workspace_branch:main',
    candidateIds: [],
  });
  expect(mocks.saveSchemaEdit).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      workspaceId: 'workspace_branch:main',
      candidateIds: [],
      ifRevision: 13,
      baseSchemaHash: 'bound-hash',
      schemaDefinition: bound.schema,
      localContribution: {},
      sourceMappings: [],
      rebase: true,
    })
  );
  expect(control('Type task/title')).toHaveValue('boolean');
  expectSaveEnabled(contentChanged);
  expect(screen.getByRole('button', { name: 'Undo last change' })).toBeDisabled();
  expect(mocks.refresh).toHaveBeenCalled();
  expect(mocks.draftRefresh).toHaveBeenCalled();
  expect(mocks.apply).not.toHaveBeenCalled();
  expect(mocks.prepareContent).not.toHaveBeenCalled();
  expect(mocks.saveDraft).not.toHaveBeenCalled();
});

it('preserves saved and unsaved edits if discarding fails', async () => {
  setupSavedDraftDiscard();
  mocks.saveSchemaEdit.mockRejectedValue(new Error('The saved draft changed elsewhere.'));
  fireEvent.change(control('Type task/title'), { target: { value: 'number' } });
  const dialog = openSavedDraftDiscard();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Discard changes' }));
  await waitFor(() =>
    expect(within(dialog).getByRole('alert')).toHaveTextContent('changed elsewhere')
  );
  fireEvent.click(within(dialog).getByRole('button', { name: 'Keep changes' }));
  expect(control('Type task/title')).toHaveValue('number');
  expectSaveEnabled(true);
  expect(mocks.schemaEditCandidate?.revision).toBe(13);
  expect(mocks.refresh).not.toHaveBeenCalled();
});

it('refuses to discard against a changed Workspace snapshot', async () => {
  const { bound } = setupSavedDraftDiscard();
  mocks.livePreview.mockResolvedValue({ ...bound, workspace: { ...bound.workspace, revision: 3 } });
  const dialog = openSavedDraftDiscard();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Discard changes' }));
  await waitFor(() =>
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Workspace schema changed')
  );
  expect(mocks.saveSchemaEdit).not.toHaveBeenCalled();
  expect(mocks.schemaEditCandidate?.revision).toBe(13);
});

function setupYamlDraft() {
  mocks.ensureAuthoring.mockResolvedValue(3);
  mocks.workspaces = [boundWorkspace()];
  mocks.data = {
    ...mocks.data,
    schema: {
      yschema: '0.1',
      name: 'checklist',
      strict: true,
      nodes: { checklist: { slots: { title: { type: 'string' } } } },
    },
    report: { valid: true, issues: [] },
    adoption: { allowed: true },
    impact: { status: 'safe', content: { ready: true } },
    workspace: { id: 'workspace_branch:main', revision: 3, changes: [] },
  };
  return render(<SchemaStudioExperience projectId="p" />);
}

it('keeps the selected field, undo history and unsaved edits while comparing Schema views', async () => {
  mocks.query =
    'workspace=workspace_branch%3Amain&schemaTab=rules&definitionField=checklist%2Ftitle&readCommit=7';
  setupYamlDraft();
  const switchTo = (name: string) => {
    const tab = screen.getByRole('tab', { name });
    fireEvent.mouseDown(tab, { button: 0, ctrlKey: false });
    expect(tab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getAllByRole('tabpanel')).toHaveLength(1);
  };
  expect(screen.getByRole('tab', { name: 'Rules' })).toHaveAttribute('aria-selected', 'true');
  switchTo('Fields');
  editSchemaRow('checklist/title');
  const input = screen.getByLabelText('Description for slot checklist/title');
  expect(input).toBeVisible();
  fireEvent.change(input, { target: { value: 'Keep these changes' } });
  switchTo('Relations');
  expect(input).not.toBeVisible();
  fireEvent.click(menuItem('Compare changes'));
  expect(screen.getByRole('tab', { name: 'Changes' })).toHaveAttribute('aria-selected', 'true');
  fireEvent.click(menuItem('History'));
  expect(screen.getByRole('tab', { name: 'History' })).toHaveAttribute('aria-selected', 'true');
  const back = new URL(menuItem('Read-only view').getAttribute('href')!, 'https://local');
  expect(back.searchParams.get('definitionField')).toBe('checklist/title');
  expect(back.searchParams.get('schemaCommit')).toBe('7');
  expect(back.searchParams.get('schemaTab')).toBe('versions');
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  switchTo('Fields');
  expect(input).toBeVisible();
  expect(input).toHaveValue('Keep these changes');
  fireEvent.click(screen.getByRole('button', { name: 'Undo last change' }));
  expect(screen.getByLabelText('Description for slot checklist/title')).toHaveValue('');
  expect(mocks.saveSchemaEdit).not.toHaveBeenCalled();
});

it('returns to a pending rule ID and blocks autosave across section changes', async () => {
  mocks.query = 'workspace=workspace_branch%3Amain&schemaTab=rules';
  setupYamlDraft();
  fireEvent.click(screen.getByRole('button', { name: 'Add rule' }));
  const id = screen.getByLabelText('Rule id new_rule');
  fireEvent.change(id, { target: { value: '  ' } });
  fireEvent.blur(id);
  expect(screen.getByText('Name is required.')).toBeVisible();
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Fields' }), {
    button: 0,
    ctrlKey: false,
  });
  expect(id).not.toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Show the error' }));
  await waitFor(() => expect(id).toHaveFocus());
  expect(id).toHaveValue('  ');
  expect(mocks.saveSchemaEdit).not.toHaveBeenCalled();
});

it('retains a malformed relationship and returns to its input from another section', async () => {
  mocks.query = 'workspace=workspace_branch%3Amain&schemaTab=relations';
  setupYamlDraft();
  fireEvent.click(screen.getByRole('button', { name: 'Add relation' }));
  const name = screen.getByLabelText('Relationship type name new_relation');
  fireEvent.change(name, { target: { value: 'bad-name' } });
  fireEvent.blur(name);
  expect(screen.getByText('Use _ instead of -.')).toBeVisible();
  fireEvent.click(menuItem('History'));
  expect(name).not.toBeVisible();
  // The closed menu hands the focus back to its button first.
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'More schema actions' })).toHaveFocus()
  );
  fireEvent.click(screen.getByRole('button', { name: 'Show the error' }));
  await waitFor(() => expect(name).toHaveFocus());
  expect(name).toHaveValue('bad-name');
  expect(mocks.saveSchemaEdit).not.toHaveBeenCalled();
});

it('continues saving Fields edited while its previous Schema save is in flight', async () => {
  mocks.query = 'workspace=workspace_branch%3Amain';
  const { rerender } = setupYamlDraft();
  const candidate = {
    candidateId: 'schema-edit',
    revision: 1,
    localContribution: {},
    origin: { channel: 'studio' },
  };
  let finishFirstSave!: () => void;
  mocks.saveSchemaEdit.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finishFirstSave = () => {
          mocks.schemaEditCandidate = {
            ...candidate,
            draftPreview: { candidateIds: [], saved: mocks.data as StudioPreview },
          };
          resolve({ candidate, workspaceRevision: 3 });
        };
      })
  );
  const type = control('Type checklist/title');
  fireEvent.change(type, { target: { value: 'number' } });
  fireEvent.click(saveAction());
  await waitFor(() => expect(mocks.saveSchemaEdit).toHaveBeenCalledTimes(1));
  fireEvent.change(type, { target: { value: 'boolean' } });

  await act(async () => finishFirstSave());
  rerender(<SchemaStudioExperience projectId="p" />);
  expect(control('Type checklist/title')).toHaveValue('boolean');
  fireEvent.click(saveAction());
  await waitFor(() => expect(mocks.saveSchemaEdit).toHaveBeenCalledTimes(2));
  expect(mocks.saveSchemaEdit.mock.lastCall?.[0]).toMatchObject({
    ifRevision: 1,
    schemaDefinition: { nodes: { checklist: { slots: { title: { type: 'boolean' } } } } },
  });
});

it('keeps saving Fields edited while the acknowledged save refreshes the Workspace', async () => {
  mocks.query = 'workspace=workspace_branch%3Amain';
  const { rerender } = setupYamlDraft();
  mocks.saveSchemaEdit.mockImplementation(async (input) => {
    const preview = { ...(mocks.data as StudioPreview), schema: input.schemaDefinition };
    const candidate = {
      candidateId: 'schema-edit',
      revision: input.ifRevision + 1,
      localContribution: {},
      origin: { channel: 'studio' },
      draftPreview: { candidateIds: [], saved: preview },
    };
    mocks.data = preview;
    mocks.schemaEditCandidate = candidate;
    return { candidate, workspaceRevision: 3 };
  });
  let finishRefresh!: () => void;
  mocks.refresh.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        finishRefresh = resolve;
      })
  );

  fireEvent.change(control('Type checklist/title'), {
    target: { value: 'number' },
  });
  fireEvent.click(saveAction());
  await waitFor(() => expect(mocks.refresh).toHaveBeenCalled());
  mocks.schemaEditLoading = true;
  mocks.previewResult = () => undefined;
  rerender(<SchemaStudioExperience projectId="p" />);
  mocks.previewInputs.length = 0;
  fireEvent.change(control('Type checklist/title'), {
    target: { value: 'boolean' },
  });
  expect(mocks.previewInputs).not.toContainEqual(
    expect.objectContaining({ schemaDefinition: expect.any(Object) })
  );

  mocks.schemaEditLoading = false;
  mocks.previewResult = undefined;
  await act(async () => finishRefresh());
  expect(mocks.previewInputs).toContainEqual(
    expect.objectContaining({
      schemaDefinition: expect.any(Object),
      baseSchemaHash: 'definition-hash',
    })
  );

  expect(control('Type checklist/title')).toHaveValue('boolean');
  expectSaveEnabled(true);
  await waitFor(() => expect(mocks.saveSchemaEdit).toHaveBeenCalledTimes(2), { timeout: 3000 });
  expect(mocks.saveSchemaEdit.mock.lastCall?.[0]).toMatchObject({
    ifRevision: 1,
    schemaDefinition: { nodes: { checklist: { slots: { title: { type: 'boolean' } } } } },
  });
  expect(control('Type checklist/title')).toHaveValue('boolean');
  expect(saveAction()).toBeEnabled();
});

it('continues saving Fields edited while rereading an already acknowledged candidate', async () => {
  mocks.query = 'workspace=workspace_branch%3Amain';
  const { rerender } = setupYamlDraft();
  mocks.saveSchemaEdit.mockImplementationOnce(async (input) => {
    mocks.schemaEditLoading = true;
    const preview = { ...(mocks.data as StudioPreview), schema: input.schemaDefinition };
    mocks.data = preview;
    return {
      candidate: {
        candidateId: 'schema-edit',
        revision: 1,
        localContribution: {},
        origin: { channel: 'studio' },
      },
      workspaceRevision: 3,
    };
  });
  const type = () => control('Type checklist/title');
  fireEvent.change(type(), { target: { value: 'number' } });
  await waitFor(() => expect(mocks.saveSchemaEdit).toHaveBeenCalledTimes(1), { timeout: 3000 });

  fireEvent.change(type(), { target: { value: 'boolean' } });
  mocks.schemaEditLoading = false;
  mocks.schemaEditCandidate = {
    candidateId: 'schema-edit',
    revision: 1,
    localContribution: {},
    origin: { channel: 'studio' },
    draftPreview: { candidateIds: [], saved: mocks.data as StudioPreview },
  };
  rerender(<SchemaStudioExperience projectId="p" />);

  expect(type()).toHaveValue('boolean');
  expectSaveEnabled(true);
  await waitFor(() => expect(mocks.saveSchemaEdit).toHaveBeenCalledTimes(2), { timeout: 3000 });
  expect(mocks.saveSchemaEdit.mock.lastCall?.[0]).toMatchObject({
    ifRevision: 1,
    schemaDefinition: { nodes: { checklist: { slots: { title: { type: 'boolean' } } } } },
  });
});

it('retains unsaved YAML and rejects saving after its Workspace is committed elsewhere', async () => {
  const main = boundWorkspace();
  const { rerender } = setupYamlDraft();
  openYaml();
  const editor = screen.getByLabelText('Schema definition YAML editor') as HTMLTextAreaElement;
  const edited = editor.value.replace('type: string', 'type: number');
  fireEvent.change(editor, { target: { value: edited } });

  mocks.workspaces = [{ ...main, status: 'committed' }];
  rerender(<SchemaStudioExperience projectId="p" />);
  expect(editor).toBeVisible();
  expect(editor).toHaveValue(edited);
  yamlDone();
  const dialog = await screen.findByRole('dialog', { name: 'Schema YAML editor' });
  expect(
    await within(dialog).findByText(/This draft no longer accepts changes|before saving/)
  ).toBeVisible();
  expect(editor).toHaveValue(edited);
  expect(mocks.saveSchemaEdit).not.toHaveBeenCalled();
});

it('carries unsaved fields into YAML and returns with what Done kept', async () => {
  const { rerender } = setupYamlDraft();
  fireEvent.click(control('Required checklist/title'));
  openYaml();
  const editor = screen.getByLabelText('Schema definition YAML editor') as HTMLTextAreaElement;
  expect(load(editor.value)).toMatchObject({ nodes: { checklist: { requiredSlots: ['title'] } } });
  expect(mocks.saveSchemaEdit).not.toHaveBeenCalled();
  const edited = editor.value.replace('type: string', 'type: number');
  fireEvent.change(editor, { target: { value: edited } });
  yamlDone();
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(mocks.saveSchemaEdit.mock.lastCall?.[0].schemaDefinition).toMatchObject({
    nodes: { checklist: { requiredSlots: ['title'], slots: { title: { type: 'number' } } } },
  });
  // Model the real hook publishing the candidate that was just kept.
  mocks.schemaEditCandidate = {
    candidateId: 'schema-edit',
    revision: 1,
    localContribution: {},
    origin: { channel: 'studio' },
  };
  rerender(<SchemaStudioExperience projectId="p" />);
  openYaml();
  fireEvent.change(screen.getByLabelText('Schema definition YAML editor'), {
    target: { value: edited.replace('type: number', 'type: boolean') },
  });
  yamlDone();
  await waitFor(() => expect(mocks.saveSchemaEdit).toHaveBeenCalledTimes(2));
  expect(mocks.saveSchemaEdit.mock.lastCall?.[0]).toMatchObject({ ifRevision: 1 });
  expect(mocks.saveSchemaEdit.mock.lastCall?.[0].rebase).toBeUndefined();
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(control('Type checklist/title')).toHaveValue('boolean');
  expect(control('Required checklist/title')).toBeChecked();
});

it('discards only YAML changes when returning to an unsaved field draft', () => {
  setupYamlDraft();
  fireEvent.click(control('Required checklist/title'));
  openYaml();
  const editor = screen.getByLabelText('Schema definition YAML editor') as HTMLTextAreaElement;
  fireEvent.change(editor, { target: { value: 'invalid: [' } });
  fireEvent.click(screen.getByRole('button', { name: 'Close', exact: true }));
  fireEvent.click(screen.getByRole('button', { name: 'Discard YAML edits' }));
  expect(control('Required checklist/title')).toBeChecked();
  expectSaveEnabled(true);
  expect(mocks.saveSchemaEdit).not.toHaveBeenCalled();
});

it('commits the exact edit that Done in the YAML editor kept', async () => {
  setupYamlDraft();
  mocks.saveSchemaEdit.mockImplementation(async () => {
    mocks.schemaEditCandidate = {
      candidateId: 'new-yaml',
      revision: 7,
      localContribution: {},
      origin: { channel: 'studio' },
    };
    return { workspaceRevision: 3, candidate: mocks.schemaEditCandidate };
  });
  fireEvent.click(control('Required checklist/title'));
  openYaml();
  yamlDone();
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(mocks.commit).not.toHaveBeenCalled();
  fireEvent.click(saveAction());
  await expectOneCommit();
  expect(mocks.saveSchemaEdit).toHaveBeenCalledTimes(1);
  expect(mocks.livePreview).toHaveBeenCalledWith({
    workspaceId: 'workspace_branch:main',
    candidateIds: [],
    schemaEditCandidate: { candidateId: 'new-yaml', revision: 7 },
  });
  expect(mocks.apply).not.toHaveBeenCalled();
});

it('keeps the edit when the commit fails and saves again without another draft write', async () => {
  setupYamlDraft();
  mocks.commit.mockRejectedValueOnce(new Error('The commit is not available.'));
  fireEvent.click(control('Required checklist/title'));
  fireEvent.click(saveAction());
  expect(await screen.findByText('The commit is not available.')).toBeVisible();
  expect(mocks.replace).not.toHaveBeenCalledWith(expect.stringContaining('schemaMode=read'));
  await waitFor(() => expectSaveEnabled(true));
  fireEvent.click(saveAction());
  await waitFor(() => expect(mocks.commit).toHaveBeenCalledTimes(2));
  expect(mocks.saveSchemaEdit).toHaveBeenCalledTimes(1);
});

it('says what to fix in a blocked draft without applying it', async () => {
  setupYamlDraft();
  mocks.livePreview.mockResolvedValue({ ...mocks.data, report: { valid: false, issues: [] } });
  fireEvent.click(control('Required checklist/title'));
  fireEvent.click(saveAction());
  expect(
    await screen.findByRole('region', { name: '1 thing to fix before you save' })
  ).toBeVisible();
  expect(mocks.commit).not.toHaveBeenCalled();
  expect(mocks.prepareContent).not.toHaveBeenCalled();
  expect(mocks.apply).not.toHaveBeenCalled();
});

it('checks the values against the exact kept edit before changing the draft', async () => {
  setupYamlDraft();
  mocks.ensureAuthoring.mockResolvedValue(4);
  mocks.livePreview.mockResolvedValue({
    ...mocks.data,
    workspace: { id: 'workspace_branch:main', revision: 4, binding: null, changes: [] },
  });
  fireEvent.click(control('Required checklist/title'));
  fireEvent.click(saveAction());
  await waitFor(() =>
    expect(mocks.contentPreview).toHaveBeenCalledWith(
      'workspace_branch:main',
      expect.objectContaining({
        target: expect.objectContaining({
          schemaEditCandidate: { candidateId: 'schema-edit', revision: 1 },
        }),
        ifRevision: 4,
      })
    )
  );
  await expectOneCommit();
  expect(mocks.prepareContent).toHaveBeenCalledTimes(1);
  expect(mocks.apply).not.toHaveBeenCalled();
});

it('creates a branch from Schema and opens its workspace with stale editor selection cleared', async () => {
  mocks.query = 'branch=main&workspace=workspace_branch%3Amain&candidate=provider&mode=edit';
  mocks.workspaces = [boundWorkspace()];
  mocks.createBranch.mockResolvedValue({ name: 'feature/new' });
  render(<SchemaStudioExperience projectId="p" />);
  fireEvent.click(screen.getByRole('button', { name: /Switch branches/ }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Find or create branch' }), {
    target: { value: 'feature/new' },
  });
  fireEvent.click(screen.getByRole('menuitem', { name: 'Create branch feature/new from main' }));
  await waitFor(() => expect(mocks.push).toHaveBeenCalled());
  expect(mocks.createBranch).toHaveBeenCalledWith('feature/new', 'main');
  const url = new URL(mocks.push.mock.calls.at(-1)![0], 'http://local');
  expect(url.pathname).toContain('schema');
  expect(url.pathname).toBe('/team/project/branches/feature%2Fnew/schemas');
  expect(url.searchParams.has('branch')).toBe(false);
  expect(url.searchParams.has('workspace')).toBe(false);
  expect(url.searchParams.has('candidate')).toBe(false);
  expect(url.searchParams.has('mode')).toBe(false);
});

it('asks about unsaved Schema edits before sending a branch creation request', () => {
  mocks.query = 'workspace=workspace_branch%3Amain&branch=main&candidate=provider';
  mocks.workspaces = [boundWorkspace()];
  mocks.data = {
    ...(mocks.data as object),
    schema: { yschema: '0.1', nodes: { checklist: { slots: { title: { type: 'string' } } } } },
  };
  render(<SchemaStudioExperience projectId="p" />);
  fireEvent.click(control('Required checklist/title'));
  fireEvent.click(screen.getByRole('button', { name: /Switch branches/ }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Find or create branch' }), {
    target: { value: 'feature/new' },
  });
  fireEvent.click(screen.getByRole('menuitem', { name: 'Create branch feature/new from main' }));
  expect(screen.getByRole('dialog')).toHaveTextContent('Save schema draft before leaving?');
  expect(mocks.createBranch).not.toHaveBeenCalled();
  expect(mocks.push).not.toHaveBeenCalled();
});

it('blocks a mismatched branch and Workspace without correcting the URL or editing either target', () => {
  mocks.query = 'branch=feature&workspace=workspace_branch%3Amain';
  mocks.branches = ['main', 'feature'];
  mocks.workspaces = [boundWorkspace()];
  render(<SchemaStudioExperience projectId="p" />);
  expect(
    screen.getByRole('complementary', { name: 'This schema cannot be edited here' })
  ).toHaveTextContent('belongs to main, not feature');
  expect(mocks.replace).not.toHaveBeenCalled();
  expect(mocks.saveDraft).not.toHaveBeenCalled();
  expect(screen.queryByRole('textbox', { name: 'Name checklist' })).not.toBeInTheDocument();
  expect(
    mocks.previewInputs.every((input: unknown) => !(input as { workspaceId?: string }).workspaceId)
  ).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: /Switch branches/ }));
  fireEvent.click(screen.getByRole('menuitemradio', { name: /^main$/ }));
  expect(mocks.push).toHaveBeenCalledWith(
    '/team/project/branches/main/schemas?workspace=workspace_branch%3Amain',
    { scroll: false }
  );
});

it.each([
  'switch',
  'switch-back',
  'unmount',
] as const)('ignores a late branch creation completion after %s', async (navigation) => {
  mocks.query = 'branch=main&workspace=workspace_branch%3Amain';
  mocks.workspaces = [
    boundWorkspace(),
    { ...boundWorkspace(), id: 'feature-draft', targetBranch: 'feature' },
  ];
  let complete!: (branch: { name: string }) => void;
  mocks.createBranch.mockImplementation(
    () =>
      new Promise((resolve) => {
        complete = resolve;
      })
  );
  const { rerender, unmount } = render(<SchemaStudioExperience projectId="p" />);
  fireEvent.click(screen.getByRole('button', { name: /Switch branches/ }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Find or create branch' }), {
    target: { value: 'feature/new' },
  });
  fireEvent.click(screen.getByRole('menuitem', { name: 'Create branch feature/new from main' }));
  if (navigation === 'unmount') unmount();
  else {
    mocks.query = 'branch=feature&workspace=feature-draft';
    rerender(<SchemaStudioExperience projectId="p" />);
    if (navigation === 'switch-back') {
      mocks.query = 'branch=main&workspace=workspace_branch%3Amain';
      rerender(<SchemaStudioExperience projectId="p" />);
    }
  }
  await act(async () => complete({ name: 'feature/new' }));
  expect(mocks.push).not.toHaveBeenCalled();
  expect(mocks.refresh).not.toHaveBeenCalled();
});

it('retains a legacy committed Workspace and offers continuation without recreating it on refresh', async () => {
  mocks.query = 'branch=main';
  mocks.branches = ['main'];
  mocks.workspaces = [{ ...boundWorkspace(), status: 'committed' }];
  const { rerender } = render(<SchemaStudioExperience projectId="p" />);
  expect(screen.getByText(/This Workspace is committed/)).toBeVisible();
  expect(screen.getByRole('link', { name: 'Open Workspace' })).toHaveAttribute(
    'href',
    '/team/project/workspace-shell'
  );
  expect(screen.queryByRole('textbox', { name: 'Name checklist' })).not.toBeInTheDocument();
  mocks.workspaces = [...mocks.workspaces];
  rerender(<SchemaStudioExperience projectId="p" />);
  await act(async () => {});
  expect(mocks.saveDraft).not.toHaveBeenCalled();
  expect(mocks.refresh).not.toHaveBeenCalled();
});

it('waits for persisted Workspaces to load before creating missing targets', async () => {
  mocks.query = 'branch=main';
  mocks.branches = ['main'];
  mocks.workspacesLoading = true;
  const { rerender } = render(<SchemaStudioExperience projectId="p" />);
  expect(mocks.saveDraft).not.toHaveBeenCalled();
  mocks.workspacesLoading = false;
  mocks.workspaces = [boundWorkspace()];
  rerender(<SchemaStudioExperience projectId="p" />);
  await act(async () => {});
  expect(mocks.saveDraft).not.toHaveBeenCalled();
});

it.each([
  { code: 'CONFLICT' },
  new Error('Workspace service unavailable'),
])('bounds failed starter creation and exposes an explicit retry', async (failure) => {
  mocks.query = 'branch=main';
  mocks.branches = ['main'];
  mocks.saveDraft.mockRejectedValue(failure);
  const { rerender } = render(<SchemaStudioExperience projectId="p" />);
  expect(mocks.saveDraft).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Edit schema' }));
  await screen.findByRole('button', { name: 'Try again' });
  expect(
    screen.getByRole('complementary', { name: 'Your draft was not started' })
  ).toHaveTextContent(
    failure instanceof Error ? failure.message : 'Workspace creation for main conflicted'
  );
  mocks.workspaces = [...mocks.workspaces];
  rerender(<SchemaStudioExperience projectId="p" />);
  await act(async () => {});
  expect(mocks.saveDraft).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(mocks.saveDraft).toHaveBeenCalledTimes(2));
});

it('protects edits made while branch creation is pending before navigating to the created branch', async () => {
  mocks.query = 'workspace=workspace_branch%3Amain&branch=main&candidate=provider';
  mocks.workspaces = [boundWorkspace()];
  mocks.data = {
    ...(mocks.data as object),
    schema: { yschema: '0.1', nodes: { checklist: { slots: { title: { type: 'string' } } } } },
  };
  let complete!: (branch: { name: string }) => void;
  mocks.createBranch.mockImplementation(
    () =>
      new Promise((resolve) => {
        complete = resolve;
      })
  );
  render(<SchemaStudioExperience projectId="p" />);
  fireEvent.click(screen.getByRole('button', { name: /Switch branches/ }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Find or create branch' }), {
    target: { value: 'feature/new' },
  });
  fireEvent.click(screen.getByRole('menuitem', { name: 'Create branch feature/new from main' }));
  fireEvent.click(screen.getByRole('button', { name: 'Close branch switcher' }));
  fireEvent.click(control('Required checklist/title'));
  await act(async () => complete({ name: 'feature/new' }));
  expect(screen.getByRole('dialog')).toHaveTextContent('Save schema draft before leaving?');
  expect(mocks.push).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Discard & continue' }));
  await waitFor(() => expect(mocks.push).toHaveBeenCalled());
});

it('owns workspace setup attempts by project lifetime when returning while an old attempt is pending', async () => {
  mocks.query = 'branch=main';
  mocks.branches = ['main'];
  let completeOld!: () => void;
  mocks.saveDraft.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        completeOld = resolve;
      })
  );
  const { rerender } = render(<SchemaStudioExperience projectId="p" />);
  expect(mocks.saveDraft).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Edit schema' }));
  expect(mocks.saveDraft).toHaveBeenCalledTimes(1);
  mocks.workspaces = [boundWorkspace()];
  rerender(<SchemaStudioExperience projectId="other" />);
  mocks.workspaces = [];
  rerender(<SchemaStudioExperience projectId="p" />);
  fireEvent.click(screen.getByRole('button', { name: 'Edit schema' }));
  await waitFor(() => expect(mocks.saveDraft).toHaveBeenCalledTimes(2));
  const refreshCount = mocks.refresh.mock.calls.length;
  await act(async () => completeOld());
  expect(mocks.refresh).toHaveBeenCalledTimes(refreshCount);
});

it('keeps failed branch reads distinct from missing Workspaces and does not auto-create from stale heads', () => {
  mocks.query = 'branch=main';
  mocks.branches = ['main'];
  mocks.branchesError = 'Offline';
  mocks.workspaces = [];
  render(<SchemaStudioExperience projectId="p" />);
  expect(screen.getByText(/Branch list unavailable/)).toBeVisible();
  expect(mocks.saveDraft).not.toHaveBeenCalled();
  expect(mocks.replace).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Retry branches' }));
  expect(mocks.refreshBranches).toHaveBeenCalled();
});

it.each([
  'legacy',
  'canonical',
])('does not write on a %s Schema link, refresh or branch change until editing starts', async (kind) => {
  mocks.branches = ['main', 'feature/release'];
  mocks.query = kind === 'legacy' ? 'branch=feature%2Frelease' : '';
  mocks.pathname =
    kind === 'legacy'
      ? '/team/project/schemas'
      : '/team/project/branches/feature%2Frelease/schemas';
  const view = render(<SchemaStudioExperience projectId="p" />);
  expect(mocks.saveDraft).not.toHaveBeenCalled();
  mocks.query = kind === 'legacy' ? 'branch=main' : '';
  mocks.pathname =
    kind === 'legacy' ? '/team/project/schemas' : '/team/project/branches/main/schemas';
  view.rerender(<SchemaStudioExperience projectId="p" />);
  expect(mocks.saveDraft).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Edit schema' }));
  await waitFor(() => expect(mocks.saveDraft).toHaveBeenCalledTimes(1));
  expect(mocks.saveDraft.mock.calls[0][2]).toMatchObject({ targetBranch: 'main' });
  expect(mocks.apply).not.toHaveBeenCalled();
  expect(mocks.commit).not.toHaveBeenCalled();
});

it.each([
  'compose',
  'browse',
] as const)('protects local edits before the new %s entry and keeps the exact Workspace target', async (entry) => {
  mocks.workspaces = [{ ...boundWorkspace(), id: 'feature-draft', targetBranch: 'feature' }];
  mocks.pathname = '/team/project/branches/feature/schemas';
  mocks.query = 'workspace=feature-draft&candidate=provider';
  mocks.data = {
    ...(mocks.data as object),
    schema: { yschema: '0.1', nodes: { task: { slots: { title: { type: 'string' } } } } },
  };
  render(<SchemaStudioExperience projectId="p" />);
  expect(menuItem('Schema library')).toHaveAttribute(
    'href',
    '/explore?type=schemas&studioTarget=p&branch=feature&workspace=feature-draft&schemaTab=structure'
  );
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  fireEvent.click(control('Required task/title'));
  fireEvent.click(menuItem(entry === 'compose' ? 'Open workspace' : 'Schema library'));
  expect(screen.getByRole('dialog', { name: 'Save schema draft before leaving?' })).toBeVisible();
  expect(mocks.push).not.toHaveBeenCalled();
  expect(mocks.saveSchemaEdit).not.toHaveBeenCalled();
  if (entry === 'compose') {
    fireEvent.click(screen.getByRole('button', { name: 'Discard & continue' }));
    await waitFor(() =>
      expect(mocks.push).toHaveBeenCalledWith(
        '/team/project/branches/feature/workspace-shell?draft=feature-draft'
      )
    );
  } else {
    fireEvent.click(screen.getByRole('button', { name: 'Stay here' }));
    expect(control('Required task/title')).toBeChecked();
  }
});

it('leaves the way to the branch Workspace to the Workspace tab', () => {
  mocks.workspaces = [boundWorkspace()];
  mocks.pathname = '/team/project/branches/main/schemas';
  mocks.query = 'workspace=workspace_branch%3Amain&candidate=provider&returnTo=%2Fexplore';
  render(<SchemaStudioExperience projectId="p" />);
  expect(menuItem('Edit as YAML')).toBeVisible();
  expect(screen.queryByRole('menuitem', { name: /workspace/i })).not.toBeInTheDocument();
  expect(mocks.push).not.toHaveBeenCalled();
  expect(mocks.saveSchemaEdit).not.toHaveBeenCalled();
  expect(mocks.apply).not.toHaveBeenCalled();
});

it('opens draft YAML directly without saving or adopting', () => {
  mocks.workspaces = [boundWorkspace()];
  render(<SchemaStudioExperience projectId="p" />);
  fireEvent.click(yamlAction());
  expect(screen.getByRole('dialog', { name: 'Schema YAML editor' })).toBeVisible();
  expect(mocks.saveSchemaEdit).not.toHaveBeenCalled();
  expect(mocks.apply).not.toHaveBeenCalled();
});

it('keeps load recovery visible when an unresolved target hides the editor', () => {
  mocks.query = 'workspace=missing';
  mocks.workspacesError = 'Workspace list unavailable';
  render(<SchemaStudioExperience projectId="p" />);
  expect(screen.queryByRole('region', { name: 'Schema data editor' })).not.toBeInTheDocument();
  expect(
    screen.getByRole('complementary', { name: 'The schema did not load. Your work is safe.' })
  ).toHaveTextContent('Workspace list unavailable');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(mocks.refresh).toHaveBeenCalledOnce();
});

it('rechecks pending changes when Retry follows a rate-limited pending Schema read', () => {
  const { rerender } = setupYamlDraft();
  mocks.pendingSchemaError = 'API key rate limit exceeded. Please try again later.';
  rerender(<SchemaStudioExperience projectId="p" />);

  expectSaveEnabled(false);
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(mocks.refreshPendingSchema).toHaveBeenCalledOnce();
});

it('names the field when an edit makes the schema contradict itself', async () => {
  mocks.query = 'workspace=workspace_branch%3Amain';
  mocks.workspaces = [boundWorkspace()];
  mocks.data = {
    ...mocks.data,
    schema: { nodes: { task: { slots: { title: { type: 'string' } } } } },
    report: { valid: true, issues: [] },
    workspace: { id: 'workspace_branch:main', revision: 2, changes: [] },
  };
  render(<SchemaStudioExperience projectId="p" />);
  await waitFor(() => expect(schemaRow('task/title')).toBeVisible());
  editSchemaRow('task/title');
  mocks.previewError =
    'INVALID_SCHEMA: nodes.task.slots.title.minLength cannot be greater than nodes.task.slots.title.maxLength';
  fireEvent.change(screen.getByLabelText('Description for slot task/title'), {
    target: { value: 'A title' },
  });
  fireEvent.blur(screen.getByLabelText('Description for slot task/title'));
  const problem = await screen.findByRole('region', { name: '1 thing to fix before you save' });
  expect(problem).toHaveTextContent('Task › TitleThe shortest length is above the longest length.');
  expect(screen.getByText('Fix the schema first.')).toBeVisible();
  expect(screen.getByText('Blocked')).toBeVisible();
  expect(screen.queryByText('The newest schema did not load')).not.toBeInTheDocument();
});
