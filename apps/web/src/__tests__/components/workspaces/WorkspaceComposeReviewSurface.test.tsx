// @vitest-environment jsdom

import '@testing-library/jest-dom';
import {
  type AssistantSchemaSettingsView,
  type StudioSchemaEditCandidate,
  T3xApiError,
} from '@t3x-dev/api-client';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommitChangeInspection } from '@/components/workspaces/WorkspaceCommitChangeDetails';
import {
  buildWorkspaceReviewStructureRows,
  WorkspaceComposeReviewSurface,
} from '@/components/workspaces/WorkspaceComposeReviewSurface';
import {
  getProjectWorkspaceStarterCandidate,
  getWorkspacePreviewCandidates,
} from '@/data/workspaceCandidates';
import { buildStructuredStateDiff } from '@/domain/diff/structuredStateDiff';
import { buildStatePointRows } from '@/domain/project/stateViewModel';
import type { useComposeActivity } from '@/hooks/workspaces/useComposeActivity';
import type { WorkspaceComposeReviewController } from '@/hooks/workspaces/useWorkspaceComposeReviewController';
import { setSessionUser } from '@/infrastructure/session';
import { useProjectStore } from '@/store/projectStore';
import type { ApiCommit } from '@/types/api';

vi.mock('@/components/workspaces/OutputTargetsTab', () => ({
  OutputTargetsTab: () => <div>Committed State delivery</div>,
}));

vi.mock('@/components/workspaces/WorkspaceSnapshotReview', () => ({
  WorkspaceSnapshotReview: ({
    snapshotId,
    tool,
  }: {
    snapshotId: string;
    tool: { hidden: boolean; onEdit: () => void };
  }) => (
    <section aria-label="Pinned review" hidden={tool.hidden}>
      {snapshotId}
      <button type="button" onClick={tool.onEdit}>
        Edit draft
      </button>
    </section>
  ),
}));
vi.mock('@/components/workspaces/WorkspaceCommitGraph', () => ({
  WorkspaceCommitGraph: ({
    projectId,
    branch,
    onSelectCommit,
  }: {
    projectId: string;
    branch: string;
    onSelectCommit?: (commit: ApiCommit) => void;
  }) => (
    <section aria-label="Commit graph">
      Graph for {projectId} · {branch}
      <button
        type="button"
        onClick={() =>
          onSelectCommit?.({
            project_id: projectId,
            hash: 'sha256:historical',
            message: 'Earlier submission',
          } as ApiCommit)
        }
      >
        Open earlier Commit
      </button>
    </section>
  ),
}));
const loadShareCommit = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/commits/useCommitByHash', () => ({
  useCommitByHash: () => ({ loadCommit: loadShareCommit }),
}));
vi.mock('@/hooks/commits/useCommittedSchema', () => ({
  useCommittedSchema: () => ({ loading: false }),
}));
vi.mock('@/components/workspaces/WorkspaceCommitHistoryPanel', () => ({
  WorkspaceCommitHistoryPanel: ({
    onReturn,
    onShare,
    onInspect,
    commit,
  }: {
    onReturn: () => void;
    onShare: () => void;
    onInspect: (inspection: CommitChangeInspection) => void;
    commit: ApiCommit;
  }) => (
    <section aria-label="Committed changes">
      <h2>Earlier submission · Read-only</h2>
      <button type="button" onClick={onShare}>
        Share card
      </button>
      <button
        type="button"
        onClick={() =>
          onInspect({
            id: 'earlier-owner',
            commitDigest: commit.hash,
            kind: 'content',
            card: { nodeId: 'owner', path: 'owner', before: 'before', after: 'archived' },
            current: 'Archived owner',
            reason: 'Historical owner change',
            timestamp: '',
          })
        }
      >
        Inspect committed owner
      </button>
      <button type="button" onClick={onReturn}>
        Back to History
      </button>
    </section>
  ),
}));

const recoverReply = vi.hoisted(() => vi.fn());
vi.mock('@/infrastructure/workspaceAssistant', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/infrastructure/workspaceAssistant')>()),
  recoverWorkspaceAssistantOperation: recoverReply,
}));
const activityMocks = vi.hoisted(() => ({
  value: undefined as ReturnType<typeof useComposeActivity> | undefined,
}));
const turnPreview = vi.hoisted(() => vi.fn());
vi.mock('@/queries/turns', () => ({ fetchTurns: turnPreview }));
const conversationMocks = vi.hoisted(() => ({
  value: {
    directory: undefined as Record<string, unknown> | undefined,
    data: { conversations: [] as Array<Record<string, unknown>> },
    loading: false,
    error: null as Error | null,
    refetch: vi.fn(),
    get: vi.fn(),
    remove: vi.fn(),
    update: vi.fn(),
    workspaceChatIds: undefined as undefined | string[],
    archivedIds: [] as string[],
    setArchived: vi.fn(),
  },
}));
vi.mock('@/hooks/workspaces/useWorkspaceConversations', () => ({
  useWorkspaceConversations: (_projectId: string, enabled = true) =>
    enabled ? conversationMocks.value : { ...conversationMocks.value, data: null },
}));
const schemaCardMocks = vi.hoisted(() => ({
  record: null as AssistantSchemaSettingsView | null,
  error: undefined,
  generating: false,
  generate: vi.fn(),
  save: vi.fn(),
}));
vi.mock('@/hooks/schemas/useAssistantSchemaSettings', () => ({
  useAssistantSchemaSettings: () => schemaCardMocks,
}));
vi.mock('@/hooks/schemas/useWorkspaceDraftSchema', () => ({
  useWorkspaceDraftSchema: () => ({ definition: undefined, loading: false }),
}));
vi.mock('@/hooks/schemas/useWorkspaceSchemaPending', () => ({
  useWorkspaceSchemaPending: () => ({ data: { status: 'none', pending: null }, loading: false }),
}));
const bootstrapMocks = vi.hoisted(() => ({
  value: {
    active: false,
    busy: false,
    error: null as string | null,
    importSnapshot: undefined as unknown,
    start: vi.fn(),
    cancel: vi.fn(),
  },
}));
vi.mock('@/hooks/workspaces/useWorkspaceAuthoringBootstrap', () => ({
  useWorkspaceAuthoringBootstrap: () => bootstrapMocks.value,
}));
vi.mock('@/hooks/schemas/useProjectYSchemaVersions', () => ({
  useProjectYSchemaVersions: () => ({
    error: undefined,
    pending: false,
    refresh: vi.fn(),
    versions: [],
  }),
}));
vi.mock('@/hooks/workspaces/useComposeActivity', () => ({
  useComposeActivity: () =>
    activityMocks.value ?? {
      enabled: false,
      loading: false,
      error: null,
      view: null,
      actions: [],
      cards: {},
      cursor: null,
      node: null,
      nodeLoading: false,
      nodeError: null,
      nodeCursor: null,
      notice: null,
      newActivity: null,
      compositionRevision: undefined,
      workspaceRevision: undefined,
      basis: undefined,
      refresh: vi.fn(),
      loadOlder: vi.fn(),
      loadLatest: vi.fn(),
      inspectNode: vi.fn(),
      selectActionNode: vi.fn(),
      loadOlderNode: vi.fn(),
      publish: vi.fn(),
      publishCandidate: vi.fn(),
      createAssistantConversation: vi.fn(),
    },
}));

const comparisonMocks = vi.hoisted(() => ({ validate: vi.fn() }));
const schemaEditingMocks = vi.hoisted(() => ({ hasPendingEdit: vi.fn(), read: vi.fn() }));
vi.mock('@/hooks/workspaces/useWorkspaceSchemaEditingRequests', () => ({
  useWorkspaceSchemaEditingRequests: () => schemaEditingMocks,
}));
const savedSchemaMock = vi.hoisted(() => ({
  candidate: null as StudioSchemaEditCandidate | null,
  loading: false,
  error: undefined as string | undefined,
  refresh: vi.fn(),
}));
vi.mock('@/hooks/schemas/useStudioSchemaEditCandidate', () => ({
  useStudioSchemaEditCandidate: () => ({
    candidate: savedSchemaMock.candidate,
    loading: savedSchemaMock.loading,
    error: savedSchemaMock.error,
    refresh: savedSchemaMock.refresh,
  }),
}));
const schemaDiscussion = vi.fn();
vi.mock('@/hooks/workspaces/useWorkspaceYOps', () => ({
  validateWorkspaceCandidateYOps: comparisonMocks.validate,
}));

const snapshotMocks = vi.hoisted(() => ({ list: vi.fn(), detail: vi.fn() }));
vi.mock('@/queries/workspaces', () => ({
  fetchWorkspaceTransitionReviewSnapshots: snapshotMocks.list,
  fetchWorkspaceTransitionReviewSnapshot: snapshotMocks.detail,
}));

const modelSelectionMocks = vi.hoisted(() => ({
  handleModelChange: vi.fn(),
}));
vi.mock('@/hooks/projects/useProjects', () => ({
  useProjects: () => ({
    projects: [
      {
        project_id: 'proj_1',
        namespace: 't3x-dev',
        name: 'test-project',
        canonical_path: '/t3x-dev/test-project',
        can_edit: true,
      },
      {
        project_id: 'proj_2',
        namespace: 'team',
        name: 'Second',
        canonical_path: '/team/Second',
        can_edit: true,
      },
      { project_id: 'locked', name: 'Read-only', can_edit: false },
    ],
  }),
}));
vi.mock('@/hooks/shared/useBranches', () => ({
  useBranches: (id: string) => ({
    branches: id === 'proj_1' ? ['main', 'feature'] : ['main', 'dev/test'],
    loading: false,
  }),
}));
const sourceGenerationMocks = vi.hoisted(() => ({
  fill: vi.fn(),
  input: '',
  messages: [] as Array<Record<string, unknown>>,
  send: vi.fn(),
  options: null as null | {
    conversationId?: string;
    draftKey?: string;
    folder?: { id: string; name: string };
    onConversationCreated?: (id: string) => void;
    title?: string;
    workspaceAssistant?: {
      allowProposal?: boolean;
      selectedPath?: string;
      workspaceRevision: number;
      onChatRevision?: (receipt: {
        previous_workspace_revision?: number;
        workspace_revision?: number;
      }) => void;
      onCandidate?: (transitionId: string, turnId: string) => void;
    };
  },
}));
vi.mock('@/hooks/shared/useChatModelSelection', () => ({
  useChatModelSelection: () => ({
    selectedProvider: 'openai',
    selectedModel: 'gpt-5.4',
    loading: false,
    isSelectionReady: true,
    handleModelChange: modelSelectionMocks.handleModelChange,
  }),
}));
vi.mock('@/hooks/sourceThreads/useSourceThreadGeneration', () => ({
  useSourceThreadGeneration: (options: {
    conversationId?: string;
    draftKey?: string;
    folder?: { id: string; name: string };
    onConversationCreated?: (id: string) => void;
    title?: string;
    workspaceAssistant?: {
      allowProposal?: boolean;
      selectedPath?: string;
      workspaceRevision: number;
      onChatRevision?: (receipt: {
        previous_workspace_revision?: number;
        workspace_revision?: number;
      }) => void;
      onCandidate?: (transitionId: string, turnId: string) => void;
    };
  }) => {
    sourceGenerationMocks.options = options;
    return {
      messages: sourceGenerationMocks.messages,
      streamingContent: '',
      error: null,
      warning: null,
      input: sourceGenerationMocks.input,
      isLoading: false,
      isStreaming: false,
      citations: [],
      isThinking: false,
      searchQuery: null,
      thinkingContent: '',
      setInput: sourceGenerationMocks.fill,
      sendMessage: sourceGenerationMocks.send,
      stopGenerating: vi.fn(),
    };
  },
}));

const navigationMocks = vi.hoisted(() => ({
  pathname: '/t3x-dev/test-project/workspaces',
  push: vi.fn(),
  replace: vi.fn(),
  searchParams: new URLSearchParams(),
}));

vi.mock('@/components/generation/GenerationModelSelector', () => ({
  GenerationModelSelector: ({
    onModelChange,
    selectedModel,
  }: {
    onModelChange: (provider: string, model: string) => void;
    selectedModel: string;
  }) => (
    <button
      aria-label={`Select model: ${selectedModel}`}
      onClick={() => onModelChange('openai', 'gpt-5.4-mini')}
      type="button"
    >
      {selectedModel}
    </button>
  ),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => navigationMocks.pathname,
  useRouter: () => ({ push: navigationMocks.push, replace: navigationMocks.replace }),
  useSearchParams: () => navigationMocks.searchParams,
}));

describe('WorkspaceComposeReviewSurface composer', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    useProjectStore.setState({ projects: [], details: {} });
    schemaCardMocks.record = null;
    savedSchemaMock.candidate = null;
    savedSchemaMock.loading = false;
    savedSchemaMock.error = undefined;
    savedSchemaMock.refresh.mockClear();
    schemaEditingMocks.hasPendingEdit.mockReset().mockResolvedValue(false);
    schemaEditingMocks.read.mockReset().mockRejectedValue(new Error('Candidate must be loaded'));
    localStorage.removeItem('t3x-workspace-draft-width');
    localStorage.removeItem('t3x-workspace-draft-collapsed');
    localStorage.removeItem('t3x-workspace-discussion-width');
    localStorage.removeItem(
      `t3x-workspace-chat-folders:proj_1:${getProjectWorkspaceStarterCandidate('proj_1').id}`
    );
    snapshotMocks.list.mockReset().mockResolvedValue({ snapshots: [] });
    snapshotMocks.detail.mockReset();
    activityMocks.value = undefined;
    bootstrapMocks.value.active = false;
    bootstrapMocks.value.busy = false;
    bootstrapMocks.value.error = null;
    bootstrapMocks.value.importSnapshot = undefined;
    bootstrapMocks.value.start.mockReset();
    bootstrapMocks.value.cancel.mockReset();
    modelSelectionMocks.handleModelChange.mockReset();
    sourceGenerationMocks.options = null;
    sourceGenerationMocks.input = '';
    sourceGenerationMocks.messages = [];
    sourceGenerationMocks.send.mockClear();
    sourceGenerationMocks.fill.mockClear();
    conversationMocks.value.directory = undefined;
    conversationMocks.value.data.conversations = [];
    conversationMocks.value.workspaceChatIds = undefined;
    conversationMocks.value.archivedIds = [];
    conversationMocks.value.setArchived.mockReset().mockResolvedValue(undefined);
    conversationMocks.value.loading = false;
    conversationMocks.value.error = null;
    conversationMocks.value.refetch.mockReset();
    conversationMocks.value.get.mockReset();
    conversationMocks.value.remove.mockReset().mockResolvedValue(undefined);
    conversationMocks.value.update.mockReset().mockResolvedValue(undefined);
    schemaDiscussion.mockReset();
    navigationMocks.push.mockReset();
    navigationMocks.replace.mockReset();
    navigationMocks.searchParams = new URLSearchParams();
  });

  function selectDraftTool(name: string) {
    const tabs = within(screen.getByRole('tablist', { name: 'Draft tabs' }));
    const opened = tabs.queryByRole('tab', { name, exact: true });
    if (opened) {
      fireEvent.mouseDown(opened, { button: 0 });
    } else {
      fireEvent.mouseDown(tabs.getByRole('tab', { name: 'New tab' }), { button: 0 });
      fireEvent.click(
        within(screen.getByRole('navigation', { name: 'Workspace tools' })).getByRole('button', {
          name,
          exact: true,
        })
      );
    }
  }

  function showLauncher() {
    const tab = screen.queryByRole('tab', { name: 'New tab' });
    if (tab) fireEvent.mouseDown(tab, { button: 0 });
    else fireEvent.click(screen.getByRole('button', { name: 'Open Draft' }));
    return within(screen.getByRole('tabpanel', { name: 'New tab' }));
  }

  function openInspector() {
    fireEvent.click(screen.getByRole('button', { name: 'Open Draft' }));
    fireEvent.click(screen.getByRole('button', { name: 'Changes', exact: true }));
  }

  it('keeps configuration paths local to a YAML source across switches and reopening the tool', async () => {
    enableComposeActivity();
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    candidate.sourceBundle = [
      {
        id: 'yaml',
        type: 'document',
        title: 'Device',
        fileName: 'device.YML',
        materialId: 'material-device',
      },
      {
        id: 'note',
        type: 'document',
        title: 'Note',
        fileName: 'guide.md',
        materialId: 'material-note',
      },
      { id: 'unattached', type: 'document', title: 'Unattached', format: 'yaml' },
    ];
    const updateSourceArtifact = vi.fn().mockResolvedValue(undefined);
    const controller = {
      candidate,
      materialSources: [],
      isBusy: false,
      review: {},
      scenarios: { options: [] },
      updateSourceArtifact,
    } as unknown as WorkspaceComposeReviewController;
    render(<WorkspaceComposeReviewSurface candidate={candidate} controller={controller} />);
    const chat = screen.getByRole('textbox', { name: 'Workspace instruction' });
    const launcher = showLauncher();
    expect(launcher.queryByRole('button', { name: 'Reset Draft Content…' })).toBeNull();
    fireEvent.click(launcher.getByRole('button', { name: 'Source configuration' }));
    const path = screen.getByRole('textbox', { name: 'Portable path' });
    expect(path).toHaveValue('device.YML');
    fireEvent.change(path, { target: { value: 'sensors/entry.yaml' } });
    selectDraftTool('Changes');
    expect(path).not.toBeVisible();
    selectDraftTool('Source configuration');
    expect(path).toHaveValue('sensors/entry.yaml');
    fireEvent.click(screen.getByRole('button', { name: 'Close Source configuration tab' }));
    expect(screen.queryByRole('tab', { name: 'Source configuration' })).toBeNull();
    selectDraftTool('Source configuration');
    expect(screen.getByRole('textbox', { name: 'Portable path' })).toHaveValue(
      'sensors/entry.yaml'
    );
    expect(screen.getByRole('textbox', { name: 'Workspace instruction' })).toBe(chat);
    expect(updateSourceArtifact).not.toHaveBeenCalled();
    expect(navigationMocks.replace).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Use as root configuration' }));
    await waitFor(() =>
      expect(updateSourceArtifact).toHaveBeenCalledExactlyOnceWith({
        format: 't3x.dev/workspace-source-artifact/v1',
        rootPath: 'sensors/entry.yaml',
        root: { materialId: 'material-device' },
        resources: [],
      })
    );
  });

  it('lets the explicit pane win after leaving and returning to the same preview URL', () => {
    const link = 'workspaceMode=review&reviewPane=yaml';
    navigationMocks.searchParams = new URLSearchParams(link);
    const { refreshActivity } = renderCompose();
    fireEvent.click(screen.getByRole('button', { name: 'Preview', exact: true }));
    expect(screen.getByRole('button', { name: 'Preview', exact: true })).toHaveAttribute(
      'aria-current',
      'page'
    );
    navigationMocks.searchParams = new URLSearchParams('workspaceMode=compose');
    refreshActivity();
    expect(screen.queryByRole('region', { name: 'Workspace Review' })).toBeNull();
    navigationMocks.searchParams = new URLSearchParams(link);
    refreshActivity();
    expect(screen.getByRole('button', { name: 'YAML', exact: true })).toHaveAttribute(
      'aria-current',
      'page'
    );
  });

  it('opens a draft tool from the new tab, reuses its tab, and returns to the launcher after closing the last tool', () => {
    renderCompose();
    fireEvent.click(screen.getByRole('button', { name: 'Open Draft' }));
    const launcher = screen.getByRole('navigation', { name: 'Workspace tools' });
    expect(
      within(launcher)
        .getAllByRole('button')
        .map((tile) => tile.textContent)
    ).toEqual([
      'Changes',
      'Structure',
      'History',
      'Draft preview',
      'Review',
      'Share card',
      'Delivery',
    ]);
    expect(within(launcher).queryByRole('textbox')).toBeNull();
    fireEvent.click(within(launcher).getByRole('button', { name: 'Structure' }));
    expect(screen.getByRole('tab', { name: 'Structure' })).toHaveFocus();
    selectDraftTool('History');
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'New tab' }), { button: 0 });
    fireEvent.click(screen.getByRole('button', { name: 'Structure', exact: true }));
    expect(screen.getAllByRole('tab', { name: 'Structure' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Close Structure tab' }));
    expect(screen.getByRole('tab', { name: 'History' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Close History tab' }));
    expect(screen.getByRole('tab', { name: 'New tab' })).toHaveFocus();
    expect(screen.getByRole('navigation', { name: 'Workspace tools' })).toBeVisible();
  });

  it('shares H1 from History, reuses it, then reopens on the inspected H2 base even when the branch is at H3', async () => {
    enableComposeActivity();
    const view = activityMocks.value!.view!;
    view.basis = { ...view.basis, refHead: 'H2' };
    view.synchronization = { required: true, currentRefHead: 'H3' };
    loadShareCommit.mockImplementation(async (hash, project_id) => ({
      project_id,
      hash,
      branch: 'main',
      content: { trees: [], relations: [] },
    }));
    sourceGenerationMocks.input = 'Unsent';
    renderCompose();
    openInspector();
    selectDraftTool('History');
    fireEvent.click(screen.getByRole('button', { name: 'Open earlier Commit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Share card' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Copy version link' })).toBeEnabled()
    );
    expect(loadShareCommit).toHaveBeenCalledExactlyOnceWith('sha256:historical', 'proj_1');
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'New tab' }), { button: 0 });
    fireEvent.click(screen.getByRole('button', { name: 'Share card' }));
    expect(screen.getAllByRole('tab', { name: 'Share card' })).toHaveLength(1);
    expect(loadShareCommit).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Close Share card tab' }));
    selectDraftTool('Share card');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Copy version link' })).toBeEnabled()
    );
    expect(loadShareCommit).toHaveBeenLastCalledWith('H2', 'proj_1');
    expect(screen.getByRole('textbox', { name: 'Workspace instruction' })).toHaveValue('Unsent');
  });
  it('only reads when opening Review from New tab and never replaces a pinned snapshot on a draft update', async () => {
    enableComposeActivity();
    const view = activityMocks.value!.view!;
    view.hasChanges = true;
    const { refreshActivity } = renderCompose();
    openInspector();
    selectDraftTool('Review');
    expect(screen.getByText(/Choose Review changes above/)).toBeVisible();
    expect(schemaEditingMocks.hasPendingEdit).not.toHaveBeenCalled();
    activityMocks.value!.view = { ...view, fixedReview: { snapshotId: 'rvs_old', number: '7' } };
    refreshActivity();
    expect(await screen.findByRole('region', { name: 'Pinned review' })).toHaveTextContent(
      'rvs_old'
    );
    activityMocks.value!.view = { ...view, fixedReview: { snapshotId: 'rvs_new', number: '8' } };
    refreshActivity();
    expect(screen.getByRole('region', { name: 'Pinned review' })).toHaveTextContent('rvs_old');
    fireEvent.click(screen.getByRole('button', { name: 'Edit draft' }));
    expect(screen.getByRole('tab', { name: 'Changes' })).toHaveAttribute('aria-selected', 'true');
    expect(navigationMocks.push).not.toHaveBeenCalled();
  });
  it('keeps the saved Draft preview beside Compose and remembers its view across tool switches', () => {
    enableComposeActivity();
    const view = activityMocks.value!.view!;
    view.base = { title: 'First plan' };
    view.current = { title: 'Learning plan' };
    view.netDiff = [
      { nodeId: 'title', path: 'title', before: 'First plan', after: 'Learning plan' },
    ];
    sourceGenerationMocks.input = 'Continue writing here';
    renderCompose();
    fireEvent.click(screen.getByRole('button', { name: 'Open Draft' }));
    selectDraftTool('Draft preview');
    const panel = within(screen.getByRole('complementary', { name: 'Generated changes' }));
    const preview = panel.getByRole('region', { name: 'Workspace Review' });
    expect(within(preview).getByLabelText('Workspace review structure')).toHaveTextContent(
      'Learning plan'
    );
    expect(screen.getByRole('textbox', { name: 'Workspace instruction' })).toBeVisible();
    expect(screen.queryByRole('tablist', { name: 'Workspace stage' })).toBeNull();
    const views = within(within(preview).getByRole('navigation', { name: 'Review views' }));
    fireEvent.click(views.getByRole('button', { name: 'Preview' }));
    expect(within(preview).getByLabelText('Rendered result')).toHaveTextContent('Learning plan');
    fireEvent.click(views.getByRole('button', { name: 'YAML' }));
    selectDraftTool('Structure');
    expect(preview).not.toBeVisible();
    selectDraftTool('Draft preview');
    expect(views.getByRole('button', { name: 'YAML' })).toHaveAttribute('aria-current', 'page');
    expect(navigationMocks.replace).not.toHaveBeenCalled();
    expect(navigationMocks.push).not.toHaveBeenCalled();
    fireEvent.click(within(preview).getByRole('button', { name: 'Back to chat' }));
    expect(preview).not.toBeVisible();
    expect(screen.getByRole('textbox', { name: 'Workspace instruction' })).toHaveValue(
      'Continue writing here'
    );
  });

  it('searches above Open and takes an uncommitted card to its Draft details', () => {
    enableComposeActivity();
    activityMocks.value!.view!.base = { title: 'Old title' };
    activityMocks.value!.view!.current = { title: 'Learning plan' };
    activityMocks.value!.view!.netDiff = [
      { nodeId: 'title', path: 'title', before: 'Old title', after: 'Learning plan' },
    ];
    renderCompose();
    fireEvent.click(screen.getByRole('button', { name: 'Open Draft' }));
    const input = screen.getByRole('searchbox', { name: 'Search change cards' });
    const open = screen.getByRole('navigation', { name: 'Workspace tools' });
    expect(input.compareDocumentPosition(open) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.change(input, { target: { value: 'learning title' } });
    fireEvent.click(
      within(screen.getByRole('region', { name: 'Current draft' })).getByRole('button')
    );
    expect(screen.getByRole('tab', { name: 'Changes' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('region', { name: 'Selected change details' })).toHaveTextContent(
      'Learning plan'
    );
  });

  it('keeps a repository page mounted across tab switches without leaving the conversation', () => {
    sourceGenerationMocks.input = 'Still editing';
    renderCompose();
    fireEvent.click(screen.getByRole('button', { name: 'Open Draft' }));
    const repository = within(screen.getByRole('navigation', { name: 'Repository views' }));
    expect(repository.getAllByRole('button').map((tile) => tile.textContent)).toEqual([
      'State',
      'Schema',
      'Run',
      'Pull requests',
      'Community',
      'Settings',
    ]);
    fireEvent.click(repository.getByRole('button', { name: 'Schema' }));
    expect(screen.getByRole('tab', { name: 'Schema' })).toHaveFocus();
    const frame = screen.getByTitle('Schema page');
    expect(frame).toBeVisible();
    const page = document.implementation.createHTMLDocument();
    Object.defineProperty(frame, 'contentDocument', { value: page });
    fireEvent.load(frame);
    expect(page.documentElement.dataset.workspacePanel).toBe('content');
    expect(document.documentElement.dataset.workspacePanel).toBeUndefined();
    expect(screen.queryByRole('button', { name: 'Reload page' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show page controls' }));
    expect(page.documentElement.dataset.workspacePanel).toBe('tools');
    expect(screen.getByRole('button', { name: 'Reload page' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Hide page controls' }));
    expect(page.documentElement.dataset.workspacePanel).toBe('content');
    selectDraftTool('History');
    expect(frame).not.toBeVisible();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'New tab' }), { button: 0 });
    fireEvent.click(
      within(screen.getByRole('navigation', { name: 'Repository views' })).getByRole('button', {
        name: 'Schema',
      })
    );
    expect(screen.getAllByRole('tab', { name: 'Schema' })).toHaveLength(1);
    expect(screen.getByTitle('Schema page')).toBe(frame);
    expect(frame).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Close Schema tab' }));
    expect(frame).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'History' })).toHaveFocus();
    expect(screen.getByRole('textbox', { name: 'Workspace instruction' })).toHaveValue(
      'Still editing'
    );
    expect(navigationMocks.push).not.toHaveBeenCalled();
  });

  it('honors unsaved editor changes when closing a repository tab', () => {
    renderCompose();
    fireEvent.click(screen.getByRole('button', { name: 'Open Draft' }));
    const repository = within(screen.getByRole('navigation', { name: 'Repository views' }));
    fireEvent.click(repository.getByRole('button', { name: 'Schema' }));
    const frame = screen.getByTitle<HTMLIFrameElement>('Schema page');
    frame.contentWindow!.addEventListener('beforeunload', (event) => event.preventDefault());
    const confirm = vi
      .spyOn(window, 'confirm')
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    try {
      const close = screen.getByRole('button', { name: 'Close Schema tab' });
      fireEvent.click(close);
      expect(frame).toBeVisible();
      fireEvent.click(close);
      expect(frame).not.toBeInTheDocument();
      expect(confirm).toHaveBeenCalledTimes(2);
    } finally {
      confirm.mockRestore();
    }
  });

  it('opens tools inside Draft and returns to the same chat and its header on close', async () => {
    sourceGenerationMocks.input = 'Still editing';
    renderCompose();
    const chat = within(screen.getByRole('region', { name: 'Workspace AI chat' }));
    const composer = chat.getByRole('textbox', { name: 'Workspace instruction' });
    const draftButton = chat.getByRole('button', { name: 'Open Draft' });
    expect(screen.queryByRole('tab', { name: 'New tab' })).toBeNull();
    fireEvent.click(draftButton);
    selectDraftTool('Structure');
    const structure = screen.getByRole('region', { name: 'Current Draft' });
    expect(composer).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Expand Draft to page' }));
    expect(composer).not.toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Show chat alongside Draft' }));
    expect(screen.getByRole('region', { name: 'Current Draft' })).toBe(structure);
    fireEvent.click(screen.getByRole('button', { name: 'Close Draft' }));
    await waitFor(() => expect(draftButton).toHaveFocus());
    expect(chat.getByRole('textbox', { name: 'Workspace instruction' })).toBe(composer);
    expect(composer).toHaveValue('Still editing');
    expect(screen.queryByRole('tab', { name: 'New tab' })).toBeNull();
  });

  function renderResizableCompose() {
    return {
      ...renderCompose(),
      splitter: screen.getByRole('separator', { name: 'Resize conversation panel' }),
    };
  }

  it('marks every descendant of an added array as added without changing an unchanged sibling', () => {
    const baseline = {
      trees: [{ key: 'candidate', slots: { existing: ['same'] }, children: [] }],
      relations: [],
    };
    const head = {
      trees: [
        {
          key: 'candidate',
          slots: { existing: ['same'], inputs: ['new', { nested: ['deep'] }] },
          children: [],
        },
      ],
      relations: [],
    };
    const rows = buildWorkspaceReviewStructureRows(
      buildStatePointRows(head),
      buildStructuredStateDiff({ baseline, head, includeEmptyArrayParent: true })
    );
    const descendants = rows.filter((row) => row.path.startsWith('candidate/inputs/'));
    expect(descendants.length).toBeGreaterThan(2);
    for (const row of descendants) {
      expect(row.diff).toMatchObject({
        kind: 'added',
        exact: true,
        beforeValue: '—',
        afterValue: row.value,
      });
    }
    expect(rows.find((row) => row.path === 'candidate/existing/0')?.diff).toBeUndefined();
  });

  it.each([
    {
      before: ['old'],
      after: ['new'],
      path: '0',
      kind: 'modified',
      beforeValue: 'old',
      afterValue: 'new',
    },
    {
      before: [],
      after: [{ name: 'new' }],
      path: '0/name',
      kind: 'added',
      beforeValue: '—',
      afterValue: 'new',
    },
    {
      before: ['same'],
      after: ['same', 'same'],
      path: '1',
      kind: 'added',
      beforeValue: 'No value recorded',
      afterValue: 'same',
    },
    {
      before: [{ name: 'old', keep: 'same' }],
      after: [{ name: 'new', keep: 'same' }],
      path: '0/name',
      kind: 'modified',
      beforeValue: 'old',
      afterValue: 'new',
    },
    {
      before: ['old', 'removed'],
      after: ['new'],
      path: '1',
      kind: 'removed',
      beforeValue: 'removed',
      afterValue: 'No value recorded',
    },
    {
      before: ['old'],
      after: [{ name: 'new' }],
      path: '0/name',
      kind: 'added',
      beforeValue: 'No value recorded',
      afterValue: 'new',
    },
  ])('maps array descendants by path: $before -> $after', ({
    before,
    after,
    path,
    kind,
    beforeValue,
    afterValue,
  }) => {
    const content = (inputs: unknown[]) => ({
      trees: [{ key: 'candidate', slots: { inputs }, children: [] }],
      relations: [],
    });
    const baseline = content(before);
    const head = content(after);
    const rows = buildWorkspaceReviewStructureRows(
      buildStatePointRows(head),
      buildStructuredStateDiff({ baseline, head, includeEmptyArrayParent: true })
    );
    if (before.length === 0)
      expect(rows.find((row) => row.path === 'candidate/inputs')?.diff).toMatchObject({
        kind: 'modified',
        beforeValue: '[]',
        afterValue: '- name: new',
        exact: true,
      });
    expect(rows.find((row) => row.path === `candidate/inputs/${path}`)?.diff).toMatchObject({
      kind,
      beforeValue,
      afterValue,
      exact: true,
    });
    if (before[0] === 'same')
      expect(rows.find((row) => row.path === 'candidate/inputs/0')?.diff).toBeUndefined();
    expect(rows.find((row) => row.path === 'candidate/inputs/0/keep')?.diff).toBeUndefined();
  });

  it('opens Review without checking or applying a saved Schema candidate', () => {
    enableComposeActivity();
    schemaEditingMocks.hasPendingEdit.mockResolvedValue(true);
    const candidate = { ...getProjectWorkspaceStarterCandidate('proj_1'), revision: 4 };
    render(
      <WorkspaceComposeReviewSurface
        candidate={candidate}
        controller={
          {
            candidate,
            isBusy: false,
            materialSources: [],
            prefillAssistant: schemaDiscussion,
          } as unknown as WorkspaceComposeReviewController
        }
      />
    );
    showLauncher();
    selectDraftTool('Review');
    expect(screen.getByRole('tab', { name: 'Review', selected: true })).toBeVisible();
    expect(schemaEditingMocks.hasPendingEdit).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: 'Edit Workspace Draft' })).not.toBeInTheDocument();
  });

  it.each([
    'prepare',
    'existing',
    'newer draft',
    'changed schema',
    'existing with newer content',
    'existing with moved branch',
    'existing with changed binding',
    'superseded snapshot',
  ] as const)('starts a fixed Content Review from Compose using the inspected revision (%s)', async (scenario) => {
    enableComposeActivity();
    const view = activityMocks.value!.view!;
    const candidate = {
      ...getProjectWorkspaceStarterCandidate('proj_1'),
      revision: view.workspaceRevision,
    };
    view.hasChanges = true;
    const staleExisting =
      scenario === 'existing with newer content' ||
      scenario === 'existing with moved branch' ||
      scenario === 'existing with changed binding' ||
      scenario === 'superseded snapshot';
    if (scenario === 'existing' || staleExisting) {
      view.fixedReview = { snapshotId: 'rvs_existing', number: '3' };
      const current = structuredClone(view);
      if (scenario === 'existing with newer content') current.workspaceRevision++;
      if (scenario === 'existing with moved branch')
        current.synchronization = { currentRefHead: 'new-branch-head', required: true };
      if (scenario === 'existing with changed binding')
        current.currentSchema = {
          status: 'unbound',
          schemaHash: null,
          definition: null,
          bindings: [],
        };
      if (scenario === 'superseded snapshot') current.fixedReview = { snapshotId: 'rvs_newer' };
      activityMocks.value!.readCurrentDraft = vi.fn().mockResolvedValue(current);
    }
    if (scenario === 'newer draft')
      activityMocks.value!.newActivity = { ...view, workspaceRevision: view.workspaceRevision + 1 };
    if (scenario === 'changed schema') {
      schemaEditingMocks.hasPendingEdit.mockResolvedValue(true);
      schemaEditingMocks.read.mockResolvedValue({
        unapplied: true,
        edit: { candidateId: 'updated', revision: 2 },
        preview: { workspace: { revision: view.workspaceRevision } },
      });
    }
    const prepareReview = vi.fn(async (prepared) => {
      prepared({
        projectId: candidate.projectId,
        workspaceId: candidate.id,
        snapshotId: 'rvs_new',
        review: { precondition: { refName: 'main' } },
      });
      return true;
    });
    render(
      <WorkspaceComposeReviewSurface
        candidate={candidate}
        controller={
          {
            candidate,
            isBusy: false,
            materialSources: [],
            review: { deterministicValidation: null, view: null },
            scenarios: { options: [] },
            prepareReview,
          } as unknown as WorkspaceComposeReviewController
        }
      />
    );
    expect(prepareReview).not.toHaveBeenCalled();
    const start = screen.getByRole('button', {
      name:
        scenario === 'newer draft'
          ? 'Inspect draft'
          : view.fixedReview
            ? 'Open review'
            : 'Review changes',
    });
    if (scenario === 'newer draft')
      expect(start).toHaveAccessibleDescription('A newer draft is available.');
    await act(async () => {
      fireEvent.click(start);
      fireEvent.click(start);
    });
    if (scenario === 'newer draft') {
      expect(screen.getByRole('tab', { name: 'Draft preview', selected: true })).toBeVisible();
      expect(prepareReview).not.toHaveBeenCalled();
    } else if (scenario === 'changed schema') {
      expect(schemaEditingMocks.read).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('button', { name: 'Inspect draft' })).toHaveAccessibleDescription(
        /Schema candidate changed/
      );
      expect(prepareReview).not.toHaveBeenCalled();
      expect(navigationMocks.push).not.toHaveBeenCalled();
    } else if (staleExisting) {
      expect(
        await screen.findByRole('button', { name: 'Inspect draft' })
      ).toHaveAccessibleDescription(/Draft or branch changed/);
      expect(prepareReview).not.toHaveBeenCalled();
      expect(navigationMocks.push).not.toHaveBeenCalled();
      expect(navigationMocks.replace).not.toHaveBeenCalled();
    } else {
      expect(await screen.findByRole('region', { name: 'Pinned review' })).toHaveTextContent(
        scenario === 'existing' ? 'rvs_existing' : 'rvs_new'
      );
      expect(screen.getByRole('tab', { name: 'Review' })).toHaveAttribute('aria-selected', 'true');
      expect(navigationMocks.push).not.toHaveBeenCalled();
      expect(navigationMocks.replace).not.toHaveBeenCalled();
      expect(screen.queryByRole('tab', { name: 'Draft preview', selected: true })).toBeNull();
      if (scenario === 'prepare')
        expect(prepareReview).toHaveBeenCalledExactlyOnceWith(expect.any(Function), view);
      else {
        expect(prepareReview).not.toHaveBeenCalled();
        expect(screen.queryByRole('button', { name: 'Open review' })).toBeNull();
        selectDraftTool('Changes');
        expect(screen.getByRole('button', { name: 'Open review' })).toBeEnabled();
        expect(prepareReview).not.toHaveBeenCalled();
      }
    }
  });

  it.each([
    ['refresh failed', 'The saved draft could not be refreshed.'],
    ['saved changes', 'The saved changes need to be reloaded.'],
    ['schema unavailable', 'The saved Schema could not be checked.'],
  ])('explains why the draft needs inspection (%s)', (reason, explanation) => {
    enableComposeActivity();
    activityMocks.value!.view!.hasChanges = true;
    if (reason === 'refresh failed') activityMocks.value!.error = 'Refresh failed';
    if (reason === 'saved changes') activityMocks.value!.awaitingPublishRefresh = true;
    if (reason === 'schema unavailable') savedSchemaMock.error = 'Candidate unavailable';
    renderCompose();
    const inspect = screen.getByRole('button', { name: 'Inspect draft' });
    expect(inspect).toHaveAccessibleDescription(explanation);
    fireEvent.click(inspect);
    expect(schemaEditingMocks.hasPendingEdit).not.toHaveBeenCalled();
    expect(navigationMocks.push).not.toHaveBeenCalled();
  });

  it('moves Draft structure and commit history into the right-side workspace tools', () => {
    renderCompose();
    expect(screen.queryByRole('navigation', { name: 'Workspace tools' })).not.toBeInTheDocument();
    openInspector();
    expect(screen.queryByRole('region', { name: 'Workspace chat list' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Expand conversation panel' }));
    const sidebar = screen.getByRole('complementary', { name: 'Workspace conversations' });
    expect(within(sidebar).getByRole('region', { name: 'Workspace chat list' })).toBeVisible();
    expect(
      within(sidebar).queryByRole('region', { name: 'Current Draft' })
    ).not.toBeInTheDocument();
    selectDraftTool('Structure');
    expect(screen.getByRole('region', { name: 'Current Draft' })).toBeVisible();
    selectDraftTool('History');
    const graph = screen.getByRole('region', { name: 'Commit graph' });
    expect(graph).toHaveTextContent('Graph for proj_1 · main');
    fireEvent.click(within(sidebar).getByRole('button', { name: 'Collapse conversation panel' }));
    expect(screen.getByRole('region', { name: 'Commit graph' })).toBeVisible();
  });

  it('keeps an earlier reply pinned through later edits, tool switches and a return to Chat', async () => {
    enableComposeActivity();
    const activity = activityMocks.value!;
    const action = (id: string, revision: number, timeout: number) => ({
      actionId: id,
      sequence: revision,
      channel: 'assistant' as const,
      actor: { id: 'service:assistant', kind: 'service' as const },
      publishedAt: '2026-12-14T00:00:00Z',
      beforeRevision: revision - 1,
      afterRevision: revision,
      operations: [{ set: { path: 'timeout', value: timeout } }],
      generation: { transitionId: 'candidate-' + id, preparationDigest: id, preparation: {} },
    });
    const first = action('first', 1, 60);
    const second = action('second', 2, 90);
    const earlier = { nodeId: 'timeout', path: 'timeout', before: 30, after: 60 };
    activity.actions = [second, first];
    activity.cards = { first: [earlier], second: [{ ...earlier, before: 60, after: 90 }] };
    Object.assign(activity.view!, {
      actions: activity.actions,
      base: { timeout: 30 },
      current: { timeout: 90 },
      netDiff: [{ ...earlier, after: 90 }],
      compositionRevision: 2,
    });
    sourceGenerationMocks.messages = [first, second].map(({ actionId, generation }) => ({
      id: 'assistant-' + actionId,
      role: 'assistant',
      content: 'Proposed changes.',
      rings: {
        workspace_assistant: {
          operations: [
            {
              type: 'operation',
              operationId: 'op-' + actionId,
              name: 'requestProposal',
              result: { transitionId: generation.transitionId },
            },
          ],
        },
      },
    }));
    sourceGenerationMocks.input = 'Unsent follow-up';
    recoverReply.mockResolvedValue({
      status: 'published',
      operationId: 'op-first',
      transitionId: 'candidate-first',
      actionId: 'first',
      changes: { action: first, cards: [earlier] },
    });
    renderCompose();
    const original = screen.getAllByRole('button', { name: /This reply/ })[0]!;
    fireEvent.click(original);
    const details = within(screen.getByRole('region', { name: 'This reply' }));
    expect(await details.findByText('60')).toBeVisible();
    expect(details.getByText('30')).toBeVisible();
    expect(details.queryByText('90')).toBeNull();
    expect(recoverReply).toHaveBeenCalledWith(
      'proj_1',
      expect.any(String),
      'op-first',
      expect.any(AbortSignal)
    );
    fireEvent.click(details.getByRole('button', { name: 'All changes' }));
    expect(screen.getByRole('tab', { name: 'All changes' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(screen.getByRole('region', { name: 'All draft changes' })).toHaveTextContent('90');
    fireEvent.click(original);
    expect(screen.getAllByRole('tab', { name: 'Reply details' })).toHaveLength(1);
    fireEvent.click(details.getByRole('button', { name: 'Back to chat' }));
    await waitFor(() => expect(original).toHaveFocus());
    expect(screen.getByRole('textbox', { name: 'Workspace instruction' })).toHaveValue(
      'Unsent follow-up'
    );
    expect(activity.publishCandidate).not.toHaveBeenCalled();
  });

  it('checks older replies outside the loaded activity page without substituting a different receipt', async () => {
    enableComposeActivity();
    sourceGenerationMocks.messages = [
      {
        id: 'old-turn',
        role: 'assistant',
        content: 'Proposed a change.',
        rings: {
          workspace_assistant: {
            operations: [
              {
                type: 'operation',
                name: 'requestProposal',
                operationId: 'op',
                result: { transitionId: 'old' },
              },
            ],
          },
        },
      },
    ];
    recoverReply
      .mockResolvedValueOnce({
        operationId: 'op',
        status: 'published',
        transitionId: 'other',
        changes: { action: { actionId: 'wrong' }, cards: [] },
      })
      .mockResolvedValueOnce({ operationId: 'op', status: 'candidate', transitionId: 'old' });
    renderCompose();
    fireEvent.click(screen.getByRole('button', { name: 'Check proposal receipt' }));
    expect(await screen.findByText(/original receipt could not be verified/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Retry receipt' }));
    expect(await screen.findByText(/No Draft save was found/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Apply to Draft' })).toBeNull();
    expect(activityMocks.value!.publishCandidate).not.toHaveBeenCalled();
  });

  function renderCompose(
    candidate = getProjectWorkspaceStarterCandidate('proj_1'),
    assistantPrefill?: string
  ) {
    if (!activityMocks.value) enableComposeActivity();
    const surface = () => (
      <WorkspaceComposeReviewSurface
        candidate={candidate}
        controller={
          {
            candidate,
            isBusy: false,
            materialSources: [],
            review: { deterministicValidation: null, view: null },
            scenarios: { options: [] },
            prefillAssistant: schemaDiscussion,
            assistantPrefill,
          } as unknown as WorkspaceComposeReviewController
        }
      />
    );
    const rendered = render(surface());
    return { ...rendered, refreshActivity: () => rendered.rerender(surface()) };
  }

  it('connects the Draft preview tab to its panel and keeps the conversation through keyboard navigation', async () => {
    renderCompose();
    const input = screen.getByRole('textbox', { name: 'Workspace instruction' });
    openInspector();
    selectDraftTool('Draft preview');
    const preview = screen.getByRole('tab', { name: 'Draft preview', selected: true });
    const changes = screen.getByRole('tab', { name: 'Changes' });
    const panel = screen.getByRole('tabpanel', { name: 'Draft preview' });
    expect(preview).toHaveAttribute('aria-controls', panel.id);
    expect(panel).toHaveAttribute('aria-labelledby', preview.id);
    expect(preview).toHaveFocus();
    fireEvent.keyDown(preview, { key: 'ArrowLeft' });
    await waitFor(() => expect(changes).toHaveFocus());
    expect(changes).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(changes, { key: 'ArrowRight' });
    await waitFor(() => expect(preview).toHaveFocus());
    expect(preview).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('textbox', { name: 'Workspace instruction' })).toBe(input);
  });

  it.each([
    0, 1,
  ])('shows a saved Schema candidate separately from %i Content changes without adopting it', (count) => {
    enableComposeActivity();
    savedSchemaMock.candidate = {
      candidateId: 'schema-edit',
      revision: 4,
    } as StudioSchemaEditCandidate;
    activityMocks.value!.view!.base = { title: 'Before' };
    activityMocks.value!.view!.current = { title: count ? 'After' : 'Before' };
    activityMocks.value!.view!.netDiff = count
      ? [{ nodeId: 'title', path: 'title', before: 'Before', after: 'After' }]
      : [];
    renderCompose();
    const draft = screen.getByRole('button', { name: 'Open Draft' });
    const description = `${count} Content change${count === 1 ? '' : 's'} · Schema candidate r4`;
    expect(draft).toHaveAccessibleDescription(description);
    expect(draft).toHaveAttribute('title', description);
    expect(within(draft).getByText('Schema candidate r4')).toBeVisible();
    if (count) expect(within(draft).getByText(String(count))).toBeVisible();
    else expect(within(draft).queryByText('0')).not.toBeInTheDocument();
    openInspector();
    expect(screen.getByRole('region', { name: 'Saved Schema candidate' })).toHaveTextContent(
      'Saved · not applied'
    );
    expect(
      screen.getByText(`${count} Content change${count === 1 ? '' : 's'}`, {
        selector: 'span[title="Proposed changes"]',
      })
    ).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'View Schema status', exact: true }));
    expect(screen.getByRole('button', { name: 'Schema', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(screen.getByRole('region', { name: 'Saved Schema candidate' })).toHaveTextContent(
      'Schema candidate r4'
    );
    expect(screen.queryByRole('button', { name: 'View Schema status' })).not.toBeInTheDocument();
    expect(activityMocks.value!.publish).not.toHaveBeenCalled();
    expect(schemaEditingMocks.hasPendingEdit).not.toHaveBeenCalled();
  });

  it('distinguishes loading and failed Schema status from having no candidate', () => {
    savedSchemaMock.loading = true;
    const pending = renderCompose();
    openInspector();
    expect(
      screen.getByText('Checking saved Schema…', { selector: 'div:not([hidden]) > output' })
    ).toBeInTheDocument();
    pending.unmount();
    savedSchemaMock.loading = false;
    savedSchemaMock.error = 'Read unavailable';
    renderCompose();
    openInspector();
    expect(screen.getByRole('alert')).toHaveTextContent('Saved Schema status unavailable');
    fireEvent.click(screen.getByRole('button', { name: 'Retry Schema status' }));
    expect(savedSchemaMock.refresh).toHaveBeenCalledOnce();
  });

  it('opens a separate shared Details card for each recorded operation field and closes it on access loss', () => {
    enableComposeActivity();
    const after = { acceptance: 'Remind users', priority: 'should', title: 'Learning reminder' };
    const path = 'requirements/learning_reminder';
    const card = { nodeId: 'reminder', path, after };
    const action = {
      actionId: 'a1',
      sequence: 1,
      channel: 'assistant' as const,
      actor: { id: 'service:t3x-proposal-generator', kind: 'service' as const },
      publishedAt: '2026-10-29T00:00:00Z',
      beforeRevision: 0,
      afterRevision: 1,
      operations: [{ set: { path, value: after } }],
      reason: 'Add a learning reminder',
    };
    activityMocks.value!.actions = [action];
    activityMocks.value!.cards = { a1: [card] };
    activityMocks.value!.view!.current = { requirements: { learning_reminder: after } };
    activityMocks.value!.view!.netDiff = [card];
    activityMocks.value!.operationItems = [
      {
        actionId: 'a1',
        sequence: 1,
        index: 1,
        name: 'set',
        path,
        fields: Object.entries(after).map(([field, value]) => ({
          op: 'set' as const,
          path: `${path}/${field}`,
          after: value,
        })),
      },
    ];
    const { refreshActivity } = renderCompose();
    openInspector();
    fireEvent.click(screen.getByRole('tab', { name: 'All changes' }));
    selectDraftTool('Structure');
    const tree = within(screen.getByRole('region', { name: 'Current Draft' }));
    fireEvent.click(tree.getByRole('button', { name: 'Content requirements/learning_reminder' }));
    for (const [field, value] of Object.entries(after)) {
      const row = tree.getByRole('button', { name: `Select content ${path}/${field}` });
      fireEvent.click(row);
      const details = within(tree.getByRole('complementary', { name: 'Structure details' }));
      expect(row).toHaveAttribute('aria-pressed', 'true');
      expect(sourceGenerationMocks.options?.workspaceAssistant?.selectedPath).toBe(
        `${path}/${field}`
      );
      expect(details.getByRole('region', { name: 'Current Draft value' })).toHaveTextContent(value);
      expect(details.getByText('Selected action · A1 · YOp 1')).toBeVisible();
      expect(screen.getByRole('tab', { name: 'Structure', exact: true })).toHaveAttribute(
        'aria-selected',
        'true'
      );
    }
    fireEvent.click(tree.getByRole('button', { name: 'Close structure details' }));
    expect(sourceGenerationMocks.options?.workspaceAssistant?.selectedPath).toBeUndefined();
    selectDraftTool('Changes');
    fireEvent.click(screen.getByText('Recorded operations'));
    fireEvent.click(screen.getByText(/P-01 · YOp 1/));
    for (const [field, value] of Object.entries(after)) {
      fireEvent.click(screen.getByRole('button', { name: `Inspect ${field}: ${path}/${field}` }));
      const details = screen.getByRole('region', { name: 'Selected field details' });
      expect(
        within(details).getByRole('heading', { name: new RegExp(`^${field}$`, 'i') })
      ).toBeVisible();
      const currentValue = within(details).getByRole('region', { name: 'Current Draft value' });
      expect(currentValue).toHaveTextContent(value);
      for (const other of Object.values(after).filter((entry) => entry !== value))
        expect(currentValue).not.toHaveTextContent(other);
      expect(within(details).getByText('Selected action · A1 · YOp 1')).toBeVisible();
      fireEvent.click(screen.getByRole('button', { name: 'Back to changes' }));
    }
    fireEvent.click(screen.getByRole('button', { name: `Inspect title: ${path}/title` }));
    expect(screen.getByRole('region', { name: 'Selected change details' })).toHaveTextContent(
      after.title
    );
    const activity = activityMocks.value!;
    const inspected = activity.view;
    activity.view = null;
    activity.actions = [];
    activity.cards = {};
    activity.operationItems = [];
    activity.error = 'Workspace access revoked';
    refreshActivity();
    expect(screen.queryByRole('region', { name: 'Selected change details' })).toBeNull();
    const changes = screen.getByRole('region', { name: 'Generated card list' });
    expect(within(changes).getByRole('alert')).toHaveTextContent('Workspace access revoked');
    expect(screen.queryByText(after.title, { exact: true })).toBeNull();
    activity.view = inspected;
    activity.error = null;
    refreshActivity();
    expect(screen.queryByRole('region', { name: 'Selected change details' })).toBeNull();
  });

  it('restores the change scope but ignores a retired stage preference unless there is an explicit preview link', () => {
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    const first = renderCompose();
    openInspector();
    fireEvent.click(screen.getByRole('tab', { name: 'All changes' }));
    selectDraftTool('Draft preview');
    first.unmount();
    localStorage.setItem(`t3x.workspace-view:proj_1:${candidate.id}:mode`, 'review');
    const returned = renderCompose();
    expect(screen.getByRole('textbox', { name: 'Workspace instruction' })).toBeVisible();
    expect(screen.queryByRole('tab', { name: 'Draft preview', selected: true })).toBeNull();
    openInspector();
    expect(screen.getByRole('tab', { name: 'All changes' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    returned.unmount();
    navigationMocks.searchParams = new URLSearchParams('workspaceMode=review');
    renderCompose();
    expect(screen.getByRole('tab', { name: 'Draft preview', selected: true })).toBeVisible();
  });

  it('remembers the selected Review view, including when the Review URL has no pane', () => {
    enableComposeActivity();
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    const key = `t3x.workspace-view:proj_1:${candidate.id}:review`;
    const controller = {
      candidate,
      review: { deterministicValidation: null, view: null },
      scenarios: { options: [] },
      isBusy: false,
      materialSources: [],
    } as unknown as WorkspaceComposeReviewController;
    localStorage.setItem(key, 'yaml');
    navigationMocks.searchParams = new URLSearchParams('workspaceMode=review');
    const ui = <WorkspaceComposeReviewSurface candidate={candidate} controller={controller} />;
    const first = render(ui);
    expect(screen.getByRole('button', { name: 'YAML', exact: true })).toHaveAttribute(
      'aria-current',
      'page'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Preview', exact: true }));
    expect(localStorage.getItem(key)).toBe('rendered');
    first.unmount();
    const returned = render(ui);
    expect(screen.getByRole('button', { name: 'Preview', exact: true })).toHaveAttribute(
      'aria-current',
      'page'
    );
    navigationMocks.searchParams = new URLSearchParams('workspaceMode=review&reviewPane=changes');
    returned.rerender(
      <WorkspaceComposeReviewSurface candidate={candidate} controller={controller} />
    );
    expect(screen.getByRole('button', { name: 'Structure', exact: true })).toHaveAttribute(
      'aria-current',
      'page'
    );
    expect(localStorage.getItem(key)).toBe('rendered');
  });

  function enableComposeActivity(createAssistantConversation = vi.fn()) {
    activityMocks.value = {
      enabled: true,
      loading: false,
      error: null,
      view: {
        schema: 't3x.application/workspace-authoring-view/v1',
        projectionVersion: 1,
        workspaceRevision: 1,
        compositionRevision: 1,
        basis: { refName: 'main', refHead: null, baseDigest: 'base' },
        actions: [],
        selected: null,
        current: {},
        netDiff: [],
        node: null,
        nextBeforeSequence: null,
      },
      actions: [],
      cards: {},
      cursor: null,
      node: null,
      nodeLoading: false,
      nodeError: null,
      nodeCursor: null,
      notice: null,
      newActivity: null,
      compositionRevision: 1,
      workspaceRevision: 1,
      basis: { refName: 'main', refHead: null, baseDigest: 'base' },
      refresh: vi.fn(),
      loadOlder: vi.fn(),
      loadLatest: vi.fn(),
      inspectNode: vi.fn(),
      selectActionNode: vi.fn(),
      loadOlderNode: vi.fn(),
      publish: vi.fn(),
      publishCandidate: vi.fn(),
      createAssistantConversation,
    } as unknown as ReturnType<typeof useComposeActivity>;
  }

  it('removes the inspected Content node and retries a confirmed read without guarding an empty working copy', async () => {
    enableComposeActivity();
    const activity = activityMocks.value!;
    activity.view!.current = { title: 'old value' };
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    const refreshFromServer = vi.fn().mockResolvedValue(undefined);
    const controller = {
      candidate,
      isBusy: false,
      materialSources: [],
      review: {},
      scenarios: { options: [] },
      refreshFromServer,
    } as unknown as WorkspaceComposeReviewController;
    const element = () => (
      <WorkspaceComposeReviewSurface candidate={candidate} controller={controller} />
    );
    const { rerender } = render(element());
    openInspector();
    selectDraftTool('Structure');
    const draft = screen.getByRole('region', { name: 'Current Draft' });
    fireEvent.click(within(draft).getByRole('button', { name: 'Select content title' }));
    expect(within(draft).getByRole('button', { name: 'Ask AI' })).toBeVisible();
    activity.awaitingPublishRefresh = true;
    activity.savedWorkspaceRevision = 2;
    activity.loading = true;
    rerender(element());
    expect(draft).toHaveTextContent(/save confirmed/i);
    expect(within(draft).queryByText('old value')).toBeNull();
    expect(within(draft).queryByRole('button', { name: 'Ask AI' })).toBeNull();
    expect(within(draft).queryByText(/Content r1/)).toBeNull();
    activity.loading = false;
    activity.error = 'The refreshed Draft is older than the confirmed save.';
    rerender(element());
    expect(draft).toHaveTextContent(activity.error);
    fireEvent.click(within(draft).getByRole('button', { name: 'Retry refresh' }));
    await waitFor(() => expect(refreshFromServer).toHaveBeenCalledWith(2));
    expect(activity.loadLatest).toHaveBeenCalledWith(true);
    expect(activity.publish).not.toHaveBeenCalled();
    // A subsequent retry can fail after Content was verified and is still on screen.
    activity.awaitingPublishRefresh = false;
    activity.error = 'Unable to revalidate the saved Content';
    rerender(element());
    selectDraftTool('Changes');
    const changes = screen.getByRole('region', { name: 'Generated card list' });
    expect(within(changes).queryByRole('button', { name: 'Retry', exact: true })).toBeNull();
    fireEvent.click(within(changes).getByRole('button', { name: 'Retry refresh' }));
    await waitFor(() => expect(refreshFromServer).toHaveBeenCalledTimes(2));
    expect(activity.loadLatest).toHaveBeenLastCalledWith(true);
    expect(activity.refresh).not.toHaveBeenCalled();
    expect(activity.publish).not.toHaveBeenCalled();
    selectDraftTool('Draft preview');
    expect(screen.queryByRole('dialog', { name: 'Unsaved Content changes' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'Draft preview', selected: true })).toBeVisible();
  });

  it('requires a separate confirmation before resetting the Draft Content', async () => {
    enableComposeActivity();
    const activity = activityMocks.value!;
    activity.actions = [
      {
        actionId: 'generated-content',
        sequence: 1,
        channel: 'assistant',
        actor: { kind: 'service', id: 'service:t3x-proposal-generator' },
        publishedAt: '2026-12-09T00:00:00Z',
        beforeRevision: 0,
        afterRevision: 1,
        operations: [{ set: { path: 'title', value: 'Generated title' } }],
      },
    ];
    activity.prepareReconciliation = vi.fn();
    activity.decideReconciliation = vi.fn().mockResolvedValue(true);
    const schema = { status: 'unbound' as const, schemaHash: null, definition: null, bindings: [] };
    activity.reconciliationPreview = {
      schema: 't3x.application/workspace-reconciliation-preparation/v1',
      preparationDigest: `sha256:${'a'.repeat(64)}`,
      workspaceRevision: 1,
      refName: 'main',
      baseHead: null,
      currentRefHead: null,
      base: {},
      ours: { title: 'Generated title' },
      theirs: {},
      merged: { title: 'Generated title' },
      schemaBase: schema,
      schemaOurs: schema,
      schemaTheirs: schema,
      schemaMerged: schema,
      conflicts: [],
    };

    const { refreshActivity } = renderCompose();
    activity.newActivity = {
      synchronization: { required: true, currentRefHead: 'sha256:latest' },
    } as NonNullable<typeof activity.newActivity>;
    refreshActivity();
    expect(showLauncher().queryByRole('button', { name: 'Reset Draft Content…' })).toBeNull();
    activity.newActivity = null;
    refreshActivity();
    fireEvent.click(showLauncher().getByRole('button', { name: 'Reset Draft Content…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reset Draft Content?' });
    expect(activity.prepareReconciliation).toHaveBeenCalledWith('reset_content');
    expect(activity.decideReconciliation).not.toHaveBeenCalled();
    expect(
      within(dialog).getByText(/the Schema draft, and recorded Reviews are kept/)
    ).toBeVisible();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Reset Content' }));
    await waitFor(() =>
      expect(activity.decideReconciliation).toHaveBeenCalledWith('reset_content')
    );
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
  });

  it('opens branch reconciliation on a separate comparison page', () => {
    enableComposeActivity();
    activityMocks.value!.newActivity = {
      synchronization: { required: true, currentRefHead: 'sha256:latest' },
    } as NonNullable<ReturnType<typeof useComposeActivity>['newActivity']>;
    activityMocks.value!.prepareReconciliation = vi.fn();

    renderCompose();
    fireEvent.click(screen.getByRole('button', { name: 'Preview branch changes' }));

    expect(navigationMocks.push).toHaveBeenCalledWith(
      '/t3x-dev/test-project/workspaces?workspaceReconcile=1',
      { scroll: false }
    );
    expect(activityMocks.value!.prepareReconciliation).not.toHaveBeenCalled();
  });

  it('shows only conflicts on the three-way page and resolves each with one choice', async () => {
    enableComposeActivity();
    const decideReconciliation = vi.fn().mockResolvedValue(true);
    activityMocks.value!.newActivity = {
      synchronization: { required: true, currentRefHead: 'sha256:latest' },
    } as NonNullable<ReturnType<typeof useComposeActivity>['newActivity']>;
    activityMocks.value!.reconciliationPreview = {
      schema: 't3x.application/workspace-reconciliation-preparation/v1',
      preparationDigest: `sha256:${'a'.repeat(64)}`,
      workspaceRevision: 4,
      refName: 'main',
      baseHead: `sha256:${'b'.repeat(64)}`,
      currentRefHead: `sha256:${'c'.repeat(64)}`,
      base: {},
      ours: {},
      theirs: {},
      merged: {},
      conflicts: [
        {
          id: `sha256:${'d'.repeat(64)}`,
          path: '/candidate/product/title',
          scope: 'content',
          kind: 'value',
          base: { source: 'base', present: true, value: 'AI assistant' },
          ours: { source: 'workspace_draft', present: true, value: 'Study assistant' },
          theirs: { source: 'branch', present: true, value: 'AI learning assistant' },
        },
      ],
    };
    activityMocks.value!.reconciliationDeciding = false;
    activityMocks.value!.reconciling = false;
    activityMocks.value!.reconciliationError = null;
    activityMocks.value!.prepareReconciliation = vi.fn();
    activityMocks.value!.decideReconciliation = decideReconciliation;
    navigationMocks.searchParams = new URLSearchParams('workspaceReconcile=1');

    renderCompose();

    expect(screen.getByRole('heading', { name: 'Resolve branch conflicts' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Chat', exact: true })).not.toBeInTheDocument();
    expect(screen.getByText('Base')).toBeVisible();
    expect(screen.getByText('Your Draft')).toBeVisible();
    expect(screen.getByText('Latest branch')).toBeVisible();
    const apply = screen.getByRole('button', { name: 'Validate and apply resolutions' });
    expect(apply).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Keep my value' }));
    fireEvent.click(apply);

    await waitFor(() =>
      expect(decideReconciliation).toHaveBeenCalledWith('resolve', [
        { conflict_id: `sha256:${'d'.repeat(64)}`, choice: 'ours' },
      ])
    );
    await waitFor(() =>
      expect(navigationMocks.push).toHaveBeenCalledWith('/t3x-dev/test-project/workspaces', {
        scroll: false,
      })
    );
  });

  it('identifies the fallback count as operations before the content projection is available', () => {
    enableComposeActivity();
    activityMocks.value!.view = null;
    renderCompose();
    const draft = screen.getByRole('button', { name: 'Open Draft' });
    expect(draft).toHaveAccessibleDescription('0 Draft operations');
    expect(draft).toHaveAttribute('title', '0 Draft operations');
    expect(draft).toHaveTextContent(/^Draft$/);
  });

  it('labels change counts separately from content and Workspace revisions', () => {
    enableComposeActivity();
    activityMocks.value!.compositionRevision = 2;
    activityMocks.value!.view!.workspaceRevision = 7;
    renderCompose();
    const draft = screen.getByRole('button', { name: 'Open Draft' });
    expect(draft).toHaveAccessibleDescription('0 Content changes');
    expect(draft).toHaveTextContent(/^Draft$/);
    expect(screen.getByText('Content r2 · Workspace r7')).toBeInTheDocument();
  });

  it('keeps the target selector in the new chat composer without a workspace header', () => {
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    renderCompose(candidate);
    expect(screen.queryByTitle(candidate.title)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Switch branches/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Change chat target/ })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Open Draft' })).toBeVisible();
  });

  it('switches a new chat to the selected repository and branch without sending or resuming an existing thread', async () => {
    sourceGenerationMocks.input = 'Keep this prompt private';
    const first = renderCompose();
    fireEvent.click(
      screen.getByRole('button', { name: /Change chat target: t3x-dev\/test-project · main/ })
    );
    const form = within(await screen.findByRole('dialog', { name: 'New chat target' }));
    expect(form.queryByRole('option', { name: 'Read-only' })).toBeNull();
    const confirm = form.getByRole('button', { name: 'Switch target' });
    expect(confirm).toBeDisabled();
    fireEvent.change(form.getByLabelText('Repository'), { target: { value: 'proj_2' } });
    expect(form.getByLabelText('Branch')).toHaveValue('');
    expect(confirm).toBeDisabled();
    fireEvent.change(form.getByLabelText('Branch'), { target: { value: 'dev/test' } });
    expect(navigationMocks.push).not.toHaveBeenCalled();
    fireEvent.click(confirm);
    expect(navigationMocks.push).toHaveBeenCalledTimes(1);
    const url = new URL(navigationMocks.push.mock.calls[0][0], 'http://localhost');
    expect(url.pathname).toBe('/chat/workspace');
    expect(url.searchParams.get('project')).toBe('proj_2');
    expect(url.searchParams.get('branch')).toBe('dev/test');
    expect(url.searchParams.get('workspaceMode')).toBe('compose');
    expect(url.searchParams.get('newChat')).toBeTruthy();
    expect(url.searchParams.has('workspace')).toBe(false);
    expect(url.searchParams.has('chat')).toBe(false);
    expect(url.search).not.toContain('prompt');
    first.unmount();

    sourceGenerationMocks.input = '';
    const target = getProjectWorkspaceStarterCandidate('proj_2', [], 'dev/test');
    conversationMocks.value.workspaceChatIds = ['prior'];
    conversationMocks.value.data.conversations = [
      { conversation_id: 'prior', title: 'Prior', project_id: 'proj_2', created_at: '2026-12-15' },
    ];
    const prior = renderCompose(target);
    expect(sourceGenerationMocks.options?.conversationId).toBe('prior');
    expect(screen.queryByRole('button', { name: /Change chat target/ })).toBeNull();
    prior.unmount();
    navigationMocks.searchParams = url.searchParams;
    const destination = renderCompose(target);
    expect(sourceGenerationMocks.options).toMatchObject({
      projectId: 'proj_2',
      workspaceAssistant: { workspaceId: target.id },
      draftKey: expect.any(String),
    });
    expect(sourceGenerationMocks.options?.conversationId).toBeUndefined();
    expect(sourceGenerationMocks.fill).toHaveBeenCalledWith('Keep this prompt private');
    expect(sourceGenerationMocks.send).not.toHaveBeenCalled();
    destination.unmount();
    sourceGenerationMocks.fill.mockClear();
    renderCompose(target);
    expect(sourceGenerationMocks.fill).not.toHaveBeenCalled();
  });

  it('lets a new chat change just the branch and leaves the current workspace unchanged on cancel', async () => {
    renderCompose();
    const open = screen.getByRole('button', { name: /Change chat target/ });
    fireEvent.click(open);
    fireEvent.change(screen.getByLabelText('Branch'), { target: { value: 'feature' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(navigationMocks.push).not.toHaveBeenCalled();
    fireEvent.click(open);
    expect(screen.getByLabelText('Branch')).toHaveValue('main');
    fireEvent.change(screen.getByLabelText('Branch'), { target: { value: 'feature' } });
    fireEvent.click(screen.getByRole('button', { name: 'Switch target' }));
    expect(navigationMocks.push).toHaveBeenCalledWith(
      expect.stringMatching(/^\/chat\/workspace\?.*project=proj_1&branch=feature$/)
    );
    expect(sourceGenerationMocks.send).not.toHaveBeenCalled();
  });
  function accountSidebar(canonicalPath: string | null = '/test-a5/fdasdf') {
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    const origin = {
      project_id: 'proj_2',
      workspace_id: candidate.id,
      branch: 'dev/test',
      project_name: 'fdasdf',
      canonical_path: canonicalPath,
      conversation_id: 'away',
      title: 'AI learning',
      created_at: '2026-12-14',
      archived: false,
    };
    const here = {
      ...origin,
      project_id: 'proj_1',
      project_name: 'dfdas',
      canonical_path: '/test-a5/dfdas',
      branch: 'main',
      conversation_id: 'home',
      title: 'Greeting',
    };
    const archive = vi.fn();
    const remove = vi.fn();
    conversationMocks.value.directory = {
      items: [
        { ...origin, origin },
        { ...here, origin: here },
      ],
      folders: [],
      archive,
      remove,
      loading: false,
      hasMore: false,
    };
    conversationMocks.value.data.conversations = [here];
    conversationMocks.value.workspaceChatIds = ['home'];
    turnPreview.mockReset().mockImplementation(async (project_id, conversation_id) => ({
      turns: [
        {
          project_id,
          conversation_id,
          turn_hash: 'one',
          role: 'user',
          content: 'Message in ' + conversation_id,
        },
      ],
    }));
    renderCompose(candidate);
    return { candidate, origin, archive, remove };
  }

  it('shows only the active blank in Recent when a workspace restored multiple empty drafts', () => {
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    setSessionUser({ id: 'recent-user', name: null, username: null });
    sessionStorage.setItem(
      `t3x-chat-navigation:${JSON.stringify(['recent-user', candidate.projectId, candidate.id])}`,
      JSON.stringify({
        drafts: [{ key: 'blank-one' }, { key: 'blank-two' }],
        selected: { kind: 'conversation', id: 'home' },
      })
    );
    accountSidebar();
    const sidebar = within(screen.getByRole('region', { name: 'Workspace chat list' }));
    const blanks = () => sidebar.queryAllByRole('button', { name: 'New conversation' });
    expect(blanks()).toHaveLength(0);
    const newChat = sidebar.getByRole('button', { name: 'New chat' });
    fireEvent.click(newChat);
    fireEvent.click(newChat);
    expect(sourceGenerationMocks.options?.draftKey).toBe('blank-one');
    expect(blanks()).toHaveLength(1);
    expect(blanks()[0]).toHaveAttribute('aria-current', 'page');
    fireEvent.click(sidebar.getByRole('button', { name: /Greeting.*dfdas/ }));
    expect(blanks()).toHaveLength(0);
    fireEvent.click(newChat);
    expect(sourceGenerationMocks.options?.draftKey).toBe('blank-one');
  });

  it('shows a hover preview on either chat without selecting it and cancels a quick pass', async () => {
    accountSidebar();
    const away = await screen.findByRole('button', { name: /AI learning.*fdasdf/ });
    const local = screen.getByRole('button', { name: /Greeting.*dfdas/ });
    fireEvent.pointerEnter(away, { pointerType: 'mouse' });
    fireEvent.pointerLeave(away);
    fireEvent.pointerEnter(local, { pointerType: 'mouse' });
    expect(turnPreview).not.toHaveBeenCalled();
    expect(await screen.findByText('Message in home')).toBeVisible();
    expect(turnPreview).toHaveBeenCalledTimes(1);
    fireEvent.pointerLeave(local);
    await waitFor(() => expect(screen.queryByText('Message in home')).not.toBeInTheDocument());
    fireEvent.pointerEnter(away, { pointerType: 'mouse' });
    expect(await screen.findByText('Message in away')).toBeVisible();
    expect(turnPreview).toHaveBeenCalledWith(
      'proj_2',
      'away',
      expect.objectContaining({ order: 'desc' })
    );
    expect(navigationMocks.push).not.toHaveBeenCalled();
    expect(sourceGenerationMocks.options?.conversationId).toBe('home');
    fireEvent.click(away);
    expect(screen.queryByText('Message in away')).not.toBeInTheDocument();
    expect(navigationMocks.push).toHaveBeenCalledTimes(1);
  });

  it('ignores synthetic hover until the pointer moves after switching a chat', async () => {
    accountSidebar();
    const away = await screen.findByRole('button', { name: /AI learning.*fdasdf/ });
    const point = { pointerType: 'mouse', clientX: 90, clientY: 120 };
    fireEvent.pointerDown(away, point);
    fireEvent.click(away);
    fireEvent.pointerLeave(away, point);
    fireEvent.pointerEnter(away, point);
    await new Promise((resolve) => setTimeout(resolve, 310));
    expect(turnPreview).not.toHaveBeenCalled();
    fireEvent.pointerMove(away, { ...point, clientX: 98 });
    expect(await screen.findByText('Message in away')).toBeVisible();
  });

  it('opens the original chat in this tab directly without fetching a preview', async () => {
    const { candidate } = accountSidebar();
    fireEvent.click(await screen.findByRole('button', { name: /AI learning.*fdasdf/ }));
    expect(turnPreview).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(navigationMocks.push).toHaveBeenCalledTimes(1);
    const url = new URL(navigationMocks.push.mock.calls[0][0], 'http://localhost');
    expect(url.pathname).toBe('/chat/workspace');
    expect(url.searchParams.get('project')).toBe('proj_2');
    expect(url.searchParams.get('branch')).toBe('dev/test');
    expect(url.searchParams.has('tab')).toBe(false);
    expect(url.searchParams.get('workspace')).toBe(candidate.id);
    expect(url.searchParams.get('chat')).toBe('away');
    expect(sourceGenerationMocks.options?.conversationId).not.toBe('away');
  });

  it('uses the shared page even without a canonical repository address', async () => {
    const { candidate } = accountSidebar(null);
    fireEvent.click(await screen.findByRole('button', { name: /AI learning.*fdasdf/ }));
    expect(navigationMocks.push).toHaveBeenCalledTimes(1);
    const url = new URL(navigationMocks.push.mock.calls[0][0], 'http://localhost');
    expect(url.pathname).toBe('/chat/workspace');
    expect(url.searchParams.get('project')).toBe('proj_2');
    expect(url.searchParams.get('workspace')).toBe(candidate.id);
    expect(url.searchParams.get('branch')).toBe('dev/test');
    expect(url.searchParams.get('chat')).toBe('away');
    expect(sourceGenerationMocks.options?.conversationId).not.toBe('away');
  });

  it.each([
    'Rename',
    'Archive',
    'Delete',
  ])('offers %s for another repository and keeps its actions scoped', async (action) => {
    const { origin, archive, remove } = accountSidebar();
    const prompt = vi.spyOn(window, 'prompt').mockReturnValue('Revised');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    try {
      fireEvent.keyDown(await screen.findByRole('button', { name: 'Actions for AI learning' }), {
        key: 'Enter',
      });
      for (const name of ['Archive', 'Rename', 'Delete'])
        expect(await screen.findByRole('menuitem', { name })).toBeVisible();
      fireEvent.click(screen.getByRole('menuitem', { name: action }));
      if (action === 'Rename')
        expect(conversationMocks.value.update).toHaveBeenCalledWith('away', { title: 'Revised' });
      if (action === 'Archive') expect(archive).toHaveBeenCalledWith(origin, true);
      if (action === 'Delete') expect(remove).toHaveBeenCalledWith(origin);
      expect(conversationMocks.value.setArchived).not.toHaveBeenCalled();
      expect(conversationMocks.value.remove).not.toHaveBeenCalled();
      expect(navigationMocks.push).not.toHaveBeenCalled();
      await waitFor(() => expect(sourceGenerationMocks.options?.conversationId).toBe('home'));
    } finally {
      prompt.mockRestore();
      confirm.mockRestore();
    }
  });

  it('resumes the requested chat only in its matching workspace', async () => {
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    navigationMocks.searchParams = new URLSearchParams({ workspace: candidate.id, chat: 'older' });
    conversationMocks.value.workspaceChatIds = ['latest', 'older'];
    conversationMocks.value.data.conversations = ['latest', 'older'].map((id, i) => ({
      conversation_id: id,
      project_id: 'proj_1',
      title: id,
      created_at: '2026-10-' + (28 - i),
    }));
    renderCompose(candidate);
    await waitFor(() => expect(sourceGenerationMocks.options?.conversationId).toBe('older'));
  });
  it('keeps the current conversation title when opening Draft collapses the chat list', () => {
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    candidate.sourceBundle = [
      { id: 'chat:planning', type: 'chat', title: 'Compose assistant', conversationId: 'planning' },
    ];
    conversationMocks.value.data.conversations = [
      {
        conversation_id: 'planning',
        project_id: candidate.projectId,
        title: 'Testing content request',
        metadata: { workspace_id: candidate.id },
      },
    ];
    renderCompose(candidate);
    const chat = within(screen.getByRole('region', { name: 'Workspace AI chat' }));
    expect(chat.getByRole('heading', { name: 'Testing content request' })).toBeVisible();
    openInspector();
    expect(screen.getByRole('button', { name: 'Expand conversation panel' })).toBeVisible();
    expect(chat.getByRole('heading', { name: 'Testing content request' })).toBeVisible();
  });

  it('switches independent chat histories and starts a new conversation blank', async () => {
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    conversationMocks.value.data.conversations = [
      {
        conversation_id: 'chat-alpha',
        project_id: 'proj_1',
        title: 'Alpha plan',
        created_at: '2026-10-26T09:00:00Z',
        metadata: { workspace_id: candidate.id },
      },
      {
        conversation_id: 'chat-beta',
        project_id: 'proj_1',
        title: 'Beta review',
        created_at: '2026-10-26T10:00:00Z',
        metadata: { workspace_id: candidate.id },
      },
    ];
    const createAssistantConversation = vi.fn().mockResolvedValue('chat-new');
    enableComposeActivity(createAssistantConversation);
    renderCompose();

    fireEvent.click(screen.getByRole('button', { name: 'Alpha plan' }));
    await waitFor(() => expect(sourceGenerationMocks.options?.conversationId).toBe('chat-alpha'));
    expect(sourceGenerationMocks.options?.title).toBe('Alpha plan');
    expect(screen.getByRole('button', { name: 'Alpha plan' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Beta review' }));
    await waitFor(() => expect(sourceGenerationMocks.options?.conversationId).toBe('chat-beta'));

    fireEvent.click(screen.getByRole('button', { name: 'New chat' }));
    await waitFor(() => expect(sourceGenerationMocks.options?.conversationId).toBeUndefined());
    expect(createAssistantConversation).not.toHaveBeenCalled();
    expect(conversationMocks.value.update).not.toHaveBeenCalled();
    const row = screen.getByRole('button', { name: 'New conversation', exact: true });
    expect(row).toHaveAttribute('aria-current', 'page');
    fireEvent.click(screen.getByRole('button', { name: 'New chat' }));
    expect(screen.getAllByRole('button', { name: 'New conversation', exact: true })).toHaveLength(
      1
    );
  });

  it('restores the selected conversation after a remount independently of source order', () => {
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    candidate.sourceBundle = [
      { id: 'chat:A', type: 'chat', title: 'Compose assistant', conversationId: 'A' },
    ];
    conversationMocks.value.data.conversations = ['A', 'B'].map((id) => ({
      conversation_id: id,
      project_id: 'proj_1',
      title: id,
      created_at: '2026-10-26',
      metadata: { workspace_id: candidate.id },
    }));
    const first = renderCompose(candidate);
    fireEvent.click(screen.getByRole('button', { name: 'B', exact: true }));
    first.unmount();
    renderCompose(candidate);
    expect(sourceGenerationMocks.options?.conversationId).toBe('B');
  });

  it('keeps an Ask AI prefill in the initial draft when recent chats arrive in the same render', () => {
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    conversationMocks.value.data.conversations = [
      {
        conversation_id: 'existing',
        project_id: candidate.projectId,
        title: 'Existing chat',
        created_at: '2026-10-26',
        metadata: { workspace_id: candidate.id },
      },
    ];
    renderCompose(candidate, 'Revise prd/summary/priority: ');
    expect(screen.getByRole('button', { name: 'Existing chat', exact: true })).toBeVisible();
    expect(screen.getByRole('button', { name: 'New conversation', exact: true })).toHaveAttribute(
      'aria-current',
      'page'
    );
  });

  it('restores a saved chat beyond the first page and scopes selection to the current account', async () => {
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    const rows = ['A', 'B'].map((id) => ({
      conversation_id: id,
      project_id: candidate.projectId,
      title: id,
      created_at: '2026-10-26',
      metadata: { workspace_id: candidate.id },
    }));
    conversationMocks.value.data.conversations = rows;
    conversationMocks.value.workspaceChatIds = ['A', 'B'];
    setSessionUser({ id: 'first', name: null, username: null });
    const view = renderCompose(candidate);
    fireEvent.click(screen.getByRole('button', { name: 'B', exact: true }));
    view.unmount();
    conversationMocks.value.data.conversations = [rows[0]];
    conversationMocks.value.get.mockResolvedValue(rows[1]);
    setSessionUser({ id: 'second', name: null, username: null });
    renderCompose(candidate);
    expect(sourceGenerationMocks.options?.conversationId).toBe('A');
    act(() => setSessionUser({ id: 'first', name: null, username: null }));
    expect(sourceGenerationMocks.options?.conversationId).toBe('B');
    expect(await screen.findByRole('button', { name: 'B', exact: true })).toHaveAttribute(
      'aria-current',
      'page'
    );
  });

  it('preserves a restored selection after a network failure and leaves it after a confirmed deletion', async () => {
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    const rows = ['A', 'B'].map((id) => ({
      conversation_id: id,
      project_id: candidate.projectId,
      title: id,
      created_at: '2026-10-26',
      metadata: { workspace_id: candidate.id },
    }));
    conversationMocks.value.data.conversations = rows;
    const initial = renderCompose(candidate);
    fireEvent.click(screen.getByRole('button', { name: 'B', exact: true }));
    initial.unmount();
    conversationMocks.value.data.conversations = [rows[0]];
    conversationMocks.value.get
      .mockRejectedValueOnce(new Error('Connection lost'))
      .mockRejectedValueOnce(Object.assign(new Error('Chat deleted'), { code: 'NOT_FOUND' }));
    renderCompose(candidate);
    expect(await screen.findByText('Connection lost')).toBeVisible();
    expect(sourceGenerationMocks.options?.conversationId).toBe('B');
    fireEvent.click(screen.getByRole('button', { name: 'Retry chat details' }));
    await waitFor(() => expect(sourceGenerationMocks.options?.conversationId).toBe('A'));
    expect(screen.getByRole('button', { name: 'A', exact: true })).toHaveAttribute(
      'aria-current',
      'page'
    );
  });

  it('keeps a new folder chat in the folder through local selection and first delivery', () => {
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    const folder = { id: 'folder:planning', name: 'Planning' };
    localStorage.setItem(
      `t3x-workspace-chat-folders:${candidate.projectId}:${candidate.id}`,
      JSON.stringify([folder])
    );
    renderCompose(candidate);
    fireEvent.click(screen.getByRole('button', { name: 'New conversation in Planning' }));
    const key = sourceGenerationMocks.options?.draftKey;
    expect(key).toBeTruthy();
    expect(sourceGenerationMocks.options?.folder).toMatchObject(folder);
    fireEvent.click(screen.getByRole('button', { name: 'New chat' }));
    expect(sourceGenerationMocks.options?.draftKey).not.toBe(key);
    fireEvent.click(screen.getByRole('button', { name: 'New conversation in Planning' }));
    expect(sourceGenerationMocks.options?.draftKey).toBe(key);
    act(() => sourceGenerationMocks.options!.onConversationCreated!('published-chat'));
    expect(sourceGenerationMocks.options?.conversationId).toBe('published-chat');
  });

  it('keeps an attachment-only draft addressable and preserves the active draft on a background receipt', async () => {
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    enableComposeActivity();
    const initial = renderCompose(candidate);
    const firstKey = sourceGenerationMocks.options?.draftKey;
    expect(firstKey).toBeTruthy();
    const bindFirst = sourceGenerationMocks.options!.onConversationCreated!;
    const file = new File(['%PDF'], 'notes.pdf', { type: 'application/pdf' });
    fireEvent.paste(screen.getByRole('textbox', { name: 'Workspace instruction' }), {
      clipboardData: { items: [], files: [file], getData: () => '' },
    });
    const chat = () => within(screen.getByRole('region', { name: 'Workspace AI chat' }));
    expect(chat().getByText('notes.pdf')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'New chat' }));
    const secondKey = sourceGenerationMocks.options?.draftKey;
    expect(secondKey).toBeTruthy();
    expect(secondKey).not.toBe(firstKey);
    expect(chat().queryByText('notes.pdf')).not.toBeInTheDocument();
    initial.unmount();
    renderCompose(candidate);
    expect(sourceGenerationMocks.options?.draftKey).toBe(secondKey);
    const sidebar = within(screen.getByRole('region', { name: 'Workspace chat list' }));
    fireEvent.click(sidebar.getByRole('button', { name: 'notes.pdf', exact: true }));
    expect(chat().getByText('notes.pdf')).toBeVisible();
    expect(sidebar.queryByRole('button', { name: 'New conversation' })).not.toBeInTheDocument();
    fireEvent.click(sidebar.getByRole('button', { name: 'New chat' }));
    expect(sourceGenerationMocks.options?.draftKey).toBe(secondKey);
    act(() => bindFirst('chat-saved'));
    expect(sourceGenerationMocks.options?.draftKey).toBe(secondKey);
    expect(
      within(screen.getByRole('region', { name: 'Workspace chat list' })).getAllByRole('button', {
        name: 'New conversation',
        exact: true,
      })
    ).toHaveLength(1);
    expect(conversationMocks.value.refetch).toHaveBeenCalled();
  });

  it('advances the second draft after a background first send while leaving an external revision unadopted', () => {
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    enableComposeActivity();
    activityMocks.value!.view!.workspaceRevision = 9;
    renderCompose(candidate);
    const first = sourceGenerationMocks.options!;
    expect(first.workspaceAssistant?.workspaceRevision).toBe(9);
    fireEvent.paste(screen.getByRole('textbox', { name: 'Workspace instruction' }), {
      clipboardData: {
        items: [],
        files: [new File(['notes'], 'notes.txt', { type: 'text/plain' })],
        getData: () => '',
      },
    });
    fireEvent.click(screen.getByRole('button', { name: 'New chat' }));
    const second = sourceGenerationMocks.options!;
    expect(second.draftKey).not.toBe(first.draftKey);
    expect(second.workspaceAssistant?.workspaceRevision).toBe(9);
    fireEvent.paste(screen.getByRole('textbox', { name: 'Workspace instruction' }), {
      clipboardData: {
        items: [],
        files: [new File(['review'], 'review.txt', { type: 'text/plain' })],
        getData: () => '',
      },
    });
    const sidebar = within(screen.getByRole('region', { name: 'Workspace chat list' }));
    fireEvent.click(sidebar.getByRole('button', { name: 'notes.txt', exact: true }));
    expect(sourceGenerationMocks.options?.draftKey).toBe(first.draftKey);
    const firstSend = sourceGenerationMocks.options!;
    fireEvent.click(sidebar.getByRole('button', { name: 'review.txt', exact: true }));

    act(() =>
      firstSend.workspaceAssistant!.onChatRevision!({
        previous_workspace_revision: 9,
        workspace_revision: 10,
      })
    );
    expect(sourceGenerationMocks.options?.draftKey).toBe(second.draftKey);
    expect(sourceGenerationMocks.options?.workspaceAssistant?.workspaceRevision).toBe(10);
    expect(screen.getByText('Content r1 · Workspace r10')).toBeVisible();
    act(() => firstSend.onConversationCreated!('new-a'));
    expect(sourceGenerationMocks.options?.draftKey).toBe(second.draftKey);
    expect(activityMocks.value!.refresh).toHaveBeenCalledWith(true);

    // Replaying A may return the current server revision, including someone else's edits.
    act(() =>
      firstSend.workspaceAssistant!.onChatRevision!({
        previous_workspace_revision: 9,
        workspace_revision: 12,
      })
    );
    expect(sourceGenerationMocks.options?.workspaceAssistant?.workspaceRevision).toBe(10);
  });

  it('lists chats still bound to the Workspace after their draft sources were published', () => {
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    candidate.sourceBundle = [];
    conversationMocks.value.workspaceChatIds = ['published'];
    conversationMocks.value.data.conversations = ['published', 'unrelated'].map((id) => ({
      conversation_id: id,
      project_id: candidate.projectId,
      title: id,
      metadata: id === 'unrelated' ? { workspace_id: candidate.id } : {},
      created_at: '2026-10-26',
    }));
    renderCompose(candidate);
    expect(screen.getByRole('button', { name: 'published', exact: true })).toHaveAttribute(
      'aria-current',
      'page'
    );
    expect(
      screen.queryByRole('button', { name: 'unrelated', exact: true })
    ).not.toBeInTheDocument();
  });

  it('starts a new local chat without consuming an old saved zero-turn conversation', () => {
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    conversationMocks.value.data.conversations = [
      {
        conversation_id: 'saved-blank',
        title: 'New conversation',
        project_id: 'proj_1',
        created_at: '2026-10-26',
        metadata: { workspace_id: candidate.id },
        turns_count: 0,
      },
    ];
    renderCompose(candidate);
    fireEvent.click(screen.getByRole('button', { name: 'New chat' }));
    expect(sourceGenerationMocks.options?.conversationId).toBeUndefined();
    expect(conversationMocks.value.get).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'New conversation' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Untitled chat' }));
    expect(sourceGenerationMocks.options?.conversationId).toBe('saved-blank');
    expect(screen.queryByRole('button', { name: 'New conversation' })).not.toBeInTheDocument();
  });

  it('archives without deleting and restores older archived chats outside the loaded page', async () => {
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    const row = {
      conversation_id: 'A',
      project_id: 'proj_1',
      title: 'Alpha',
      created_at: '2026-10-26',
      metadata: { workspace_id: candidate.id },
    };
    conversationMocks.value.data.conversations = [row];
    conversationMocks.value.archivedIds = ['B'];
    conversationMocks.value.get.mockResolvedValue({ ...row, conversation_id: 'B', title: 'Beta' });
    renderCompose(candidate);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Actions for Alpha' }), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Archive', exact: true }));
    await waitFor(() =>
      expect(conversationMocks.value.setArchived).toHaveBeenCalledWith('A', true)
    );
    expect(conversationMocks.value.remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Archived chats' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Restore Beta' }));
    await waitFor(() =>
      expect(conversationMocks.value.setArchived).toHaveBeenCalledWith('B', false)
    );
  });

  it('creates folders and renames or moves conversations from the Codex-style menu', async () => {
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    conversationMocks.value.data.conversations = [
      {
        conversation_id: 'chat-alpha',
        project_id: 'proj_1',
        title: 'Alpha plan',
        created_at: '2026-10-26T09:00:00Z',
        metadata: { workspace_id: candidate.id },
      },
    ];
    enableComposeActivity();
    renderCompose();

    fireEvent.click(screen.getByRole('button', { name: 'New folder' }));
    const createFolderDialog = screen.getByRole('dialog', { name: 'Create folder' });
    expect(createFolderDialog).toBeVisible();
    expect(
      within(createFolderDialog).getByRole('button', { name: 'Create folder' })
    ).toBeDisabled();
    fireEvent.change(within(createFolderDialog).getByLabelText('Folder name'), {
      target: { value: 'Planning' },
    });
    fireEvent.click(within(createFolderDialog).getByRole('button', { name: 'Create folder' }));
    expect(screen.getByText('Planning')).toBeVisible();
    expect(screen.queryByRole('dialog', { name: 'Create folder' })).not.toBeInTheDocument();

    fireEvent.keyDown(screen.getByRole('button', { name: 'Actions for folder Planning' }), {
      key: 'Enter',
    });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Rename' }));
    const renameFolderDialog = screen.getByRole('dialog', { name: 'Rename folder' });
    fireEvent.change(within(renameFolderDialog).getByLabelText('Folder name'), {
      target: { value: 'Roadmap' },
    });
    fireEvent.click(within(renameFolderDialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(screen.getByText('Roadmap')).toBeVisible());

    const prompt = vi.spyOn(window, 'prompt').mockReturnValueOnce('Alpha renamed');
    fireEvent.keyDown(screen.getByRole('button', { name: 'Actions for Alpha plan' }), {
      key: 'Enter',
    });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Rename' }));
    await waitFor(() =>
      expect(conversationMocks.value.update).toHaveBeenCalledWith('chat-alpha', {
        title: 'Alpha renamed',
      })
    );

    fireEvent.keyDown(screen.getByRole('button', { name: 'Actions for Alpha plan' }), {
      key: 'Enter',
    });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Move to Roadmap' }));
    await waitFor(() =>
      expect(conversationMocks.value.update).toHaveBeenCalledWith(
        'chat-alpha',
        expect.objectContaining({
          metadata: expect.objectContaining({
            workspace_id: candidate.id,
            workspace_folder_name: 'Roadmap',
          }),
        })
      )
    );
    prompt.mockRestore();
  });

  it('pins folders and removes them without deleting their conversations', async () => {
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    const storageKey = `t3x-workspace-chat-folders:proj_1:${candidate.id}`;
    localStorage.setItem(storageKey, JSON.stringify([{ id: 'folder:planning', name: 'Planning' }]));
    conversationMocks.value.data.conversations = [
      {
        conversation_id: 'chat-alpha',
        project_id: 'proj_1',
        title: 'Alpha plan',
        created_at: '2026-10-26T09:00:00Z',
        metadata: {
          workspace_id: candidate.id,
          workspace_folder_id: 'folder:planning',
          workspace_folder_name: 'Planning',
        },
      },
    ];
    enableComposeActivity();
    renderCompose();

    fireEvent.keyDown(screen.getByRole('button', { name: 'Actions for folder Planning' }), {
      key: 'Enter',
    });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Pin' }));
    await waitFor(() =>
      expect(JSON.parse(localStorage.getItem(storageKey) ?? '[]')).toEqual([
        expect.objectContaining({ id: 'folder:planning', pinned: true }),
      ])
    );

    fireEvent.keyDown(screen.getByRole('button', { name: 'Actions for folder Planning' }), {
      key: 'Enter',
    });
    expect(await screen.findByRole('menuitem', { name: 'Unpin' })).toBeVisible();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove folder' }));
    const removeDialog = screen.getByRole('dialog', { name: 'Remove “Planning”?' });
    expect(removeDialog).toHaveTextContent(
      'Conversations inside this folder will move to Recent. They will not be deleted.'
    );
    fireEvent.click(within(removeDialog).getByRole('button', { name: 'Remove folder' }));

    await waitFor(() =>
      expect(conversationMocks.value.update).toHaveBeenCalledWith('chat-alpha', {
        metadata: { workspace_id: candidate.id },
      })
    );
    await waitFor(() => expect(screen.queryByText('Planning')).not.toBeInTheDocument());
    expect(conversationMocks.value.remove).not.toHaveBeenCalled();
  });

  it('deletes a confirmed conversation and selects the next conversation', async () => {
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    conversationMocks.value.remove.mockImplementationOnce(async (_id, onDeleted) => {
      onDeleted({ previous_workspace_revision: 1, workspace_revision: 2 });
    });
    conversationMocks.value.data.conversations = [
      {
        conversation_id: 'chat-alpha',
        project_id: 'proj_1',
        title: 'Alpha plan',
        created_at: '2026-10-26T10:00:00Z',
        metadata: { workspace_id: candidate.id },
      },
      {
        conversation_id: 'chat-beta',
        project_id: 'proj_1',
        title: 'Beta review',
        created_at: '2026-10-26T09:00:00Z',
        metadata: { workspace_id: candidate.id },
      },
    ];
    enableComposeActivity();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderCompose();

    fireEvent.click(screen.getByRole('button', { name: 'Alpha plan' }));
    await waitFor(() => expect(sourceGenerationMocks.options?.conversationId).toBe('chat-alpha'));
    fireEvent.keyDown(screen.getByRole('button', { name: 'Actions for Alpha plan' }), {
      key: 'Enter',
    });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));

    expect(confirm).toHaveBeenCalledWith('Delete “Alpha plan”? This cannot be undone.');
    await waitFor(() =>
      expect(conversationMocks.value.remove).toHaveBeenCalledWith(
        'chat-alpha',
        expect.any(Function)
      )
    );
    await waitFor(() => expect(sourceGenerationMocks.options?.conversationId).toBe('chat-beta'));
    expect(sourceGenerationMocks.options?.workspaceAssistant?.workspaceRevision).toBe(2);
    confirm.mockRestore();
  });

  it.each([
    ['A', 'C', 'C'],
    ['C', 'A', 'B'],
  ])('uses the latest selection after deleting A while switching from %s to %s', async (from, to, expected) => {
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    conversationMocks.value.data.conversations = ['A', 'B', 'C'].map((id, index) => ({
      conversation_id: id,
      project_id: candidate.projectId,
      title: id,
      created_at: `2026-10-2${3 - index}T10:00:00Z`,
      metadata: { workspace_id: candidate.id },
    }));
    let finish!: () => void;
    conversationMocks.value.remove.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finish = resolve;
      })
    );
    enableComposeActivity();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    try {
      renderCompose();
      fireEvent.click(screen.getByRole('button', { name: from, exact: true }));
      fireEvent.keyDown(screen.getByRole('button', { name: 'Actions for A' }), { key: 'Enter' });
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
      expect(conversationMocks.value.remove).toHaveBeenCalledWith('A', expect.any(Function));
      fireEvent.click(screen.getByRole('button', { name: to, exact: true }));
      expect(sourceGenerationMocks.options?.conversationId).toBe(to);
      await act(async () => finish());
      expect(sourceGenerationMocks.options?.conversationId).toBe(expected);
    } finally {
      confirm.mockRestore();
    }
  });

  it('keeps a conversation when deletion is cancelled', async () => {
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    conversationMocks.value.data.conversations = [
      {
        conversation_id: 'chat-alpha',
        project_id: 'proj_1',
        title: 'Alpha plan',
        created_at: '2026-10-26T10:00:00Z',
        metadata: { workspace_id: candidate.id },
      },
    ];
    enableComposeActivity();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderCompose();

    fireEvent.keyDown(screen.getByRole('button', { name: 'Actions for Alpha plan' }), {
      key: 'Enter',
    });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));

    expect(conversationMocks.value.remove).not.toHaveBeenCalled();
    confirm.mockRestore();
  });

  it('replaces only the center with historical cards and restores the same live Draft on Return', () => {
    schemaCardMocks.record = {
      settingsId: 'pending-owner',
      revision: 1,
      status: 'pending',
      conversationId: 'chat',
      workspaceRevision: 2,
      schemaHash: 'exact',
      createdAt: '2026-10-22T10:00:00Z',
      settings: {
        action: 'add_node',
        nodePath: 'product',
        name: 'owner',
        definition: {},
        intent: 'Add owner',
      },
    };
    renderCompose();
    openInspector();
    const confirmation = screen.getByRole('button', { name: 'Confirm' });
    const toolbar = screen.getByRole('tablist', { name: 'Change scope' });
    selectDraftTool('History');
    fireEvent.click(screen.getByRole('button', { name: 'Open earlier Commit' }));
    expect(screen.getByRole('region', { name: 'Committed changes' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Inspect committed owner' }));
    const details = within(screen.getByRole('complementary', { name: 'Generated changes' }));
    expect(details.getByRole('heading', { name: 'Commit details' })).toBeVisible();
    expect(details.getByText('Value at this Commit')).toBeVisible();
    expect(details.getByText('Archived owner')).toBeVisible();
    expect(details.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(confirmation).not.toBeVisible();
    expect(toolbar).not.toBeVisible();
    expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tablist', { name: 'Change scope' })).not.toBeInTheDocument();
    const chat = screen.getByRole('region', { name: 'Workspace AI chat' });
    expect(chat).toBeVisible();
    expect(chat).not.toContainElement(
      screen.getByRole('region', { name: 'Committed change details' })
    );
    expect(screen.getByRole('tab', { name: 'History', exact: true })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Back to committed changes' }));
    expect(screen.getByRole('region', { name: 'Committed changes' })).toBeVisible();
    expect(chat).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Back to History' }));
    expect(screen.getByRole('region', { name: 'Commit graph' })).toBeVisible();
    selectDraftTool('Changes');
    expect(screen.queryByRole('region', { name: 'Committed changes' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeVisible();
    expect(schemaCardMocks.generate).not.toHaveBeenCalled();
    expect(navigationMocks.push).not.toHaveBeenCalled();
    selectDraftTool('History');
    fireEvent.click(screen.getByRole('button', { name: 'Open earlier Commit' }));
    expect(screen.queryByText('Archived owner')).not.toBeInTheDocument();
  });

  it('places pending Schema confirmations on the timeline, never in the discussion composer', () => {
    schemaCardMocks.record = {
      settingsId: 'owner-card',
      revision: 1,
      status: 'pending',
      conversationId: 'chat',
      workspaceRevision: 2,
      schemaHash: 'exact',
      createdAt: '2026-10-22T10:00:00Z',
      settings: {
        action: 'add_node',
        nodePath: 'product',
        name: 'owner',
        definition: {},
        intent: 'Add owner',
      },
    };
    renderCompose();
    openInspector();
    expect(
      within(screen.getByRole('region', { name: 'Event: Schema structure change' })).getByRole(
        'heading',
        { name: 'Add Node · owner' }
      )
    ).toBeVisible();
    expect(
      within(screen.getByRole('region', { name: 'Workspace AI chat' })).queryByRole('region', {
        name: 'Schema change candidate',
      })
    ).not.toBeInTheDocument();
  });

  it('opens Schema changes in the shared Details panel without looking up a content node', () => {
    schemaCardMocks.record = {
      settingsId: 'advantage-card',
      revision: 1,
      status: 'applied',
      conversationId: 'chat',
      workspaceRevision: 2,
      schemaHash: 'base-schema',
      currentDefinition: { type: 'string', maxLength: 24 },
      settings: {
        action: 'edit_slot',
        nodePath: 'requirements',
        name: 'advantage',
        definition: { type: 'string', maxLength: 80 },
        required: false,
        intent: 'Allow a longer advantage description',
      },
      snapshot: {
        compositionId: 'snapshot',
        compositionRevision: 2,
        compositionHash: 'composition',
        schemaHash: 'result-schema',
      },
    };
    renderCompose();
    openInspector();
    const inspect = screen.getByRole('button', {
      name: 'Inspect Schema change: requirements/advantage',
    });
    fireEvent.click(inspect);
    const generated = screen.getByRole('complementary', { name: 'Generated changes' });
    expect(within(generated).getByRole('heading', { name: 'Details', exact: true })).toBeVisible();
    const details = within(generated).getByRole('region', {
      name: 'Selected Schema change details',
    });
    expect(within(details).getByRole('heading', { name: 'Advantage', exact: true })).toBeVisible();
    expect(within(details).getByText('requirements/advantage')).toBeVisible();
    const length = within(details).getByRole('region', { name: 'Field change: maxLength' });
    expect(within(length).getByText('24')).toBeVisible();
    expect(within(length).getByText('80')).toBeVisible();
    expect(within(details).getByText('Allow a longer advantage description')).toBeVisible();
    expect(within(details).getByText('result-schema')).toBeVisible();
    expect(
      within(details).queryByRole('button', { name: 'Edit', exact: true })
    ).not.toBeInTheDocument();
    expect(inspect).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(details).getByRole('button', { name: 'Ask AI' }));
    expect(schemaDiscussion).toHaveBeenCalledWith('修改 Schema 结构 requirements/advantage：');
    expect(inspect).toHaveAttribute('aria-pressed', 'false');
    expect(
      within(generated).queryByRole('region', { name: 'Selected Schema change details' })
    ).not.toBeInTheDocument();
  });

  it('resizes the conversation rail with keyboard controls, resets it, and restores its saved width', () => {
    const { splitter, unmount } = renderResizableCompose();
    expect(splitter).toHaveAttribute('aria-valuenow', '216');
    fireEvent.keyDown(splitter, { key: 'ArrowRight' });
    expect(splitter).toHaveAttribute('aria-valuenow', '236');
    expect(localStorage.getItem('t3x-compose-balanced-conversation-width')).toBe('236');
    expect(splitter.parentElement?.style.getPropertyValue('--draft-width')).toBe('236px');
    fireEvent.keyDown(splitter, { key: 'End' });
    expect(splitter).toHaveAttribute('aria-valuenow', '560');
    fireEvent.keyDown(splitter, { key: 'Home' });
    expect(splitter).toHaveAttribute('aria-valuenow', '180');
    fireEvent.doubleClick(splitter);
    expect(localStorage.getItem('t3x-compose-balanced-conversation-width')).toBeNull();
    expect(splitter).toHaveAttribute('aria-valuenow', '216');
    fireEvent.keyDown(splitter, { key: 'ArrowLeft' });
    unmount();
    expect(renderResizableCompose().splitter).toHaveAttribute('aria-valuenow', '196');
  });

  it('collapses the conversation rail, transfers toggle focus and remembers the choice', async () => {
    const { splitter, unmount } = renderResizableCompose();
    const board = splitter.parentElement!;
    fireEvent.click(screen.getByRole('button', { name: 'Collapse conversation panel' }));
    expect(board).toHaveAttribute('data-draft-collapsed', 'true');
    expect(screen.queryByRole('region', { name: 'Workspace chat list' })).toBeNull();
    expect(screen.queryByRole('separator', { name: 'Resize conversation panel' })).toBeNull();
    expect(localStorage.getItem('t3x-workspace-draft-collapsed')).toBe('true');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Expand conversation panel' })).toHaveFocus()
    );
    unmount();
    renderCompose();
    expect(screen.queryByRole('region', { name: 'Workspace chat list' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Expand conversation panel' }));
    expect(screen.getByRole('region', { name: 'Workspace chat list' })).toBeVisible();
    expect(screen.getByRole('separator', { name: 'Resize conversation panel' })).toBeVisible();
    expect(localStorage.getItem('t3x-workspace-draft-collapsed')).toBe('false');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Collapse conversation panel' })).toHaveFocus()
    );
  });

  it('drags the conversation divider and stops resizing on release or cancellation', () => {
    const originalPointerEvent = window.PointerEvent;
    window.PointerEvent = MouseEvent as typeof PointerEvent;
    try {
      const { splitter } = renderResizableCompose();
      Object.assign(splitter, {
        setPointerCapture: vi.fn(),
        hasPointerCapture: () => true,
        releasePointerCapture: vi.fn(),
      });
      fireEvent.pointerDown(splitter, { button: 0, clientX: 300 });
      expect(splitter.parentElement).toHaveAttribute('data-resizing', 'true');
      fireEvent.pointerMove(splitter, { clientX: 380 });
      expect(splitter).toHaveAttribute('aria-valuenow', '296');
      fireEvent.pointerUp(splitter, { clientX: 380 });
      expect(splitter.parentElement).not.toHaveAttribute('data-resizing');
      fireEvent.pointerMove(splitter, { clientX: 450 });
      expect(splitter).toHaveAttribute('aria-valuenow', '296');
      fireEvent.pointerDown(splitter, { button: 0, clientX: 380 });
      fireEvent.pointerCancel(splitter);
      fireEvent.pointerMove(splitter, { clientX: 450 });
      expect(splitter).toHaveAttribute('aria-valuenow', '296');
      expect(splitter.parentElement).not.toHaveAttribute('data-resizing');
    } finally {
      window.PointerEvent = originalPointerEvent;
    }
  });

  it('lets Draft grow past 680px while reserving the chat card and its gutters', () => {
    const key = 't3x-compose-balanced-inspector-width';
    localStorage.setItem(key, '936');
    renderCompose();
    openInspector();
    const splitter = screen.getByRole('separator', { name: 'Resize discussion panel' });
    expect(splitter).toHaveAttribute('aria-valuenow', '936');
    // The 1440px board has a 48px collapsed rail and a 450px chat track.
    expect(splitter).toHaveAttribute('aria-valuemax', '942');
    fireEvent.keyDown(splitter, { key: 'ArrowLeft' });
    expect(splitter).toHaveAttribute('aria-valuenow', '942');
    expect(localStorage.getItem(key)).toBe('942');
    fireEvent.click(screen.getByRole('button', { name: 'Expand conversation panel' }));
    expect(splitter).toHaveAttribute('aria-valuemax', '774');
    expect(splitter).toHaveAttribute('aria-valuenow', '774');
    fireEvent.click(screen.getByRole('button', { name: 'Collapse conversation panel' }));
    expect(splitter).toHaveAttribute('aria-valuenow', '942');
    fireEvent.doubleClick(splitter);
    expect(splitter).toHaveAttribute('aria-valuenow', '432');
    expect(localStorage.getItem(key)).toBeNull();
  });

  it('merges only past the clamped chat midpoint and keeps the same chat and Draft when split again', () => {
    sourceGenerationMocks.input = 'Keep this message';
    renderCompose();
    openInspector();
    const input = screen.getByRole('textbox', { name: 'Workspace instruction' });
    const divider = screen.getByRole('separator', { name: 'Resize discussion panel' });
    const board = divider.parentElement!;
    vi.spyOn(board, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 1440, 900));
    Object.assign(divider, {
      setPointerCapture: vi.fn(),
      hasPointerCapture: () => true,
      releasePointerCapture: vi.fn(),
    });
    const drag = (type: string, clientX: number) =>
      fireEvent(divider, new MouseEvent(type, { bubbles: true, clientX }));
    // Board offset + collapsed rail + half the chat track.
    const midpoint = 100 + 48 + 450 / 2;
    drag('pointerdown', 1108);
    drag('pointermove', midpoint);
    expect(divider).toHaveAttribute('aria-valuenow', '942');
    expect(input).toBeVisible();
    expect(screen.queryByRole('tab', { name: 'Chat' })).toBeNull();
    drag('pointermove', midpoint - 1);
    expect(divider).not.toBeVisible();
    expect(board).not.toHaveAttribute('data-resizing');
    expect(input).not.toBeVisible();
    const tabs = within(screen.getByRole('tablist', { name: 'Draft tabs' }));
    expect(tabs.getByRole('tab', { name: 'Changes' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.mouseDown(tabs.getByRole('tab', { name: 'Chat' }), { button: 0 });
    expect(screen.getByRole('tabpanel', { name: 'Chat' })).toContainElement(input);
    expect(input).toBeVisible();
    expect(input).toHaveValue('Keep this message');
    fireEvent.click(screen.getByRole('button', { name: 'Show chat alongside Draft' }));
    expect(screen.queryByRole('tab', { name: 'Chat' })).toBeNull();
    expect(divider).toBeVisible();
    expect(input).toBeVisible();
    expect(input).toHaveValue('Keep this message');
    expect(screen.getByRole('tab', { name: 'Changes' })).toHaveAttribute('aria-selected', 'true');
  });

  it('limits conversation width so changes and Chat retain room, and ignores invalid saved preferences', () => {
    localStorage.setItem('t3x-compose-balanced-conversation-width', 'not-a-width');
    renderResizableCompose();
    openInspector();
    fireEvent.click(screen.getByRole('button', { name: 'Expand conversation panel' }));
    const splitter = screen.getByRole('separator', { name: 'Resize conversation panel' });
    expect(splitter).toHaveAttribute('aria-valuenow', '216');
    Object.defineProperty(splitter.parentElement, 'clientWidth', {
      value: 1000,
      configurable: true,
    });
    fireEvent.keyDown(splitter, { key: 'End' });
    expect(splitter).toHaveAttribute('aria-valuenow', '248');
    expect(screen.getByRole('separator', { name: 'Resize discussion panel' })).toHaveAttribute(
      'aria-valuenow',
      '432'
    );
    expect(screen.getByRole('complementary', { name: 'Generated changes' })).toBeVisible();
  });

  it('keeps AI Chat mounted while drilling into Draft changes and returning to the list', async () => {
    schemaCardMocks.record = {
      settingsId: 'schema-row',
      revision: 1,
      status: 'applied',
      conversationId: 'chat',
      workspaceRevision: 2,
      schemaHash: 'exact',
      settings: {
        action: 'add_slot',
        nodePath: 'requirements',
        name: 'advantage',
        definition: { type: 'string' },
        intent: 'Add advantage',
      },
    };
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    // Ledger presence must not silently replace the established Compose interface.
    Object.assign(candidate, { authoringLedger: { actions: [] } });
    const action = {
      actionId: 'a1',
      sequence: 1,
      channel: 'manual' as const,
      actor: { id: 'Maya', kind: 'human' as const },
      publishedAt: '2026-09-21T11:53:00Z',
      beforeRevision: 0,
      afterRevision: 1,
      operations: [],
      reason: 'Refine release controls',
    };
    const cards = [
      { nodeId: 'allocation', path: 'rollout/allocation', before: 20, after: 25 },
      { nodeId: 'approval', path: 'rollout/approval', before: false, after: true },
    ];
    const publishCandidate = vi
      .fn()
      .mockRejectedValue(
        new T3xApiError('DRAFT_CONFLICT', 'Candidate posture verification has not passed.', 409)
      );
    activityMocks.value = {
      enabled: true,
      loading: false,
      error: null,
      actions: [action],
      cards: { a1: cards },
      cursor: null,
      node: null,
      nodeLoading: false,
      nodeError: null,
      nodeCursor: null,
      notice: null,
      newActivity: null,
      compositionRevision: 1,
      workspaceRevision: 1,
      basis: { refName: 'main', refHead: null, baseDigest: 'base' },
      refresh: vi.fn(),
      loadOlder: vi.fn(),
      loadLatest: vi.fn(),
      inspectNode: vi.fn(),
      selectActionNode: vi.fn(),
      loadOlderNode: vi.fn(),
      publish: vi.fn(),
      publishCandidate,
      createAssistantConversation: vi.fn(),
      view: {
        schema: 't3x.application/workspace-authoring-view/v1',
        projectionVersion: 1,
        workspaceRevision: 1,
        compositionRevision: 1,
        basis: { refName: 'main', refHead: null, baseDigest: 'base' },
        actions: [action],
        selected: { action, cards },
        netDiff: cards,
        node: null,
        nextBeforeSequence: null,
      },
    };
    const uploadFile = vi.fn().mockResolvedValue(true);
    const controller = {
      busyAction: null,
      candidate,
      chat: {
        error: null,
        input: '',
        isLoading: false,
        isStreaming: false,
        messages: [],
        send: vi.fn(),
        setInput: sourceGenerationMocks.fill,
        stop: vi.fn(),
        warning: null,
      },
      error: null,
      hasCollaborationConflict: false,
      isBusy: false,
      materialSources: [],
      model: {
        availabilityError: null,
        change: modelSelectionMocks.handleModelChange,
        loading: false,
        ready: true,
        selectedModel: 'gpt-5.4',
        selectedProvider: 'openai',
      },
      notice: null,
      scenarios: { options: [], selectedId: candidate.id },
      sourceBusy: false,
      uploadFile,
    } as unknown as WorkspaceComposeReviewController;
    render(<WorkspaceComposeReviewSurface candidate={candidate} controller={controller} />);
    openInspector();
    fireEvent.click(screen.getByRole('button', { name: 'Expand conversation panel' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Latest' }));

    expect(screen.queryByRole('tablist', { name: 'Workspace stage' })).toBeNull();
    expect(screen.queryByRole('tablist', { name: 'Change context' })).not.toBeInTheDocument();
    const chat = screen.getByRole('region', { name: 'Workspace AI chat' });
    const generated = screen.getByRole('complementary', { name: 'Generated changes' });
    const draftNavigation = screen.getByRole('complementary', { name: 'Workspace conversations' });
    expect(draftNavigation).toContainElement(
      screen.getByRole('region', { name: 'Workspace chat list' })
    );
    expect(within(chat).queryByRole('region', { name: 'Current Draft' })).not.toBeInTheDocument();
    const workspace = screen.getByRole('main');
    expect(
      draftNavigation.compareDocumentPosition(workspace) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      workspace.compareDocumentPosition(generated) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(within(chat).getByRole('heading', { name: 'Chat', exact: true })).toBeVisible();
    expect(within(chat).getByRole('button', { name: 'Open Draft' })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    expect(generated).toHaveAttribute('data-panel', 'changes');
    expect(screen.queryByRole('button', { name: 'Chat', exact: true })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Review complete draft' })).not.toBeInTheDocument();
    expect(sourceGenerationMocks.options?.workspaceAssistant?.allowProposal).toBe(true);
    expect(screen.queryByText('Generate a proposal from change requests')).not.toBeInTheDocument();
    expect(screen.queryByText('Proposal ready')).not.toBeInTheDocument();
    const modelSelector = screen.getByRole('button', { name: 'Select model: gpt-5.4' });
    const send = screen.getByRole('button', { name: 'Send message' });
    const composer = screen.getByRole('group', { name: 'Message composer' });
    expect(composer).toContainElement(
      screen.getByRole('textbox', { name: 'Workspace instruction' })
    );
    expect(composer).toContainElement(modelSelector);
    expect(composer).toContainElement(send);
    const sources = screen.getByRole('button', { name: 'Workspace sources (0 included)' });
    expect(composer).toContainElement(sources);
    expect(sources.compareDocumentPosition(modelSelector) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
    fireEvent.change(screen.getByLabelText('Upload source material'), {
      target: { files: [new File(['exact source'], 'source.txt', { type: 'text/plain' })] },
    });
    expect(uploadFile).toHaveBeenCalledWith(expect.objectContaining({ name: 'source.txt' }));
    const latestAction = screen.getByRole('tab', { name: 'Latest' });
    expect(latestAction).toHaveAttribute('aria-selected', 'true');
    expect(generated).toContainElement(screen.getByRole('tablist', { name: 'Change scope' }));
    expect(screen.queryByRole('button', { name: 'New change' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Expand Approval' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete Approval' })).not.toBeInTheDocument();
    const inspectSchema = screen.getByRole('button', {
      name: 'Inspect Schema change: requirements/advantage',
    });
    fireEvent.click(inspectSchema);
    expect(
      within(generated).getByRole('region', { name: 'Selected Schema change details' })
    ).toBeVisible();
    expect(generated).toHaveAttribute('data-panel', 'details');
    expect(within(generated).getByRole('tablist', { name: 'Draft tabs' })).toBeVisible();
    expect(within(generated).getByRole('tab', { name: 'Changes', exact: true })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(chat).toBeVisible();
    fireEvent.click(within(generated).getByRole('button', { name: 'Back to changes' }));
    expect(within(chat).getByRole('heading', { name: 'Chat', exact: true })).toBeVisible();
    expect(activityMocks.value.inspectNode).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Inspect Approval: rollout/approval' }));
    expect(inspectSchema).toHaveAttribute('aria-pressed', 'false');
    expect(
      within(generated).queryByRole('region', { name: 'Selected Schema change details' })
    ).not.toBeInTheDocument();
    expect(within(generated).getByRole('heading', { name: 'Details' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Back to changes' })).toBeVisible();
    fireEvent.click(within(generated).getByRole('button', { name: 'Ask AI' }));
    expect(generated).toHaveAttribute('data-panel', 'changes');
    expect(screen.queryByRole('button', { name: 'Chat', exact: true })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Event evidence' })).not.toBeInTheDocument();
    openInspector();
    const allChanges = screen.getByRole('tab', { name: 'All changes' });
    fireEvent.click(allChanges);
    expect(allChanges).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Inspect Approval: rollout/approval' }));
    expect(within(generated).getByRole('heading', { name: 'Details' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Chat', exact: true })).not.toBeInTheDocument();
    fireEvent.click(within(generated).getByRole('button', { name: 'Ask AI' }));
    expect(within(chat).getByRole('heading', { name: 'Chat', exact: true })).toBeVisible();
    expect(within(chat).getByRole('textbox', { name: 'Workspace instruction' })).toBeVisible();
    expect(screen.queryByText('Before event')).not.toBeInTheDocument();
    openInspector();
    const currentLatest = screen.getByRole('tab', { name: 'Latest' });
    fireEvent.click(currentLatest);
    expect(currentLatest).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByText('Action history is not available for this draft.')).toBeNull();

    for (const name of ['Structure', 'History']) {
      selectDraftTool(name);
      expect(screen.queryByRole('tablist', { name: 'Change scope' })).not.toBeInTheDocument();
    }
    selectDraftTool('Changes');
    expect(screen.getByRole('tab', { name: 'Latest' })).toHaveAttribute('aria-selected', 'true');

    expect(screen.queryByRole('button', { name: 'Add attachment' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Workspace workflow tabs')).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Workspace scenario' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Switch branches/ })).not.toBeInTheDocument();
    expect(modelSelector.compareDocumentPosition(send) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );

    expect(screen.queryByRole('button', { name: 'Close discussion' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show discussion' })).not.toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'Generated changes' })).toBeVisible();
    vi.stubGlobal('crypto', {
      ...globalThis.crypto,
      randomUUID: vi.fn(() => 'request-1'),
    });
    act(() =>
      sourceGenerationMocks.options?.workspaceAssistant?.onCandidate?.(
        'transition-candidate-1',
        'turn-1'
      )
    );
    await waitFor(() =>
      expect(screen.getByText('Proposal publication failed')).toBeInTheDocument()
    );
    expect(screen.queryByRole('button', { name: 'Retry publication' })).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Candidate posture verification has not passed.'
    );
  });

  it('stages manual cards locally and saves the selected subset as one P', async () => {
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    Object.assign(candidate, { authoringLedger: { actions: [] } });
    const action = {
      actionId: 'a1',
      sequence: 1,
      channel: 'manual' as const,
      actor: { id: 'Maya', kind: 'human' as const },
      publishedAt: '2026-09-21T11:53:00Z',
      beforeRevision: 0,
      afterRevision: 1,
      operations: [],
    };
    const cards = [{ nodeId: 'allocation', path: 'rollout/allocation', before: 20, after: 25 }];
    const publish = vi
      .fn()
      .mockRejectedValueOnce(new Error('Connection lost'))
      .mockResolvedValue({ kind: 'published' });
    const refreshFromServer = vi
      .fn()
      .mockRejectedValueOnce(new Error('Workspace read failed'))
      .mockResolvedValue(undefined);
    activityMocks.value = {
      enabled: true,
      loading: false,
      error: null,
      actions: [action],
      cards: { a1: cards },
      cursor: null,
      node: null,
      nodeLoading: false,
      nodeError: null,
      nodeCursor: null,
      notice: null,
      newActivity: null,
      compositionRevision: 1,
      workspaceRevision: 1,
      basis: { refName: 'main', refHead: null, baseDigest: 'base' },
      refresh: vi.fn(),
      loadOlder: vi.fn(),
      loadLatest: vi.fn(),
      inspectNode: vi.fn(),
      selectActionNode: vi.fn(),
      loadOlderNode: vi.fn(),
      publish,
      publishCandidate: vi.fn(),
      createAssistantConversation: vi.fn(),
      view: {
        schema: 't3x.application/workspace-authoring-view/v1',
        projectionVersion: 1,
        workspaceRevision: 1,
        compositionRevision: 1,
        basis: { refName: 'main', refHead: null, baseDigest: 'base' },
        actions: [action],
        selected: { action, cards },
        current: { rollout: { allocation: 25, channel: 'stable' } },
        synchronization: { required: true, currentRefHead: 'sha256:latest' },
        netDiff: cards,
        node: null,
        nextBeforeSequence: null,
      },
    };
    render(
      <WorkspaceComposeReviewSurface
        candidate={candidate}
        controller={
          {
            busyAction: null,
            candidate,
            error: null,
            hasCollaborationConflict: false,
            isBusy: false,
            materialSources: [],
            notice: null,
            refreshFromServer,
          } as unknown as WorkspaceComposeReviewController
        }
      />
    );
    openInspector();
    fireEvent.click(screen.getByRole('tab', { name: 'Latest' }));

    fireEvent.click(screen.getByRole('button', { name: 'Inspect Allocation: rollout/allocation' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit', exact: true }));
    fireEvent.change(screen.getByLabelText('New value'), {
      target: { value: '30' },
    });
    fireEvent.change(screen.getByLabelText('Reason'), {
      target: { value: 'Adjust pilot allocation' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save change' }));
    expect(publish).not.toHaveBeenCalled();
    const draft = screen.getByRole('button', { name: 'Open Draft' });
    expect(draft).toHaveAccessibleDescription(/1 unsaved/);
    expect(within(draft).getByText('1 unsaved')).toBeVisible();
    expect(screen.getByText('Ungrouped manual changes')).toBeInTheDocument();
    expect(
      screen.getByRole('checkbox', { name: 'Include Allocation in the next P' })
    ).toBeChecked();
    const inspect = screen.getByRole('button', { name: 'Inspect draft' });
    expect(inspect).toHaveAccessibleDescription('The target branch has changed.');
    fireEvent.click(inspect);
    expect(screen.getByRole('dialog', { name: 'Unsaved Content changes' })).toBeVisible();
    expect(schemaEditingMocks.hasPendingEdit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing', exact: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Preview branch changes' }));
    expect(screen.getByRole('dialog', { name: 'Unsaved Content changes' })).toBeVisible();
    expect(navigationMocks.push).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing', exact: true }));

    selectDraftTool('Review');
    expect(screen.getByRole('dialog', { name: 'Unsaved Content changes' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing', exact: true }));
    expect(publish).not.toHaveBeenCalled();
    selectDraftTool('Changes');
    expect(
      screen.getByRole('checkbox', { name: 'Include Allocation in the next P' })
    ).toBeChecked();
    selectDraftTool('Structure');
    const draftSidebar = screen.getByRole('region', { name: 'Current Draft' });
    expect(within(draftSidebar).getByText('30')).toBeVisible();
    expect(within(draftSidebar).getByText(/ungrouped local change/)).toBeVisible();

    fireEvent.click(showLauncher().getByRole('button', { name: 'Edit Draft' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit Workspace Draft' });
    expect(within(dialog).getByText('allocation')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add inside rollout' }));
    fireEvent.change(within(dialog).getByLabelText('New name'), {
      target: { value: 'regions' },
    });
    fireEvent.change(within(dialog).getByLabelText('What to add'), {
      target: { value: 'field' },
    });
    fireEvent.change(within(dialog).getByLabelText('New value'), {
      target: { value: 'us' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }));
    await waitFor(() => expect(within(dialog).getByText('regions')).toBeInTheDocument());
    expect(publish).not.toHaveBeenCalled();
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Close', exact: true }));
    selectDraftTool('Changes');
    await waitFor(() =>
      expect(screen.getByRole('checkbox', { name: 'Include Regions in the next P' })).toBeChecked()
    );

    const inspectNode = activityMocks.value.inspectNode;
    vi.mocked(inspectNode).mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Inspect Regions: rollout/regions' }));
    expect(screen.getByText('Unsaved change · not yet applied to Draft')).toBeVisible();
    expect(screen.getByLabelText('Selected field details')).toHaveTextContent('us');
    expect(inspectNode).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Back to changes' }));
    expect(screen.queryByLabelText('Selected field details')).not.toBeInTheDocument();
    expect(sourceGenerationMocks.options?.workspaceAssistant?.allowProposal).toBe(false);
    expect(
      screen.getByText(
        'Save every ungrouped manual change as a P before asking the assistant to add changes.'
      )
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Include Regions in the next P' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save selected as P (1)' }));
    const retryOriginal = await screen.findByRole('button', { name: 'Retry original save' });
    expect(publish).toHaveBeenCalledWith(
      expect.objectContaining({
        operations: [{ set: { path: 'rollout/allocation', value: 30 } }],
      })
    );
    expect(refreshFromServer).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Include Allocation in the next P' }));
    expect(retryOriginal).toBeEnabled();
    selectDraftTool('Review');
    const guard = screen.getByRole('dialog', { name: 'Unsaved Content changes' });
    fireEvent.click(
      within(guard).getByRole('button', { name: 'Retry original save and continue' })
    );
    expect(await within(guard).findByText(/Local changes remain/)).toBeVisible();
    fireEvent.click(within(guard).getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByRole('textbox', { name: 'Workspace instruction' })).toBeVisible();
    selectDraftTool('Changes');
    expect(await screen.findByText(/Workspace read failed/)).toBeVisible();
    expect(refreshFromServer).toHaveBeenCalledOnce();
    expect(publish.mock.calls).toEqual([publish.mock.calls[0], publish.mock.calls[0]]);
    expect(
      screen.getByRole('checkbox', { name: 'Include Regions in the next P' })
    ).not.toBeChecked();
    expect(
      screen.queryByRole('checkbox', { name: 'Include Allocation in the next P' })
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry refresh' }));
    await waitFor(() => expect(screen.queryByText(/Workspace read failed/)).toBeNull());
    expect(publish).toHaveBeenCalledTimes(2);
  });

  it('stages object slot edits as one object row and publishes the selected field operations as P', async () => {
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    Object.assign(candidate, { authoringLedger: { actions: [] } });
    const path = 'tasks/[key=flight]';
    const before = { key: 'flight', slots: { goal: '开飞机的任务', done: false }, children: [] };
    const current = { ...before, slots: { ...before.slots, done: true } };
    const action = {
      actionId: 'a1',
      sequence: 1,
      channel: 'manual',
      actor: { id: 'Maya', kind: 'human' },
      publishedAt: '2026-09-21T11:53:00Z',
      beforeRevision: 0,
      afterRevision: 1,
      operations: [],
      reason: 'Prepare flight',
    };
    const cards = [{ nodeId: 'task-id', path, before, after: current }];
    const publish = vi.fn().mockResolvedValue({ kind: 'published' });
    activityMocks.value = {
      enabled: true,
      loading: false,
      error: null,
      actions: [action],
      cards: { a1: cards },
      cursor: null,
      node: null,
      nodeLoading: false,
      nodeError: null,
      nodeCursor: null,
      notice: null,
      newActivity: null,
      compositionRevision: 1,
      workspaceRevision: 1,
      basis: { refName: 'main', refHead: null, baseDigest: 'base' },
      refresh: vi.fn(),
      loadOlder: vi.fn(),
      loadLatest: vi.fn(),
      inspectNode: vi.fn(),
      selectActionNode: vi.fn(),
      loadOlderNode: vi.fn(),
      publish,
      publishCandidate: vi.fn(),
      createAssistantConversation: vi.fn(),
      view: {
        schema: 't3x.application/workspace-authoring-view/v1',
        projectionVersion: 1,
        workspaceRevision: 1,
        compositionRevision: 1,
        basis: { refName: 'main', refHead: null, baseDigest: 'base' },
        actions: [action],
        selected: { action, cards },
        base: { tasks: [before] },
        current: { tasks: [current] },
        netDiff: cards,
        node: null,
        nextBeforeSequence: null,
      },
    } as unknown as ReturnType<typeof useComposeActivity>;
    render(
      <WorkspaceComposeReviewSurface
        candidate={candidate}
        controller={
          {
            busyAction: null,
            candidate,
            error: null,
            hasCollaborationConflict: false,
            isBusy: false,
            materialSources: [],
            notice: null,
            refreshFromServer: vi.fn().mockResolvedValue(undefined),
          } as unknown as WorkspaceComposeReviewController
        }
      />
    );
    openInspector();
    fireEvent.click(screen.getByRole('tab', { name: 'Latest' }));
    const publishedEvent = screen.getByLabelText('Event: Prepare flight');
    fireEvent.click(
      within(publishedEvent).getByRole('button', { name: `Inspect Flight: ${path}` })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Edit', exact: true }));
    fireEvent.change(screen.getByLabelText('goal'), { target: { value: '学习飞行' } });
    fireEvent.change(screen.getByLabelText('done'), { target: { value: 'false' } });
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Start with training' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save change' }));
    const ungrouped = await screen.findByLabelText('Event: Ungrouped manual changes');
    expect(
      within(ungrouped).getAllByRole('button', { name: `Inspect Flight: ${path}` })
    ).toHaveLength(1);
    expect(within(ungrouped).getAllByRole('checkbox')).toHaveLength(2);
    expect(publish).not.toHaveBeenCalled();
    fireEvent.click(
      within(publishedEvent).getByRole('button', { name: `Inspect Flight: ${path}` })
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Edit', exact: true })).toBeEnabled()
    );
    fireEvent.click(screen.getByRole('button', { name: 'Edit', exact: true }));
    expect(screen.getByRole('textbox', { name: 'goal', exact: true })).toHaveValue('学习飞行');
    expect(screen.getByRole('combobox', { name: 'done', exact: true })).toHaveValue('false');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back to changes' }));
    // Saving the unchecked goal later must remain possible without widening the done operation.
    fireEvent.click(
      within(ungrouped).getByRole('checkbox', { name: 'Include goal in the next P' })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save selected as P (1)' }));
    await waitFor(() =>
      expect(publish).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          operations: [{ set: { path: `${path}/slots/done`, value: false } }],
          reason: 'Start with training',
        })
      )
    );
    expect(
      within(screen.getByLabelText('Event: Ungrouped manual changes')).getByRole('checkbox')
    ).not.toBeChecked();
    expect(activityMocks.value.inspectNode).not.toHaveBeenCalled();
  });

  it('initializes on first send and waits for the authoring view before dispatch', () => {
    bootstrapMocks.value.start.mockClear();
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    const controller = {
      busyAction: null,
      candidate,
      error: null,
      hasCollaborationConflict: false,
      isBusy: false,
      materialSources: [],
      notice: null,
      scenarios: { options: [], selectedId: candidate.id },
      sourceBusy: false,
    } as unknown as WorkspaceComposeReviewController;
    const surface = () => (
      <WorkspaceComposeReviewSurface candidate={candidate} controller={controller} />
    );

    const { rerender } = render(surface());
    expect(screen.getByRole('textbox', { name: 'Workspace instruction' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled();
    expect(screen.getByText('Add source')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Enable Draft activity' })).toBeNull();
    expect(bootstrapMocks.value.start).not.toHaveBeenCalled();
    sourceGenerationMocks.input = 'Update the title';
    rerender(surface());
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    expect(bootstrapMocks.value.start).toHaveBeenCalledOnce();
    expect(sourceGenerationMocks.send).not.toHaveBeenCalled();
    enableComposeActivity();
    rerender(surface());
    expect(sourceGenerationMocks.send).toHaveBeenCalledExactlyOnceWith(
      'Update the title',
      undefined
    );
    expect(sourceGenerationMocks.options?.workspaceAssistant).toMatchObject({
      workspaceRevision: 1,
    });
  });

  it('wires artifact, changed-node, and evidence controls to real review interactions', async () => {
    const starter = getProjectWorkspaceStarterCandidate('proj_1');
    const candidate = {
      ...starter,
      schemaBindings: getWorkspacePreviewCandidates('proj_1')[0]!.schemaBindings,
      yopsDraft: {
        ...starter.yopsDraft,
        operations: [
          {
            id: 'op_outcome',
            op: 'set',
            path: 'prd/summary/outcome',
            summary: 'Auditable rollout outcome',
            afterValue: 'Auditable rollout outcome',
          },
          {
            id: 'op_title',
            op: 'set',
            path: 'prd/requirements/canary/title',
            summary: 'Canary rollout',
            afterValue: 'Canary rollout',
            sourceRefs: ['material:brief'],
          },
        ],
      },
    };
    let resolveComparison!: (value: unknown) => void;
    comparisonMocks.validate.mockReturnValue(
      new Promise((resolve) => {
        resolveComparison = resolve;
      })
    );
    const prepareReview = vi.fn().mockResolvedValue(true);
    const decide = vi.fn().mockResolvedValue(null);
    const controller = {
      busyAction: null,
      candidate,
      chat: {
        error: null,
        input: '',
        isLoading: false,
        isStreaming: false,
        messages: [],
        send: vi.fn(),
        setInput: sourceGenerationMocks.fill,
        stop: vi.fn(),
        warning: null,
      },
      copyReceipt: vi.fn(),
      decide,
      decisionReason: '',
      error: null,
      hasCollaborationConflict: false,
      isBusy: false,
      materialSources: [],
      model: {
        availabilityError: null,
        change: vi.fn(),
        loading: false,
        ready: true,
        selectedModel: 'gpt-5.4-mini',
        selectedProvider: 'openai',
      },
      notice: null,
      prepareReview,
      renderedYaml: '',
      review: {
        changeProjection: null,
        commands: null,
        content: null,
        deterministicValidation: null,
        precondition: null,
        reviewSnapshot: null,
        transitionId: null,
        view: {
          capabilities: {
            accept: { disposition: 'allowed' },
            override: { disposition: 'denied' },
            reject: { disposition: 'allowed' },
          },
          checks: {
            replay: undefined,
            validation: undefined,
          },
          history: { observation: 'pending' },
          mode: 'proposal',
        },
      },
      scenarios: { options: [], selectedId: candidate.id },
      setDecisionReason: vi.fn(),
      sourceBusy: false,
      viewCommit: vi.fn(),
    } as unknown as WorkspaceComposeReviewController;
    const { rerender, unmount } = render(
      <WorkspaceComposeReviewSurface candidate={candidate} controller={controller} />
    );
    openInspector();

    expect(
      screen.queryByRole('navigation', { name: 'Workspace navigation' })
    ).not.toBeInTheDocument();
    const inspectWithoutHistory = screen.getByRole('button', { name: /^Inspect Outcome:/ });
    expect(inspectWithoutHistory).toBeDisabled();
    fireEvent.click(inspectWithoutHistory);
    expect(prepareReview).not.toHaveBeenCalled();
    selectDraftTool('Draft preview');
    expect(prepareReview).not.toHaveBeenCalled();
    expect(screen.getByRole('tab', { name: 'Draft preview', selected: true })).toBeVisible();
    expect(navigationMocks.replace).not.toHaveBeenCalled();
    navigationMocks.searchParams = new URLSearchParams('workspaceMode=review&reviewPane=changes');
    rerender(<WorkspaceComposeReviewSurface candidate={candidate} controller={controller} />);

    expect(screen.getByText('Loading the exact before and after values…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Content', exact: true })).toBeDisabled();
    expect(
      screen.queryByText('No Content or Schema changes available to review.')
    ).not.toBeInTheDocument();
    expect(comparisonMocks.validate).toHaveBeenCalledWith(candidate);
    await act(async () =>
      resolveComparison({
        ok: true,
        applied: 2,
        baselineRelations: [],
        previewRelations: [],
        yops: [],
        baselineTrees: [
          {
            key: 'prd',
            slots: {},
            children: [
              { key: 'summary', slots: { outcome: 'Previous outcome' }, children: [] },
              {
                key: 'requirements',
                slots: {},
                children: [{ key: 'canary', slots: { title: 'Previous title' }, children: [] }],
              },
            ],
          },
        ],
        previewTrees: [
          {
            key: 'prd',
            slots: {},
            children: [
              { key: 'summary', slots: { outcome: 'Auditable rollout outcome' }, children: [] },
              {
                key: 'requirements',
                slots: {},
                children: [{ key: 'canary', slots: { title: 'Canary rollout' }, children: [] }],
              },
            ],
          },
        ],
      })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    expect(screen.getByLabelText('Rendered result')).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
      'Field',
      'Value',
      'Type',
    ]);
    expect(screen.getAllByText('Auditable rollout outcome').length).toBeGreaterThan(0);
    expect(screen.queryByText('No rollout plan recorded.')).not.toBeInTheDocument();
    expect(screen.queryByText('internal-preview')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('navigation', { name: 'Workspace navigation' })
    ).not.toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Review views' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Draft preview' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(screen.queryByRole('button', { name: 'Validation' })).not.toBeInTheDocument();
    expect(document.querySelector('.workspace-rendered-review-theme')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Continue to decision' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Draft preview' })).toBeVisible();
    expect(
      screen.getByText('Review this draft to see its checks and decide whether to commit.')
    ).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'YAML' }));
    expect(screen.getByLabelText('YAML code view')).toHaveTextContent(
      'Saved Draft · Draft preview'
    );
    expect(within(screen.getByLabelText('YAML code view')).getByRole('heading')).toHaveTextContent(
      candidate.revision === undefined
        ? 'workspace-draft-state.yaml'
        : `workspace-draft-r${candidate.revision}-state.yaml`
    );
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    controller.review.reviewSnapshot = {
      projectId: 'proj_1',
      workspaceId: candidate.id,
      snapshotId: 'rvs_ready',
      review: {
        precondition: {
          workspaceRevision: candidate.revision,
          refHead: candidate.baseCommitHash,
          refName: candidate.targetBranch,
        },
      },
    } as never;
    rerender(<WorkspaceComposeReviewSurface candidate={candidate} controller={controller} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open Run' }));
    const checksTarget = new URL(navigationMocks.push.mock.calls.at(-1)?.[0], 'http://localhost');
    expect(checksTarget.pathname).toBe('/project/proj_1/checks/review%3Arvs_ready');
    expect(checksTarget.searchParams.get('returnTo')).toContain('workspaceMode=review');
    expect(checksTarget.searchParams.get('returnTo')).toContain('reviewPane=rendered');
    expect(snapshotMocks.list).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    expect(screen.getByLabelText('Rendered result')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Structure' }));
    expect(document.querySelector('.workspace-rendered-review-theme')).not.toBeInTheDocument();
    expect(await screen.findByLabelText('Workspace review structure')).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
      'Field',
      'Before',
      'After',
    ]);
    expect(screen.getByRole('table').querySelector('[data-diff-kind="added"]')).toBeNull();
    expect(
      screen
        .getByRole('table')
        .querySelectorAll('[data-diff-kind="modified"][data-diff-exact="true"]')
    ).toHaveLength(2);

    fireEvent.click(
      within(screen.getByRole('table')).getByTitle('prd/summary/outcome').closest('tr')!
    );
    const selectedChange = screen.getByRole('region', { name: 'Selected change' });
    expect(within(selectedChange).getByTitle('prd/summary/outcome')).toHaveTextContent(
      'prd.summary.outcome'
    );
    expect(within(selectedChange).getByText('Previous outcome')).toBeInTheDocument();
    expect(within(selectedChange).getByText('Auditable rollout outcome')).toBeInTheDocument();
    const reviewDetails = screen.getByRole('complementary', { name: 'Review Details' });
    expect(reviewDetails).toHaveTextContent('prd/summary/outcome');
    expect(reviewDetails).toHaveTextContent('Previous outcome');
    expect(reviewDetails).toHaveTextContent('Auditable rollout outcome');
    const detailsCard = within(reviewDetails).getByRole('region', {
      name: 'Selected review Details',
    });
    expect(detailsCard.nextElementSibling).toBe(
      within(reviewDetails).getByRole('region', { name: 'Review checks and actions' })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Collapse prd', exact: true }));
    expect(within(screen.getByRole('table')).queryByTitle('prd/summary/outcome')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Expand prd', exact: true }));
    expect(within(screen.getByRole('table')).getByTitle('prd/summary/outcome')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'YAML' }));
    const code = screen.getByLabelText('YAML code view');
    expect(code).toHaveTextContent('Saved Draft · Matches the prepared snapshot');
    const yamlDetails = screen.getByRole('region', { name: 'Selected review Details' });
    expect(yamlDetails.nextElementSibling).toBe(
      screen.getByRole('region', { name: 'Review checks and actions' })
    );
    controller.review.reviewSnapshot = {
      ...controller.review.reviewSnapshot,
      review: {
        precondition: {
          workspaceRevision: candidate.revision,
          refHead: 'sha256:different-branch-base',
          refName: candidate.targetBranch,
        },
      },
    } as never;
    rerender(<WorkspaceComposeReviewSurface candidate={candidate} controller={controller} />);
    expect(code).toHaveTextContent(
      'Saved Draft · Previous snapshot applies to a different version'
    );
    expect(code).not.toHaveTextContent('Matches the prepared snapshot');

    fireEvent.click(
      within(code)
        .getAllByRole('button', {
          name: /Select code path prd\/requirements\/canary\/title, line/,
        })
        .at(-1)!
    );
    expect(
      within(screen.getByRole('region', { name: 'Selected change' })).getByTitle(
        'prd/requirements/canary/title'
      )
    ).toHaveTextContent('prd.requirements.canary.title');
    expect(yamlDetails).toHaveTextContent('prd/requirements/canary/title');
    expect(screen.getAllByRole('region', { name: 'Review readiness' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Continue to decision' })).not.toBeInTheDocument();
    navigationMocks.searchParams = new URLSearchParams('workspaceMode=review&reviewPane=yaml');
    const newer = {
      workspaceRevision: 13,
      basis: { refName: 'main', refHead: null, baseDigest: 'empty' },
      compositionRevision: 1,
      base: { title: 'Old' },
      current: { title: 'New' },
      netDiff: [],
    };
    const loadLatest = vi.fn().mockResolvedValue(newer);
    enableComposeActivity();
    activityMocks.value = {
      ...activityMocks.value,
      view: { ...newer, workspaceRevision: 12, current: { title: 'Inspected' } },
      newActivity: newer,
      loadLatest,
    } as ReturnType<typeof useComposeActivity>;
    controller.review.reviewSnapshot = {
      ...controller.review.reviewSnapshot,
      review: { precondition: { workspaceRevision: 12, refHead: null, refName: 'main' } },
    } as never;
    rerender(<WorkspaceComposeReviewSurface candidate={candidate} controller={controller} />);
    expect(screen.queryByRole('button', { name: 'Continue to decision' })).not.toBeInTheDocument();
    expect(
      screen.getByText(
        'The previous snapshot does not cover the current Draft, branch base, or saved Schema.'
      )
    ).toBeInTheDocument();
    expect(screen.getByLabelText('YAML code view')).toHaveTextContent(
      'Saved Draft · Previous snapshot applies to a different version'
    );
    expect(prepareReview).not.toHaveBeenCalled();
    expect(decide).not.toHaveBeenCalled();
    expect(screen.getByText(/Workspace r13 is available/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Workspace draft r12/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Review changes' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Review changes' }));
    expect(prepareReview).not.toHaveBeenCalled();
    expect(screen.getByLabelText('YAML code view')).toHaveTextContent('Inspected');
    fireEvent.click(screen.getByRole('button', { name: 'Load latest Draft' }));
    expect(loadLatest).toHaveBeenCalledOnce();
    activityMocks.value = { ...activityMocks.value, view: newer, newActivity: null } as ReturnType<
      typeof useComposeActivity
    >;
    rerender(<WorkspaceComposeReviewSurface candidate={candidate} controller={controller} />);
    prepareReview.mockImplementationOnce(async (onPrepared) => {
      onPrepared({
        projectId: candidate.projectId,
        workspaceId: candidate.id,
        snapshotId: 'rvs_new',
        review: { precondition: { refName: 'feature/review', workspaceRevision: 13 } },
      });
      return true;
    });
    fireEvent.click(screen.getByRole('button', { name: 'Review changes' }));
    expect(await screen.findByRole('tab', { name: 'Review', selected: true })).toBeVisible();
    expect(navigationMocks.replace).toHaveBeenCalledWith(
      expect.stringContaining('workspaceMode=compose'),
      { scroll: false }
    );
    expect(prepareReview).toHaveBeenCalledWith(expect.any(Function), newer);
    expect(decide).not.toHaveBeenCalled();
    unmount();
    navigationMocks.replace.mockClear();
    prepareReview.mock.calls.at(-1)![0]({
      projectId: candidate.projectId,
      workspaceId: candidate.id,
      snapshotId: 'rvs_delayed',
      review: { precondition: { refName: 'feature/review' } },
    });
    expect(navigationMocks.replace).not.toHaveBeenCalled();
  });

  it.each([
    false,
    true,
  ])('reviews the complete Base-to-Draft instead of only the selected event (update=%s)', async (update) => {
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    Object.assign(candidate, { authoringLedger: { actions: [] } });
    navigationMocks.searchParams = new URLSearchParams('workspaceMode=review&reviewPane=changes');
    const current = {
      domain: 't3x.dev/semantic-content',
      version: 1,
      content: {
        relations: [{ from: 'prd/temperature', to: 'prd', type: 'precedes' }],
        trees: [
          {
            key: 'prd',
            slots: {},
            children: [
              {
                key: 'temperature',
                children: [],
                slots: { title: '气温', acceptance: ['低于20度'] },
              },
            ],
          },
        ],
      },
    };
    const before = update ? JSON.parse(JSON.stringify(current)) : {};
    if (update) before.content.trees[0].children[0].slots.acceptance = ['低于30度'];
    activityMocks.value = {
      enabled: true,
      loading: false,
      error: null,
      actions: [],
      cards: {},
      view: {
        base: {},
        current,
        workspaceRevision: 7,
        basis: { refName: 'main', refHead: 'sha256:123456789abcdef', baseDigest: 'base' },
        compositionRevision: 4,
        selected: {
          before,
          after: current,
          cards: [
            {
              nodeId: 'temperature-content',
              path: 'content/trees/[key=prd]/children/[key=temperature]/slots/acceptance',
              before: update ? ['低于30度'] : undefined,
              after: ['低于20度'],
            },
          ],
        },
        netDiff: [
          {
            nodeId: 'temperature-title',
            path: 'content/trees/[key=prd]/children/[key=temperature]/slots/title',
            after: '气温',
          },
          {
            nodeId: 'temperature-content',
            path: 'content/trees/[key=prd]/children/[key=temperature]/slots/acceptance',
            after: ['低于20度'],
          },
        ],
      },
    } as unknown as ReturnType<typeof useComposeActivity>;
    const prepareReview = vi.fn();
    const controller = {
      candidate,
      busyAction: null,
      isBusy: false,
      error: null,
      notice: null,
      hasCollaborationConflict: false,
      materialSources: [],
      sourceBusy: false,
      scenarios: { options: [], selectedId: candidate.id },
      prepareReview,
      chat: {
        error: null,
        input: '',
        isLoading: false,
        isStreaming: false,
        messages: [],
        send: vi.fn(),
        setInput: sourceGenerationMocks.fill,
        stop: vi.fn(),
        warning: null,
      },
      model: { loading: false, ready: true, selectedModel: 'gpt-5.4', selectedProvider: 'openai' },
      review: {
        changeProjection: null,
        commands: null,
        content: null,
        deterministicValidation: null,
        precondition: null,
        reviewSnapshot: null,
        transitionId: null,
        view: null,
      },
    } as unknown as WorkspaceComposeReviewController;
    render(
      <WorkspaceComposeReviewSurface
        candidate={candidate}
        controller={controller}
        previewRequested
      />
    );
    const structure = await screen.findByLabelText('Workspace review structure');
    expect(within(structure).getByTitle('sha256:123456789abcdef')).toHaveTextContent('1234567');
    expect(within(structure).queryByText(/低于30度/)).not.toBeInTheDocument();
    expect(screen.queryByText(/1 modified/)).not.toBeInTheDocument();
    expect(within(structure).getAllByText('气温').length).toBeGreaterThan(0);
    expect(within(structure).getAllByText('低于20度').length).toBeGreaterThan(0);
    expect(screen.getByText('Base and Draft relations')).toBeInTheDocument();
    fireEvent.click(
      within(screen.getByRole('navigation', { name: 'Review views' })).getByRole('button', {
        name: 'YAML',
      })
    );
    expect(screen.getByLabelText('YAML code view')).toBeVisible();
    expect(screen.queryByLabelText('Draft Content YAML')).toBeNull();
    const details = screen.getByRole('region', { name: 'Selected review Details' });
    fireEvent.click(screen.getByRole('button', { name: 'Compare full YAML' }));
    expect(screen.queryByLabelText('YAML code view')).toBeNull();
    expect(screen.getByLabelText('Base Content YAML')).toBeVisible();
    expect(screen.getByLabelText('Draft Content YAML')).toHaveTextContent('precedes');
    expect(details.nextElementSibling).toBe(
      screen.getByRole('region', { name: 'Review checks and actions' })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Show field diff' }));
    expect(screen.queryByLabelText('Base Content YAML')).toBeNull();
    expect(screen.getByLabelText('YAML code view')).toBeVisible();
    expect(prepareReview).not.toHaveBeenCalled();
  });

  it('redirects legacy Checks to the repository history without preparing a new review', async () => {
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    navigationMocks.searchParams = new URLSearchParams('workspaceMode=review&reviewPane=checks');
    const controller = {
      busyAction: null,
      candidate,
      chat: {
        error: null,
        input: '',
        isLoading: false,
        isStreaming: false,
        messages: [],
        send: vi.fn(),
        setInput: sourceGenerationMocks.fill,
        stop: vi.fn(),
        warning: null,
      },
      error: null,
      hasCollaborationConflict: false,
      isBusy: false,
      materialSources: [],
      model: {
        availabilityError: null,
        change: vi.fn(),
        loading: false,
        ready: true,
        selectedModel: 'gpt-5.4-mini',
        selectedProvider: 'openai',
      },
      notice: null,
      prepareReview: vi.fn(),
      renderedYaml: '',
      review: {
        changeProjection: null,
        commands: null,
        content: null,
        deterministicValidation: null,
        precondition: null,
        reviewSnapshot: null,
        transitionId: null,
        view: {
          checks: {
            objectIntegrity: 'verified',
            replay: { observation: 'observed', outcomes: ['verified'], runs: [] },
            validation: {
              observation: 'observed',
              outcomes: ['failed'],
              runs: [
                {
                  predicate: {
                    outcome: 'failed',
                    gaps: [
                      {
                        code: 'REQUIRED_EVIDENCE_MISSING',
                        path: 'summary/audience',
                        message: 'summary/audience needs accepted source evidence.',
                      },
                    ],
                  },
                },
              ],
            },
          },
          history: { observation: 'not_committed' },
          mode: 'transition',
        },
      },
      scenarios: { options: [], selectedId: candidate.id },
      sourceBusy: false,
    } as unknown as WorkspaceComposeReviewController;

    render(
      <WorkspaceComposeReviewSurface
        candidate={candidate}
        controller={controller}
        previewRequested
      />
    );

    await waitFor(() => expect(navigationMocks.replace).toHaveBeenCalled());
    const target = new URL(navigationMocks.replace.mock.calls.at(-1)?.[0], 'http://localhost');
    expect(target.pathname).toBe('/t3x-dev/test-project/checks');
    expect(target.searchParams.get('workspace')).toBe(candidate.id);
    expect(controller.prepareReview).not.toHaveBeenCalled();
    expect(snapshotMocks.list).not.toHaveBeenCalled();
  });

  it('links the inspected Draft to its fixed Review and can explicitly prepare another', async () => {
    enableComposeActivity();
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    const view = activityMocks.value!.view!;
    Object.assign(view, {
      workspaceRevision: candidate.revision ?? view.workspaceRevision,
      fixedReview: { snapshotId: 'rvs_5678', number: '3' },
      hasChanges: true,
      base: { title: 'Old' },
      current: { title: 'New' },
    });
    const controller = {
      candidate,
      materialSources: [],
      isBusy: false,
      busyAction: null,
      scenarios: { options: [], selectedId: candidate.id },
      review: { content: null, deterministicValidation: null, reviewSnapshot: null, view: null },
      prepareReview: vi.fn(),
    } as unknown as WorkspaceComposeReviewController;
    const surface = () => (
      <WorkspaceComposeReviewSurface
        candidate={candidate}
        controller={controller}
        previewRequested
      />
    );
    const { rerender } = render(surface());
    expect(screen.getByRole('link', { name: 'Open review' })).toHaveAttribute(
      'href',
      expect.stringContaining('/reviews/3')
    );
    expect(screen.getByText('Recorded in fixed review')).toBeInTheDocument();
    expect(controller.prepareReview).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Prepare new review' }));
    await waitFor(() =>
      expect(controller.prepareReview).toHaveBeenCalledExactlyOnceWith(expect.any(Function), view)
    );
    activityMocks.value!.newActivity = { ...view, workspaceRevision: view.workspaceRevision + 1 };
    rerender(surface());
    expect(screen.queryByRole('link', { name: 'Open review' })).toBeNull();
    expect(controller.prepareReview).toHaveBeenCalledOnce();
    activityMocks.value!.newActivity = null;
    activityMocks.value!.readCurrentDraft = vi.fn().mockResolvedValue(structuredClone(view));
    rerender(surface());
    fireEvent.click(screen.getByRole('link', { name: 'Open review' }));
    expect(screen.getByRole('textbox', { name: 'Workspace instruction' })).toBeVisible();
    expect(await screen.findByRole('region', { name: 'Pinned review' })).toHaveTextContent(
      'rvs_5678'
    );
    expect(controller.prepareReview).toHaveBeenCalledOnce();
  });

  it('shows the matching saved action and original YOps beside a selected Review diff', () => {
    enableComposeActivity();
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    const action = {
      actionId: 'a1',
      sequence: 1,
      channel: 'assistant' as const,
      actor: {
        kind: 'service' as const,
        id: 'service:t3x-proposal-generator',
        delegator: { kind: 'human', id: 'human:local-user' },
      },
      publishedAt: '2026-10-09T11:00:00Z',
      beforeRevision: 0,
      afterRevision: 1,
      operations: [{ set: { path: 'prd/summary/outcome', value: 'After' } }],
      reason: 'Apply generated changes to Draft',
      generation: {
        transitionId: 'trn_1',
        preparationDigest: 'sha256:test',
        preparation: { bindings: [{ reason: 'Clarify the intended outcome.' }] },
      },
    };
    const card = {
      nodeId: 'outcome',
      path: 'prd/summary/outcome',
      before: 'Before',
      after: 'After',
    };
    const otherCard = {
      nodeId: 'title',
      path: 'prd/summary/title',
      before: 'Old title',
      after: 'New title',
    };
    activityMocks.value!.actions = [action];
    activityMocks.value!.cards = {
      a1: [
        {
          ...card,
          path: 'content/trees/[key=prd]/children/[key=summary]/slots/outcome',
        },
      ],
    };
    Object.assign(activityMocks.value!.view!, {
      base: { prd: { summary: { outcome: 'Before', title: 'Old title', priority: 'must' } } },
      current: { prd: { summary: { outcome: 'After', title: 'New title', priority: 'must' } } },
      actions: [action],
      netDiff: [card, otherCard],
      hasChanges: true,
    });
    const prefillAssistant = vi.fn();
    const controller = {
      prefillAssistant,
      candidate,
      isBusy: false,
      materialSources: [],
      busyAction: null,
      scenarios: { options: [], selectedId: candidate.id },
      review: { content: null, deterministicValidation: null, reviewSnapshot: null, view: null },
    } as unknown as WorkspaceComposeReviewController;
    render(
      <WorkspaceComposeReviewSurface
        candidate={candidate}
        controller={controller}
        previewRequested
      />
    );

    expect(screen.getByRole('complementary', { name: 'Review Details' })).toHaveTextContent(
      'prd/summary/outcome'
    );
    fireEvent.click(
      within(screen.getByRole('table')).getByTitle('prd/summary/outcome').closest('tr')!
    );
    const details = screen.getByRole('complementary', { name: 'Review Details' });
    expect(details).toHaveTextContent('Before');
    expect(details).toHaveTextContent('After');
    const actionDetails = within(details).getByRole('region', { name: 'Action details' });
    expect(actionDetails).toHaveTextContent('Latest saved action affecting this path · A1');
    expect(actionDetails).toHaveTextContent('T3X proposal generator / AI');
    expect(actionDetails).toHaveTextContent('Published by');
    expect(actionDetails).toHaveTextContent('Clarify the intended outcome.');
    fireEvent.click(within(actionDetails).getByText('View exact YOps · 1 operation'));
    expect(actionDetails).toHaveTextContent('"prd/summary/outcome"');
    fireEvent.click(
      within(screen.getByRole('table')).getByTitle('prd/summary/title').closest('tr')!
    );
    const otherDetails = screen.getByRole('complementary', { name: 'Review Details' });
    expect(otherDetails).toHaveTextContent('Old title');
    expect(otherDetails).toHaveTextContent('New title');
    expect(within(otherDetails).queryByRole('region', { name: 'Action details' })).toBeNull();
    expect(otherDetails).toHaveTextContent('Saved action details are unavailable');
    fireEvent.click(
      within(screen.getByRole('table')).getByTitle('prd/summary/priority').closest('tr')!
    );
    const unchangedDetails = screen.getByRole('complementary', { name: 'Review Details' });
    expect(unchangedDetails).toHaveTextContent('prd/summary/priority');
    expect(unchangedDetails).toHaveTextContent('Matches Base · no change');
    expect(unchangedDetails).toHaveTextContent(
      'This path matches Base; no saved action is attributed to it.'
    );
    expect(within(unchangedDetails).queryByRole('region', { name: 'Action details' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    const preview = screen.getByRole('region', { name: 'Content result preview' });
    fireEvent.click(
      within(preview)
        .getByTitle('content/trees/[key=prd]/children/[key=summary]/slots/priority')
        .closest('tr')!
    );
    expect(screen.getByRole('complementary', { name: 'Review Details' })).toHaveTextContent(
      'prd/summary/priority'
    );
    expect(screen.getByRole('complementary', { name: 'Review Details' })).toHaveTextContent(
      'Matches Base · no change'
    );
    expect(screen.queryByText('Selected change · actions')).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Ask AI to revise' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Ask AI to revise' }));
    expect(prefillAssistant).toHaveBeenCalledWith('Revise prd/summary/priority: ');
    expect(screen.getByRole('textbox', { name: 'Workspace instruction' })).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Workspace Review' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open Draft' }));
    selectDraftTool('Draft preview');
    fireEvent.click(screen.getByRole('button', { name: 'Structure' }));
    fireEvent.click(within(screen.getByRole('table')).getByTitle('prd/summary').closest('tr')!);
    expect(
      within(screen.getByRole('complementary', { name: 'Review Details' })).getByRole('region', {
        name: 'Action details',
      })
    ).toHaveTextContent('Clarify the intended outcome.');
  });

  it('shows business fields for an unmarked semantic first Draft', () => {
    enableComposeActivity();
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    const content = {
      trees: [
        {
          key: 'prd',
          slots: {},
          children: [{ key: 'product', slots: { title: 'New draft' }, children: [] }],
        },
      ],
    };
    Object.assign(activityMocks.value!.view!, {
      basis: { refName: 'main', refHead: null, baseDigest: 'empty' },
      base: {},
      current: { content },
      netDiff: [{ nodeId: 'content', path: 'content', after: content }],
      hasChanges: true,
    });
    const controller = {
      candidate,
      isBusy: false,
      materialSources: [],
      busyAction: null,
      scenarios: { options: [], selectedId: candidate.id },
      review: { content: null, deterministicValidation: null, reviewSnapshot: null, view: null },
    } as unknown as WorkspaceComposeReviewController;
    render(
      <WorkspaceComposeReviewSurface
        candidate={candidate}
        controller={controller}
        previewRequested
      />
    );

    const structure = within(screen.getByLabelText('Workspace review structure'));
    expect(structure.getByText('1 added')).toBeInTheDocument();
    expect(structure.getByText(/Empty base compared with Workspace draft/)).toBeInTheDocument();
    const rows = within(structure.getByRole('table'));
    expect(rows.getByTitle('prd/product/title')).toBeInTheDocument();
    expect(rows.queryByTitle('content/trees')).not.toBeInTheDocument();
  });

  it.each([
    ['sha256:abcdef0123456789', 'Base commit abcdef0 (empty Content)'],
    [null, 'Empty base'],
  ])('identifies the comparison baseline %s without confusing the hash prefix or an imported base', (baseCommitHash, label) => {
    const candidate = { ...getWorkspacePreviewCandidates('proj_1')[0], baseCommitHash };
    const controller = {
      candidate,
      scenarios: { options: [] },
      materialSources: [],
      review: {
        deterministicValidation: {
          ok: true,
          baselineTrees: [],
          baselineRelations: [],
          previewTrees: [{ key: 'prd', slots: { title: 'New draft' }, children: [] }],
        },
        content: null,
        reviewSnapshot: null,
        view: null,
      },
    } as unknown as WorkspaceComposeReviewController;
    render(
      <WorkspaceComposeReviewSurface
        candidate={candidate}
        controller={controller}
        previewRequested
      />
    );
    expect(screen.getByLabelText('Workspace review structure')).toHaveTextContent(label!);
    if (baseCommitHash) expect(screen.getByTitle(baseCommitHash)).toHaveTextContent('abcdef0');
    expect(screen.queryByText('Base sha256:')).not.toBeInTheDocument();
  });

  it.each([
    undefined,
    0,
    7,
  ])('does not invent a revision for a draft YAML preview: %s', (revision) => {
    const candidate = { ...getWorkspacePreviewCandidates('proj_1')[0], revision };
    const controller = {
      candidate,
      scenarios: { options: [] },
      materialSources: [],
      review: {
        content: null,
        reviewSnapshot: null,
        view: null,
        deterministicValidation: {
          ok: true,
          baselineTrees: [],
          previewTrees: [{ key: 'prd', slots: { title: 'Draft' }, children: [] }],
        },
      },
    } as unknown as WorkspaceComposeReviewController;
    render(
      <WorkspaceComposeReviewSurface
        candidate={candidate}
        controller={controller}
        previewRequested
      />
    );
    expect(screen.getByLabelText('Workspace review structure')).toHaveTextContent(
      revision === undefined ? 'Workspace draft revision unknown' : `Workspace draft r${revision}`
    );
    fireEvent.click(screen.getByRole('button', { name: 'YAML' }));
    expect(within(screen.getByLabelText('YAML code view')).getByRole('heading')).toHaveTextContent(
      revision === undefined
        ? 'workspace-draft-state.yaml'
        : `workspace-draft-r${revision}-state.yaml`
    );
  });

  it('normalizes a stale validation review pane to Changes', () => {
    enableComposeActivity();
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    navigationMocks.searchParams = new URLSearchParams(
      'workspaceMode=review&reviewPane=validation'
    );
    const controller = {
      busyAction: null,
      candidate,
      chat: {
        error: null,
        input: '',
        isLoading: false,
        isStreaming: false,
        messages: [],
        send: vi.fn(),
        setInput: sourceGenerationMocks.fill,
        stop: vi.fn(),
        warning: null,
      },
      error: null,
      hasCollaborationConflict: false,
      isBusy: false,
      materialSources: [],
      model: {
        availabilityError: null,
        change: vi.fn(),
        loading: false,
        ready: true,
        selectedModel: 'gpt-5.4-mini',
        selectedProvider: 'openai',
      },
      notice: null,
      prepareReview: vi.fn(),
      renderedYaml: '',
      review: {
        changeProjection: null,
        commands: null,
        content: null,
        deterministicValidation: null,
        precondition: null,
        reviewSnapshot: null,
        transitionId: null,
        view: null,
      },
      scenarios: { options: [], selectedId: candidate.id },
      sourceBusy: false,
    } as unknown as WorkspaceComposeReviewController;

    const view = render(
      <WorkspaceComposeReviewSurface candidate={candidate} controller={controller} />
    );

    expect(screen.queryByRole('button', { name: 'Validation' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Structure' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    expect(screen.getByRole('region', { name: 'Review readiness' })).toBeInTheDocument();
    expect(
      within(screen.getByRole('navigation', { name: 'Review views' }))
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label'))
    ).toEqual(['Structure', 'YAML', 'Preview']);
    expect(navigationMocks.replace).toHaveBeenCalledWith(
      '/t3x-dev/test-project/workspaces?workspaceMode=review&reviewPane=changes',
      { scroll: false }
    );

    navigationMocks.searchParams = new URLSearchParams();
    view.rerender(<WorkspaceComposeReviewSurface candidate={candidate} controller={controller} />);
    expect(screen.getByRole('textbox', { name: 'Workspace instruction' })).toBeVisible();
    expect(screen.queryByRole('tab', { name: 'Draft preview', selected: true })).toBeNull();
  });

  it.each([
    'source',
    'delivery',
  ] as const)('moves the legacy %s link out of Review and preserves its Workspace and branch', (tool) => {
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    const controller = {
      candidate,
      isBusy: false,
      materialSources: [],
      review: {},
      scenarios: { options: [] },
    } as unknown as WorkspaceComposeReviewController;
    navigationMocks.searchParams = new URLSearchParams(
      `workspace=ws%3Amain&branch=feature&workspaceMode=review&reviewPane=${tool}`
    );
    render(<WorkspaceComposeReviewSurface candidate={candidate} controller={controller} />);
    const target = new URL(navigationMocks.replace.mock.calls.at(-1)?.[0], 'http://localhost');
    expect(target.searchParams.get('workspaceTool')).toBe(tool);
    expect(target.searchParams.get('reviewPane')).toBeNull();
    expect(target.searchParams.get('workspace')).toBe('ws:main');
    expect(target.searchParams.get('branch')).toBe('feature');
    expect(target.searchParams.get('workspaceMode')).toBe(
      tool === 'delivery' ? 'review' : 'compose'
    );
    expect(screen.queryByRole('navigation', { name: 'Review views' })).not.toBeInTheDocument();
    const name = tool === 'delivery' ? 'Delivery' : 'Source configuration';
    expect(screen.getByRole('tab', { name, selected: true })).toBeVisible();
    expect(screen.queryByRole('tablist', { name: 'Workspace stage' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Workspace stage' })).toBeNull();
    fireEvent.click(
      screen.getByRole('button', {
        name: tool === 'delivery' ? 'Back to Draft preview' : 'Close Source configuration tab',
      })
    );
    const back = new URL(navigationMocks.replace.mock.calls.at(-1)?.[0], 'http://localhost');
    expect(back.searchParams.get('workspaceTool')).toBeNull();
    expect(back.searchParams.get('reviewPane')).toBe(tool === 'delivery' ? 'changes' : null);
    expect(back.searchParams.get('workspace')).toBe('ws:main');
    expect(back.searchParams.get('branch')).toBe('feature');
  });

  it.each([
    'reviewPane',
    'workspaceTool',
  ])('opens Compose without starting the editor or saving from a legacy %s=edit URL', (parameter) => {
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    navigationMocks.searchParams = new URLSearchParams(
      `workspace=ws%3Amain&branch=feature&workspaceMode=review&${parameter}=edit`
    );
    render(
      <WorkspaceComposeReviewSurface
        candidate={candidate}
        controller={
          {
            candidate,
            isBusy: false,
            materialSources: [],
            scenarios: { options: [], selectedId: candidate.id },
          } as unknown as WorkspaceComposeReviewController
        }
      />
    );
    expect(screen.queryByRole('dialog', { name: 'Edit Workspace Draft' })).not.toBeInTheDocument();
    expect(bootstrapMocks.value.start).not.toHaveBeenCalled();
    const target = new URL(navigationMocks.replace.mock.calls.at(-1)?.[0], 'http://localhost');
    expect(target.searchParams.get('workspaceMode')).toBe('compose');
    expect(target.searchParams.get('workspace')).toBe('ws:main');
    expect(target.searchParams.get('branch')).toBe('feature');
    expect(target.searchParams.get(parameter)).toBeNull();
  });

  it('returns from Delivery to the exact review snapshot, rejecting external return targets', () => {
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    const controller = {
      candidate,
      isBusy: false,
      materialSources: [],
      review: {},
      scenarios: { options: [] },
    } as unknown as WorkspaceComposeReviewController;
    const back =
      '/project/proj_1?tab=workspaces&workspace=ws%3Amain&workspaceMode=review&reviewSnapshot=rvs_saved';
    navigationMocks.searchParams = new URLSearchParams({
      workspaceTool: 'delivery',
      workspaceMode: 'review',
      returnTo: back,
    });
    const view = render(
      <WorkspaceComposeReviewSurface candidate={candidate} controller={controller} />
    );
    selectDraftTool('Changes');
    navigationMocks.searchParams = new URLSearchParams('workspaceMode=compose');
    view.rerender(<WorkspaceComposeReviewSurface candidate={candidate} controller={controller} />);
    selectDraftTool('Delivery');
    fireEvent.click(screen.getByRole('button', { name: 'Back to Review snapshot' }));
    expect(navigationMocks.push).toHaveBeenCalledWith(back);
    navigationMocks.searchParams = new URLSearchParams({
      workspaceTool: 'delivery',
      workspaceMode: 'review',
      returnTo: 'https://outside.example/review',
    });
    view.rerender(<WorkspaceComposeReviewSurface candidate={candidate} controller={controller} />);
    expect(
      screen.queryByRole('button', { name: 'Back to Review snapshot' })
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back to Draft preview' })).toBeVisible();
  });

  it('lets Compose keep the default Schema or pin another published Schema', () => {
    enableComposeActivity();
    const bindSchema = vi.fn();
    const candidate = getProjectWorkspaceStarterCandidate('proj_1');
    render(
      <WorkspaceComposeReviewSurface
        candidate={candidate}
        controller={
          {
            busyAction: null,
            bindSchema,
            candidate,
            chat: {
              error: null,
              input: '',
              isLoading: false,
              isStreaming: false,
              messages: [],
              send: vi.fn(),
              setInput: sourceGenerationMocks.fill,
              stop: vi.fn(),
              warning: null,
            },
            error: null,
            hasCollaborationConflict: false,
            isBusy: false,
            materialSources: [],
            model: {
              availabilityError: null,
              change: vi.fn(),
              loading: false,
              ready: true,
              selectedModel: 'gpt-5.4',
              selectedProvider: 'openai',
            },
            notice: null,
            scenarios: { options: [], selectedId: candidate.id },
            sourceBusy: false,
          } as unknown as WorkspaceComposeReviewController
        }
      />
    );
    openInspector();

    expect(screen.queryByRole('combobox', { name: 'Workspace schema' })).not.toBeInTheDocument();
    selectDraftTool('Structure');
    expect(screen.queryByRole('tablist', { name: 'Change scope' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Schema', exact: true }));
    const draft = screen.getByRole('region', { name: 'Current Draft' });
    const schema = within(draft).getByRole('combobox', { name: 'Workspace schema' });
    expect(
      within(draft).queryByRole('button', { name: 'Toggle current Draft' })
    ).not.toBeInTheDocument();
    expect(within(draft).queryByRole('button', { name: 'Edit Draft' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Advanced tools' })).toBeNull();
    expect(schema).toHaveValue('default');
    expect(
      within(schema).getByRole('option', { name: 'Default · PRD Schema v2' })
    ).toBeInTheDocument();
    fireEvent.change(schema, { target: { value: 't3x/prompt@v1' } });
    expect(bindSchema).toHaveBeenCalledWith(
      expect.objectContaining({ canonicalName: 't3x/prompt', version: 'v1' })
    );
  });

  it('renders complete authoring Draft in Review even while a single Compose action is selected', async () => {
    const candidate = {
      ...getProjectWorkspaceStarterCandidate('proj_1'),
      title: 'Main workspace',
      summary: 'Collect source evidence and build the next structured state commit.',
      schemaBindings: getWorkspacePreviewCandidates('proj_1')[0]!.schemaBindings,
    };
    const weatherTree = [
      {
        key: 'prd',
        slots: {},
        children: [
          {
            key: 'requirements',
            slots: {},
            children: [{ key: 'weather', slots: { title: '天气为晴天' }, children: [] }],
          },
        ],
      },
    ];
    const current = {
      domain: 't3x.dev/semantic-content',
      version: 1,
      content: { trees: weatherTree, relations: [] },
    };
    const cards = [
      {
        nodeId: 'weather',
        path: 'content/trees/[key=prd]/children/[key=requirements]/children/[key=weather]/slots/title',
        after: '天气为晴天',
      },
      { nodeId: 'domain', path: 'domain', after: 't3x.dev/semantic-content' },
      { nodeId: 'version', path: 'version', after: 1 },
    ];
    activityMocks.value = {
      enabled: true,
      loading: false,
      error: null,
      actions: [],
      cards: {},
      cursor: null,
      node: null,
      nodeLoading: false,
      nodeError: null,
      nodeCursor: null,
      notice: null,
      newActivity: null,
      compositionRevision: 2,
      workspaceRevision: 4,
      basis: { refName: 'main', refHead: null, baseDigest: 'empty' },
      refresh: vi.fn(),
      loadOlder: vi.fn(),
      loadLatest: vi.fn(),
      inspectNode: vi.fn(),
      selectActionNode: vi.fn(),
      loadOlderNode: vi.fn(),
      publish: vi.fn(),
      publishCandidate: vi.fn(),
      createAssistantConversation: vi.fn(),
      view: {
        schema: 't3x.application/workspace-authoring-view/v1',
        projectionVersion: 1,
        workspaceRevision: 4,
        compositionRevision: 2,
        basis: { refName: 'main', refHead: null, baseDigest: 'empty' },
        actions: [],
        selected: null,
        netDiff: cards,
        node: null,
        nextBeforeSequence: null,
        base: {},
        current,
      },
    } as unknown as ReturnType<typeof useComposeActivity>;
    if (activityMocks.value.view) {
      Object.assign(activityMocks.value.view, {
        selected: {
          before: {},
          after: {
            ...current,
            content: {
              trees: [{ key: 'isolated', slots: { title: 'Selected action only' }, children: [] }],
              relations: [],
            },
          },
          cards: [],
        },
      });
    }
    const controller = {
      busyAction: null,
      candidate,
      chat: {
        error: null,
        input: '',
        isLoading: false,
        isStreaming: false,
        messages: [],
        send: vi.fn(),
        setInput: sourceGenerationMocks.fill,
        stop: vi.fn(),
        warning: null,
      },
      error: null,
      hasCollaborationConflict: false,
      isBusy: false,
      materialSources: [],
      model: {
        availabilityError: null,
        change: vi.fn(),
        loading: false,
        ready: true,
        selectedModel: 'gpt-5.4-mini',
        selectedProvider: 'openai',
      },
      notice: null,
      prepareReview: vi.fn(),
      renderedYaml: '',
      review: {
        changeProjection: null,
        commands: null,
        content: null,
        deterministicValidation: null,
        precondition: null,
        reviewSnapshot: null,
        transitionId: null,
        view: null,
      },
      scenarios: { options: [], selectedId: candidate.id },
      sourceBusy: false,
    } as unknown as WorkspaceComposeReviewController;

    render(
      <WorkspaceComposeReviewSurface
        candidate={candidate}
        controller={controller}
        previewRequested
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    expect(screen.getByLabelText('Rendered result')).toBeInTheDocument();
    expect(screen.getAllByText('天气为晴天').length).toBeGreaterThan(0);
    expect(screen.getByRole('region', { name: 'Content result preview' })).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
      'Field',
      'Value',
      'Type',
    ]);
    expect(screen.queryByText('Selected action only')).not.toBeInTheDocument();
    expect(screen.queryByText('No outcome has been recorded.')).not.toBeInTheDocument();
    expect(screen.queryByText(candidate.summary)).not.toBeInTheDocument();
    expect(screen.queryByText('No rollout plan recorded.')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Structure' }));
    expect(await screen.findByLabelText('Workspace review structure')).toBeInTheDocument();
    expect(screen.queryByText('No structured changes are prepared yet')).not.toBeInTheDocument();
    expect(
      within(screen.getByRole('table')).getByTitle('prd/requirements/weather/title')
    ).toBeInTheDocument();
  });

  it('disables both subjects when the inherited branch State has no changes', async () => {
    const candidate = {
      ...getProjectWorkspaceStarterCandidate('proj_1'),
      targetBranch: 'dev4',
      schemaBindings: getWorkspacePreviewCandidates('proj_1')[0]!.schemaBindings,
    };
    const inherited = {
      domain: 't3x.dev/semantic-content',
      version: 1,
      content: {
        trees: [
          {
            key: 'prd',
            slots: {},
            children: [
              {
                key: 'requirements',
                slots: {},
                children: [{ key: 'weather', slots: { title: '天气为晴天' }, children: [] }],
              },
            ],
          },
        ],
        relations: [],
      },
    };
    activityMocks.value = {
      enabled: true,
      loading: false,
      error: null,
      actions: [],
      cards: {},
      cursor: null,
      node: null,
      nodeLoading: false,
      nodeError: null,
      nodeCursor: null,
      notice: null,
      newActivity: null,
      compositionRevision: 0,
      workspaceRevision: 1,
      basis: { refName: 'dev4', refHead: 'sha256:main', baseDigest: 'main' },
      refresh: vi.fn(),
      loadOlder: vi.fn(),
      loadLatest: vi.fn(),
      inspectNode: vi.fn(),
      selectActionNode: vi.fn(),
      loadOlderNode: vi.fn(),
      publish: vi.fn(),
      publishCandidate: vi.fn(),
      createAssistantConversation: vi.fn(),
      view: {
        schema: 't3x.application/workspace-authoring-view/v1',
        projectionVersion: 1,
        workspaceRevision: 1,
        compositionRevision: 0,
        basis: { refName: 'dev4', refHead: 'sha256:main', baseDigest: 'main' },
        actions: [],
        selected: null,
        netDiff: [],
        node: null,
        nextBeforeSequence: null,
        base: inherited,
        current: inherited,
        hasChanges: false,
      },
    } as unknown as ReturnType<typeof useComposeActivity>;
    const controller = {
      busyAction: null,
      candidate,
      chat: {
        error: null,
        input: '',
        isLoading: false,
        isStreaming: false,
        messages: [],
        send: vi.fn(),
        setInput: sourceGenerationMocks.fill,
        stop: vi.fn(),
        warning: null,
      },
      error: null,
      hasCollaborationConflict: false,
      isBusy: false,
      materialSources: [],
      model: {
        availabilityError: null,
        change: vi.fn(),
        loading: false,
        ready: true,
        selectedModel: 'gpt-5.4-mini',
        selectedProvider: 'openai',
      },
      notice: null,
      prepareReview: vi.fn(),
      renderedYaml: '',
      review: {
        changeProjection: null,
        commands: null,
        content: null,
        deterministicValidation: null,
        precondition: null,
        reviewSnapshot: null,
        transitionId: null,
        view: null,
      },
      scenarios: { options: [], selectedId: candidate.id },
      sourceBusy: false,
    } as unknown as WorkspaceComposeReviewController;

    const { rerender } = render(
      <WorkspaceComposeReviewSurface
        candidate={candidate}
        controller={controller}
        previewRequested
      />
    );

    const review = screen.getByRole('region', { name: 'Workspace Review' });
    expect(within(review).getByRole('status')).toHaveTextContent(
      'This draft has no Content or Schema changes to review.'
    );
    expect(within(review).getByRole('heading', { name: 'Nothing to review' })).toBeVisible();
    expect(within(review).queryByRole('table')).toBeNull();
    expect(within(review).queryByRole('navigation', { name: 'Review views' })).toBeNull();
    expect(within(review).queryByText('Not prepared')).toBeNull();
    fireEvent.click(within(review).getByRole('button', { name: 'Back to chat' }));
    expect(screen.getByRole('textbox', { name: 'Workspace instruction' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Review changes' })).not.toBeInTheDocument();
    expect(screen.queryByText(/天气为晴天/)).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Workspace Review' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open Draft' }));
    selectDraftTool('Draft preview');

    savedSchemaMock.candidate = { candidateId: 'edit-1', revision: 2 } as StudioSchemaEditCandidate;
    schemaEditingMocks.read.mockResolvedValue({
      workspace: { revision: 1 },
      edit: savedSchemaMock.candidate,
      unapplied: true,
      preview: {
        schema: { nodes: { aaa: { description: 'Saved description' } } },
        workspace: {
          binding: null,
          changes: [{ kind: 'ADD', path: 'nodes.aaa.description', summary: 'Saved description' }],
        },
      },
    });
    rerender(
      <WorkspaceComposeReviewSurface
        candidate={candidate}
        controller={controller}
        previewRequested
      />
    );
    expect(within(review).getByRole('button', { name: 'Schema', exact: true })).toBeEnabled();
    expect(
      await screen.findByRole('button', { name: 'Inspect nodes/aaa/description' })
    ).toBeVisible();
    expect(screen.getByText(/Saved Schema candidate r2/)).toBeVisible();
    expect(controller.prepareReview).not.toHaveBeenCalled();
    expect(schemaEditingMocks.hasPendingEdit).not.toHaveBeenCalled();
  });
});
