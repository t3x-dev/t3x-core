// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { type PublishWorkspaceAuthoringInput, T3xApiError } from '@t3x-dev/api-client';
import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import RepositoryWorkspaceShell from '@/components/project/RepositoryWorkspaceShell';
import { invalidateSessionReads } from '@/infrastructure/session';
import { usePinsStore } from '@/store/pinsStore';

// A streamed reply intentionally finishes its reveal before actions become interactive.
configure({ asyncUtilTimeout: 5000 });

// Exercise the actual source thread, SSE reader, renderers, proposal controller
// and tab reducer. Only external reads, writes and provider responses are fixtures.
const api = vi.hoisted(() => ({
  pullRequests: vi.fn(),
  githubChange: vi.fn(),
  sendGitHub: vi.fn(),
  createPullRequest: vi.fn(),
  workspaceId: '',
  search: '',
  prepareReview: vi.fn(),
  completed: false,
  unprepared: false,
  fresh: false,
  legacy: false,
  validate: vi.fn(),
  listBranches: vi.fn(),
  listError: '',
  prepareReconciliation: vi.fn(),
  decideReconciliation: vi.fn(),
  snapshot: vi.fn(),
  decide: vi.fn(),
  create: vi.fn(),
  branches: ['main', 'dev'],
  heads: {} as Record<string, string | null>,
  commit: vi.fn(),
  commitChanges: vi.fn(),
  listCommits: vi.fn(),
  definition: vi.fn(),
  viewer: vi.fn(),
  me: vi.fn(),
  refreshBranches: vi.fn(),
  draft: vi.fn(),
  initialize: vi.fn(),
  read: vi.fn(),
  save: vi.fn(),
  upload: vi.fn(),
  materials: vi.fn(),
  pins: vi.fn(),
  pin: vi.fn(),
  unpin: vi.fn(),
  workspace: vi.fn(),
  previewCandidate: vi.fn(),
  publish: vi.fn(),
  publishCandidate: vi.fn(),
  history: vi.fn(),
  listTurns: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/project/project/workspace-shell',
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(api.search),
}));
vi.mock('@/infrastructure/schemaStudio', async (original) => ({
  ...(await original<typeof import('@/infrastructure/schemaStudio')>()),
  readStudioSchemaEditCandidate: async () => null,
}));
vi.mock('@/queries/workspaces', async (original) => ({
  ...(await original<typeof import('@/queries/workspaces')>()),
  fetchWorkspaceTransitionReviewSnapshot: api.snapshot,
  decideWorkspaceTransition: api.decide,
}));
vi.mock('@/infrastructure/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/infrastructure/auth')>()),
  getExploreSession: api.viewer,
  getAuthMe: api.me,
}));
vi.mock('@/hooks/accounts/useActorLabel', () => ({
  useActorLabel: () => (id: string) => (id === 'human:local-user' ? 'You' : id),
}));
vi.mock('@/hooks/shared/useBranches', () => ({
  useBranches: () => ({
    branches: api.branches,
    branchHeads: {
      ...Object.fromEntries(api.branches.map((name) => [name, 'head-' + name])),
      ...api.heads,
    },
    branchInfo: { dev: { parent: 'main', updatedAt: '2026-12-18T01:00:00Z' } },
    refresh: api.refreshBranches,
    hasFullList: true,
    loading: false,
    create: api.create,
  }),
}));
vi.mock('@/infrastructure/commits', () => ({
  getCommitChanges: api.commitChanges,
  listCommits: api.listCommits,
}));
vi.mock('@/infrastructure/workspaceAssistant', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/infrastructure/workspaceAssistant')>()),
  readAssistantSchemaSettings: api.definition,
}));
vi.mock('@/queries/commitByHash', () => ({ fetchCommitByHash: api.commit }));
vi.mock('@/hooks/workspaces/useWorkspaceYOps', () => ({
  validateWorkspaceCandidateYOps: api.validate,
}));
vi.mock('@/hooks/workspaces/useWorkspaceFlow', () => ({
  useWorkspaceFlow: () => ({ saveDraft: api.draft }),
}));
vi.mock('@/hooks/workspaces/useProjectWorkspaces', () => ({
  useProjectWorkspaces: () => ({
    error: api.listError,
    workspaces: [
      {
        id: 'other',
        projectId: 'other',
        targetBranch: 'main',
        status: 'draft',
        authoringLedger: {},
      },
      {
        id: 'closed',
        projectId: 'project',
        targetBranch: 'main',
        status: 'committed',
        authoringLedger: {},
      },
      {
        id: api.workspaceId + '-dev',
        projectId: 'project',
        authoringLedger: {},
        title: 'Other notes',
        status: 'draft',
        targetBranch: 'dev',
        revision: 4,
        sourceBundle: [],
      },
      {
        id: api.workspaceId,
        projectId: 'project',
        authoringLedger: api.unprepared ? undefined : {},
        yopsDraft: { operations: api.legacy ? [{ op: 'set', path: 'title' }] : [] },
        title: 'Live notes',
        lastCommitHash: 'branch-before',
        schemaBindings: [],
        status: api.completed ? 'committed' : 'draft',
        targetBranch: 'main',
        revision: 7,
        sourceBundle: [],
      },
    ].filter(() => !api.fresh),
  }),
}));
vi.mock('@/hooks/workspaces/useWorkspaceConversations', () => ({
  useWorkspaceConversations: () => ({
    refetch: vi.fn(),
    workspaceChatIds: ['first'],
    ...api.history(),
  }),
}));
vi.mock('@/hooks/shared/useChatModelSelection', () => ({
  useChatModelSelection: () => ({
    isSelectionReady: true,
    selectedProvider: 'test',
    selectedModel: 'fixture',
  }),
}));
vi.mock('@/components/generation/GenerationModelSelector', () => ({
  GenerationModelSelector: () => <span>Model</span>,
}));
vi.mock('@/infrastructure/sourceThreads', () => ({
  sourceThreadApi: { listTurns: api.listTurns, update: vi.fn() },
  isSourceThreadRequestAborted: () => false,
}));
vi.mock('@/infrastructure/generation', () => ({
  generationApi: { complete: async () => ({ content: 'Live notes' }) },
}));
vi.mock('@/infrastructure/github', () => ({
  getGitHubChange: api.githubChange,
  sendGitHubChange: api.sendGitHub,
}));
vi.mock('@/queries/projectPullRequests', () => ({
  fetchProjectPullRequests: api.pullRequests,
  openProjectPullRequest: api.createPullRequest,
}));
vi.mock('@/queries/pins', () => ({ fetchPins: api.pins }));
vi.mock('@/queries/materials', () => ({ fetchMaterialsByProject: api.materials }));
vi.mock('@/commands/pins', () => ({ createPin: api.pin, deletePin: api.unpin }));
vi.mock('@/infrastructure/materials', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/infrastructure/materials')>()),
  uploadDocumentMaterial: api.upload,
}));
vi.mock('@/infrastructure/workspaceChatMessages', () => ({ saveWorkspaceChatMessage: api.save }));
vi.mock('@/infrastructure/sharedApiClient', () => ({
  getSharedApiClient: () => ({
    listBranches: api.listBranches,
    workspaces: { authoring: api, get: api.workspace },
  }),
}));

const changes = [{ nodeId: 'n', path: 'network/timeout', before: 30, after: 60 }];
const basis = { refName: 'main', refHead: null, contentEpoch: 'epoch', baseDigest: 'base' };
const view = {
  workspaceRevision: 7,
  compositionRevision: 2,
  basis,
  actions: [],
  selected: null,
  nextBeforeSequence: null,
  netDiff: changes,
  current: { network: { timeout: 60 } },
  base: { network: { timeout: 30 } },
};
const preview = {
  workspaceRevision: 8,
  compositionRevision: 2,
  cards: [{ ...changes[0], before: 60, after: 90 }],
  canApply: true,
  warnings: [],
};
const proposal = { kind: 'proposal', operationId: 'operation', transitionId: 'candidate' };
const question = {
  question: 'Pick a delay',
  options: ['60 seconds', '90 seconds'],
  deferLabel: 'Later',
};
const saved = {
  actionId: 'compose:candidate',
  beforeRevision: 2,
  afterRevision: 3,
  generation: { transitionId: 'candidate' },
  channel: 'assistant',
  operations: [],
};
const manualReceipt =
  (kind: 'published' | 'reused') =>
  async (_project: string, _workspace: string, command: PublishWorkspaceAuthoringInput) => ({
    kind,
    workspaceRevision: 8,
    compositionRevision: 3,
    action: {
      actionId: command.request_id,
      channel: 'manual',
      beforeRevision: 2,
      afterRevision: 3,
      operations: command.operations,
    },
  });
const get = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(get(name));
function type(value: string) {
  fireEvent.change(screen.getByRole('textbox', { name: 'Message' }), { target: { value } });
}
function envelope(block?: unknown, extra = {}) {
  return {
    version: 1,
    projectId: 'project',
    workspaceId: api.workspaceId,
    workspaceRevision: 8,
    compositionRevision: 2,
    contentEpoch: 'epoch',
    baseDigest: 'base',
    refHead: null,
    block,
    ...extra,
  };
}
function turn(
  content: string,
  block?: unknown,
  operations: unknown[] = [],
  extra = {},
  turnHash = crypto.randomUUID()
) {
  const richMessage = envelope(block, extra);
  const events = [...operations, { type: 'done', content, turnHash, richMessage }];
  return new Response(events.map((event) => 'data: ' + JSON.stringify(event) + '\n\n').join(''), {
    headers: { 'content-type': 'text/event-stream' },
  });
}
function proposalOperation(warnings: unknown[] = []) {
  return {
    type: 'operation',
    name: 'requestProposal',
    operationId: 'operation',
    status: 'completed',
    result: {
      status: 'candidate',
      kind: 'content',
      transitionId: 'candidate',
      previewOnly: false,
      warnings,
    },
  };
}
function proposalResponse(warnings: unknown[] = []) {
  return turn('Here is the [preview](#workspace-reply).', proposal, [proposalOperation(warnings)]);
}
function receipt(id = 'candidate') {
  return Response.json({
    success: true,
    data: { operationId: 'operation', transitionId: id, status: 'candidate', workspaceRevision: 8 },
  });
}
async function open(canEdit = true) {
  function Route() {
    const [branch, setBranch] = useState<string>();
    return (
      <RepositoryWorkspaceShell
        projectId="project"
        name="Flight notes"
        canEdit={canEdit}
        branch={branch}
        onBranchChange={setBranch}
      />
    );
  }
  render(<Route />);
  await screen.findByRole('button', { name: 'Send message' }, { timeout: 6000 });
}
function send(value = 'Check timeout') {
  type(value);
  click('Send message');
}

beforeEach(() => {
  api.search = '';
  api.completed = false;
  api.unprepared = false;
  api.fresh = false;
  api.legacy = false;
  api.listError = '';
  api.workspaceId = crypto.randomUUID();
  vi.resetAllMocks();
  api.listBranches.mockResolvedValue({ branches: [{ name: 'main', head_commit_hash: null }] });
  // POST returns the stored authoring basis. Only a later GET projects its content epoch.
  api.initialize.mockResolvedValue({
    workspaceRevision: view.workspaceRevision,
    compositionRevision: view.compositionRevision,
    basis: { refName: basis.refName, refHead: basis.refHead, baseDigest: basis.baseDigest },
  });
  api.definition.mockResolvedValue(null);
  api.listCommits.mockResolvedValue([]);
  api.viewer.mockResolvedValue({ viewer: 'member', scope: 'local' });
  sessionStorage.clear();
  localStorage.clear();
  api.branches = ['main', 'dev'];
  api.heads = {};
  api.commit.mockImplementation(async (hash, project_id) => ({
    hash,
    project_id,
    message: 'Title for ' + hash,
    committed_at: '2026-12-18T01:00:00Z',
  }));
  api.read.mockImplementation(async (_project, id) =>
    id === api.workspaceId + '-dev' ? { ...view, basis: { ...basis, refName: 'dev' } } : view
  );
  usePinsStore.getState().setCurrentProjectId(null);
  api.pins.mockResolvedValue([]);
  api.materials.mockResolvedValue([]);
  api.workspace.mockResolvedValue({ workspace: { schemaBindings: [] } });
  api.previewCandidate.mockResolvedValue(preview);
  api.listTurns.mockResolvedValue({ turns: [] });
  api.save.mockImplementation(async (_project, _ws, input) => ({
    conversation_id: input.conversation_id ?? 'first',
    turn_hash: crypto.randomUUID(),
    workspace_revision: 8,
  }));
  vi.stubGlobal('fetch', api.fetch);
});
function mockWorkspaceWidth(width: number) {
  vi.stubGlobal(
    'ResizeObserver',
    class extends ResizeObserver {
      constructor(private notify: ResizeObserverCallback) {
        super(notify);
      }
      observe(target: Element) {
        if (target.getAttribute('aria-label') === 'Workspace')
          this.notify([{ target, contentRect: { width } } as ResizeObserverEntry], this);
      }
    }
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Workspace Shell opening conversation', () => {
  it('loads the previous conversation and its messages without sending a turn', async () => {
    api.history.mockReturnValue({
      data: {
        conversations: [
          {
            project_id: 'project',
            conversation_id: 'first',
            title: 'Trip',
            created_at: '2026-10-10',
          },
        ],
      },
    });
    api.listTurns.mockResolvedValue({
      turns: [{ role: 'user', turn_hash: 'question', content: 'When do we leave?' }],
    });
    await open();
    const log = await screen.findByRole('log', { name: 'Trip' });
    expect(await within(log).findByText('When do we leave?')).toBeVisible();
    expect(api.listTurns.mock.calls[0].slice(0, 2)).toEqual(['project', 'first']);
    expect(api.save).not.toHaveBeenCalled();
    expect(api.fetch).not.toHaveBeenCalled();
  });

  it('starts a new chat with conversations closed even after remembering an open sidebar', async () => {
    localStorage.setItem('t3x.workspace-shell:sidebar', 'open');
    api.history.mockReturnValue({ data: { conversations: [] }, workspaceChatIds: [] });
    await open();
    const log = screen.getByRole('log', { name: 'New chat' });
    expect(log).toHaveTextContent('What would you like to change?');
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveFocus();
    click('Open conversations');
    click('New chat');
    expect(get('Open conversations')).toBeVisible();
    click('Open conversations');
    get('New chat').focus();
    click('New chat');
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveFocus();
    expect(get('Open conversations')).toBeVisible();
    click('Open conversations');
    expect(screen.queryByText('Unsent chat')).toBeNull();
    expect(screen.getByText('No conversations yet')).toBeVisible();
    expect(api.save).not.toHaveBeenCalled();
    expect(api.initialize).not.toHaveBeenCalled();
    expect(api.listTurns).not.toHaveBeenCalled();
  });
});

describe('Workspace Shell before the first message', () => {
  beforeEach(() => {
    api.unprepared = true;
    api.history.mockReturnValue({ data: { conversations: [] }, workspaceChatIds: [] });
  });

  it('opens a writable composer and prefills examples without preparing, uploading or sending', async () => {
    await open();
    const input = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Message' });
    expect(input).toHaveFocus();
    expect(get('Send message')).toBeDisabled();
    click('Task list');
    const taskList = input.value;
    expect(input).toHaveFocus();
    click('Open conversations');
    click('New chat');
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('');
    click('Meeting notes');
    click('Open conversations');
    const unsent = within(screen.getByRole('region', { name: 'Unsent messages' }));
    expect(
      unsent.getByRole('button', { name: /^Summarize these sample meeting notes/ })
    ).toBeVisible();
    expect(screen.getByRole('region', { name: 'Recent conversations' })).toHaveTextContent(
      'No conversations yet'
    );
    fireEvent.click(unsent.getByRole('button', { name: /^Turn this sample plan/ }));
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue(taskList);
    for (const fn of [api.draft, api.initialize, api.read, api.save, api.upload, api.fetch])
      expect(fn).not.toHaveBeenCalled();
  });

  it.each([
    ['Task list', 'task table', 'owners', 'due date', 'Leo books the hall by May 2'],
    ['Meeting notes', 'decisions', 'next steps', 'open questions', 'from May 10 to May 17'],
  ])('sends the complete %s example unchanged on an empty draft', async (label, ...details) => {
    api.read.mockResolvedValue({ ...view, current: {}, base: {}, netDiff: [] });
    api.fetch.mockResolvedValueOnce(turn('Example reply'));
    await open();
    click(label);
    const prompt = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Message' }).value;
    for (const detail of ['sample', 'here in chat', ...details]) expect(prompt).toContain(detail);
    click('Send message');
    expect(await screen.findByText('Example reply')).toBeVisible();
    expect(api.save).toHaveBeenCalledOnce();
    expect(api.save.mock.calls[0][2].content).toBe(prompt);
    expect(api.upload).not.toHaveBeenCalled();
  });

  it('waits for an inspected draft and uses it exactly once on the first Send', async () => {
    let finish!: () => void;
    api.read.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = () => resolve(view);
      })
    );
    api.fetch.mockResolvedValueOnce(turn('First reply'));
    await open();
    send('Plan a trip');
    await waitFor(() => expect(api.read).toHaveBeenCalledOnce());
    expect(api.initialize).toHaveBeenCalledExactlyOnceWith(
      'project',
      api.workspaceId,
      expect.objectContaining({ expected_ref_head: null, expected_workspace_revision: 7 })
    );
    expect(api.save).not.toHaveBeenCalled();
    expect(get('Send message')).toBeDisabled();
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Message' }), { key: 'Enter' });
    finish();
    expect(await screen.findByText('First reply')).toBeVisible();
    expect(api.save).toHaveBeenCalledOnce();
    expect(api.save.mock.calls[0][2]).toMatchObject({ content: 'Plan a trip', if_revision: 7 });
    expect(api.save.mock.calls[0][2].conversation_id).toBeUndefined();
  });

  it('keeps input and files on preparation failure and retries only on a new Send', async () => {
    api.initialize.mockRejectedValueOnce(new Error('Cannot prepare this draft.'));
    api.upload.mockResolvedValue({ id: 'notes' });
    api.fetch.mockResolvedValueOnce(turn('Received file'));
    await open();
    const note = new File(['test'], 'notes.md', { type: 'text/markdown' });
    const input = screen.getByRole('textbox', { name: 'Message' });
    fireEvent.drop(input, { dataTransfer: { files: [note] } });
    send('Use my notes');
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot prepare this draft.');
    expect(input).toHaveValue('Use my notes');
    expect(get('Remove notes.md')).toBeVisible();
    expect(api.upload).not.toHaveBeenCalled();
    expect(api.save).not.toHaveBeenCalled();
    click('Send message');
    await screen.findByText('Received file');
    expect(api.initialize.mock.calls[1][2]).toEqual(api.initialize.mock.calls[0][2]);
    expect(api.upload).toHaveBeenCalledExactlyOnceWith('project', note);
    expect(api.save).toHaveBeenCalledOnce();
  });

  it('never resumes a first send after a failed draft read, including on Retry', async () => {
    api.read.mockRejectedValueOnce(new Error('Draft read failed.'));
    await open();
    send('Do not resend this');
    await screen.findByText('Draft read failed.');
    click('Retry');
    await screen.findByRole('log', { name: 'New chat' });
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Do not resend this');
    expect(api.save).not.toHaveBeenCalled();
  });

  it('does not deliver a first message after leaving the workspace during preparation', async () => {
    let finish!: () => void;
    api.read.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = () => resolve(view);
      })
    );
    await open();
    send('Keep this local');
    await waitFor(() => expect(api.read).toHaveBeenCalledOnce());
    cleanup();
    await act(async () => finish());
    api.unprepared = false;
    await open();
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Keep this local');
    expect(api.save).not.toHaveBeenCalled();
    expect(api.fetch).not.toHaveBeenCalled();
  });

  it.each([
    { ...view, workspaceRevision: 8 },
    { ...view, basis: { ...basis, baseDigest: 'changed' } },
    { ...view, basis: { ...basis, refHead: 'different' } },
    { ...view, compositionRevision: 3 },
  ])('stops first Send when the inspected draft differs from the preparation receipt %#', async (inspected) => {
    api.read.mockResolvedValueOnce(inspected);
    await open();
    send('Review the latest.');
    await screen.findByText(/Message not sent/);
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Review the latest.');
    expect(api.save).not.toHaveBeenCalled();
  });

  it('also guards against an epoch mismatch when initialization supplies one', async () => {
    api.initialize.mockResolvedValueOnce({
      ...view,
      basis: { ...basis, contentEpoch: 'previous' },
    });
    await open();
    send('Keep this here.');
    await screen.findByText(/Message not sent/);
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Keep this here.');
    expect(api.save).not.toHaveBeenCalled();
  });

  it('offers the full directory and layout controls without creating a draft', async () => {
    await open();
    expect(screen.queryByText('Prepare draft without chat')).toBeNull();
    click('Open tools');
    const menu = within(screen.getByRole('group', { name: 'Tool directory' }));
    expect(menu.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Browse content',
      'Edit content',
      'Changes',
      'Activity',
      'Discard or reset',
      'Branch changes',
      'Branches',
      'Appearance',
    ]);
    expect(menu.getByRole('link', { name: 'Version history' })).toBeVisible();
    expect(menu.getByRole('link', { name: 'Classic workspace' })).toBeVisible();
    click('Appearance');
    fireEvent.click(screen.getByRole('radio', { name: 'Continuous' }));
    click('Apply layout');
    expect(screen.getByRole('region', { name: 'Workspace' })).toHaveAttribute(
      'data-appearance',
      'continuous'
    );
    for (const fn of [api.draft, api.initialize, api.read, api.save, api.commit])
      expect(fn).not.toHaveBeenCalled();
  });

  it('opens a linked review scope without initializing an empty branch', async () => {
    api.heads.main = null;
    api.search = 'tool=review';
    await open();
    expect(await screen.findByRole('tabpanel')).toHaveTextContent(
      'No changes yet. Edit a field or ask in chat.'
    );
    for (const fn of [api.draft, api.initialize, api.prepareReview, api.decide])
      expect(fn).not.toHaveBeenCalled();
  });

  it('keeps empty cards usable on an empty branch and never writes on inspection', async () => {
    api.heads.main = null;
    await open();
    click('Open tools');
    for (const [label, message] of [
      ['Browse content', 'This branch has no commits yet.'],
      ['Changes', 'No changes yet. Edit a field or ask in chat.'],
      ['Activity', 'No draft activity yet.'],
      ['Discard or reset', 'There are no draft changes to discard or reset.'],
      ['Branch changes', 'There is no draft to compare with this branch yet.'],
    ]) {
      click(label);
      expect(screen.getByRole('tabpanel')).toHaveTextContent(message);
      click('Add tool');
    }
    for (const fn of [api.draft, api.initialize, api.read, api.save, api.commit])
      expect(fn).not.toHaveBeenCalled();
  });

  it('reads the pinned branch commit and keeps it alongside the first editor and unsent text', async () => {
    const content = {
      trees: [{ key: 'trip', slots: { title: 'Northbound' }, children: [] }],
      relations: [],
    };
    api.commit.mockResolvedValue({ project_id: 'project', hash: 'head-main', content });
    await open();
    type('Keep local');
    click('Open tools');
    click('Browse content');
    await screen.findByRole('button', { name: 'YAML' });
    click('YAML');
    expect(screen.getByLabelText('Content YAML')).toHaveTextContent('Northbound');
    expect(api.commit).toHaveBeenCalledWith('head-main', 'project');
    click('Add tool');
    click('Changes');
    click('Edit content');
    expect(api.initialize).not.toHaveBeenCalled();
    click('Start editing');
    await screen.findByRole('searchbox', { name: 'Find a field to edit' });
    expect(screen.getByRole('tab', { name: 'Edit content' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(screen.getByRole('tab', { name: 'Changes' })).toBeVisible();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Browse content · head-ma' }), {
      button: 0,
    });
    expect(await screen.findByLabelText('Content YAML')).toHaveTextContent('Northbound');
    expect(api.initialize).toHaveBeenCalledOnce();
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Keep local');
    expect(api.save).not.toHaveBeenCalled();
    expect(api.fetch).not.toHaveBeenCalled();
  });

  it('rejects the wrong commit and retries without opening a draft', async () => {
    api.heads.main = 'target';
    api.commit
      .mockResolvedValueOnce({
        project_id: 'other',
        hash: 'target',
        content: { trees: [], relations: [] },
      })
      .mockResolvedValueOnce({
        project_id: 'project',
        hash: 'target',
        content: { trees: [], relations: [] },
      });
    await open();
    click('Open tools');
    click('Browse content');
    expect(await screen.findByRole('alert')).toHaveTextContent('Commit does not match');
    click('Retry');
    expect(await screen.findByText('No content trees.')).toBeVisible();
    expect(api.initialize).not.toHaveBeenCalled();
  });

  it('opens the editor from search on a fresh repository and retries a failed read without another write', async () => {
    api.fresh = true;
    mockWorkspaceWidth(640);
    api.heads.main = null;
    api.draft.mockImplementationOnce(async (candidate) => ({
      workspace: { ...candidate, revision: 1 },
    }));
    api.read.mockRejectedValueOnce(new Error('Draft read failed.'));
    await open();
    type('Keep this here');
    click('Open tools');
    const search = screen.getByRole('searchbox', { name: 'Search content, changes, versions' });
    fireEvent.change(search, { target: { value: 'edit content' } });
    click('Edit content');
    expect(api.draft).not.toHaveBeenCalled();
    click('Start editing');
    const panel = within(screen.getByRole('tabpanel'));
    expect(await panel.findByRole('alert')).toHaveTextContent('Draft read failed.');
    click('Retry');
    await screen.findByRole('searchbox', { name: 'Find a field to edit' });
    expect(screen.getByRole('tab', { name: 'Edit content' })).toHaveFocus();
    expect(screen.getByRole('region', { name: 'Workspace' })).toHaveAttribute('data-side', 'tools');
    expect(api.draft).toHaveBeenCalledOnce();
    expect(api.initialize).toHaveBeenCalledExactlyOnceWith(
      'project',
      api.draft.mock.calls[0][0].id,
      expect.objectContaining({ expected_workspace_revision: 1, expected_ref_head: null })
    );
    expect(api.read).toHaveBeenCalledTimes(2);
    expect(api.save).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Keep this here');
  });

  it('keeps the import decision in the focused editor and never sends a message', async () => {
    api.legacy = true;
    api.validate.mockResolvedValue({
      ok: true,
      previewTrees: [{ key: 'prd', slots: { title: 'Title' }, children: [] }],
    });
    await open();
    type('Keep local');
    click('Open tools');
    click('Edit content');
    click('Focus tools');
    click('Check existing edits');
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(api.initialize).not.toHaveBeenCalled();
    click('Check existing edits');
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm import' }));
    await screen.findByRole('searchbox', { name: 'Find a field to edit' });
    expect(api.initialize.mock.calls[0][2].legacy_document).toBeDefined();
    expect(screen.getByRole('region', { name: 'Workspace' })).toHaveAttribute(
      'data-space',
      'focus'
    );
    click('Show both panes');
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Keep local');
    expect(api.save).not.toHaveBeenCalled();
  });

  it('retains the message across legacy import, including cancel, without implicit delivery', async () => {
    api.legacy = true;
    api.validate.mockResolvedValue({
      ok: true,
      previewTrees: [{ key: 'prd', slots: { title: 'Title' }, children: [] }],
    });
    await open();
    send('Keep existing edits');
    await screen.findByRole('button', { name: 'Confirm import' });
    click('Cancel');
    expect(api.initialize).not.toHaveBeenCalled();
    expect(api.save).not.toHaveBeenCalled();
    click('Send message');
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm import' }));
    await screen.findByRole('log', { name: 'New chat' });
    expect(api.initialize.mock.calls[0][2].legacy_document).toBeDefined();
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Keep existing edits');
    expect(api.save).not.toHaveBeenCalled();
  });
});

describe('Workspace Shell proposal mode', () => {
  it('keeps the shared mode scoped to this workspace and sends it on the real stream request', async () => {
    await open();
    fireEvent.keyDown(get('Proposal mode · Guided'), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Source only' }));
    expect(localStorage.getItem('t3x-compose-posture:' + api.workspaceId)).toBe('source_only');
    expect(get('Proposal mode · Source only')).toBeInTheDocument();
    api.fetch.mockResolvedValueOnce(turn('Source response'));
    send();
    await screen.findByText('Source response');
    expect(JSON.parse(api.fetch.mock.calls[0][1].body).posture).toBe('source_only');
  });
});

describe('Workspace Shell sources', () => {
  const file = new File(['notes'], 'notes.md', { type: 'text/markdown' });
  const source = {
    id: 'm1',
    project_id: 'project',
    title: 'Notes',
    source_type: 'document',
    filename: file.name,
    token_estimate: 3,
  };
  function chooseSource(material: File) {
    fireEvent.change(screen.getByLabelText('Upload source material'), {
      target: { files: [material] },
    });
  }
  async function picker() {
    const btn = await screen.findByRole('button', { name: /Files and sources/ });
    fireEvent.keyDown(btn, { key: 'ArrowDown' });
    return screen.findByRole('menuitem', { name: 'Add to workspace' });
  }
  it('offers one file menu with separate message and workspace destinations', async () => {
    await open();
    expect(
      screen.getAllByRole('button', { name: /Files and sources|Attach files|Workspace sources/ })
    ).toHaveLength(1);
    const attachment = vi.spyOn(screen.getByLabelText('Select files'), 'click');
    const source = vi.spyOn(screen.getByLabelText('Upload source material'), 'click');
    await picker();
    expect(screen.getByText('This message only')).toBeVisible();
    expect(screen.getByText('Reusable sources')).toBeVisible();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Attach to message' }));
    expect(attachment).toHaveBeenCalledOnce();
    expect(source).not.toHaveBeenCalled();
    fireEvent.click(await picker());
    expect(source).toHaveBeenCalledOnce();
    expect(attachment).toHaveBeenCalledOnce();
    expect(api.upload).not.toHaveBeenCalled();
  });
  it('keeps attachments available when sources cannot load', async () => {
    api.pins.mockRejectedValueOnce(new Error('Unavailable'));
    await open();
    await screen.findByRole('button', { name: 'Retry sources' });
    expect(await picker()).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('menuitem', { name: 'Attach to message' })).not.toHaveAttribute(
      'aria-disabled',
      'true'
    );
  });
  it('includes only selected project materials, without attaching them to the user turn', async () => {
    api.materials.mockResolvedValue([source, { ...source, id: 'm2', title: 'Deferred' }]);
    api.pins.mockResolvedValue([{ id: 'pin2', type: 'import', ref_id: 'm2' }]);
    api.pin.mockResolvedValue({ id: 'pin1', type: 'import', ref_id: 'm1' });
    await open();
    await picker();
    fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: /Deferred/ }));
    await waitFor(() => expect(api.unpin).toHaveBeenCalledWith('pin2'));
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: /Notes/ }));
    await waitFor(() => expect(api.pin).toHaveBeenCalledWith('project', 'import', 'm1'));
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    await screen.findByRole('button', { name: 'Files and sources · 1 workspace source' });
    fireEvent.click(screen.getByText(/Included in this message/));
    expect(screen.getByText('Notes')).toBeVisible();
    expect(screen.queryByText('Deferred')).toBeNull();
    api.fetch.mockResolvedValueOnce(turn('Read source'));
    send();
    await screen.findByText('Read source');
    expect(JSON.parse(api.fetch.mock.calls[0][1].body).source_material_ids).toEqual(['m1']);
    expect(api.save.mock.calls[0][2].content_blocks).toBeUndefined();
    expect(api.draft).not.toHaveBeenCalled();
    expect(api.upload).not.toHaveBeenCalled();
  });
  it('adds a reusable document with the latest workspace revision and keeps existing sources', async () => {
    await open();
    const existing = { id: 'chat:old', type: 'chat', conversationId: 'old' };
    api.workspace.mockResolvedValue({
      workspace: {
        projectId: 'project',
        id: api.workspaceId,
        targetBranch: 'main',
        revision: 7,
        sourceBundle: [existing],
      },
    });
    api.pin.mockResolvedValue({ id: 'pin1', type: 'import', ref_id: 'm1' });
    api.materials.mockResolvedValue([source]);
    api.upload.mockResolvedValue(source);
    api.draft.mockResolvedValue({});
    fireEvent.click(await picker());
    chooseSource(file);
    await waitFor(() =>
      expect(api.draft).toHaveBeenCalledWith(
        expect.objectContaining({
          id: api.workspaceId,
          revision: 7,
          sourceBundle: [existing, expect.objectContaining({ materialId: 'm1', title: 'Notes' })],
        })
      )
    );
    await screen.findByRole('button', { name: 'Files and sources · 1 workspace source' });
    expect(api.pin).toHaveBeenCalledWith('project', 'import', 'm1');
    expect(api.save).not.toHaveBeenCalled();
  });
  it('rejects unsupported documents and refuses to bind to a changed draft', async () => {
    api.upload.mockResolvedValue(source);
    await open();
    chooseSource(new File(['bad'], 'old.xls'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Legacy .xls');
    expect(api.upload).not.toHaveBeenCalled();
    api.workspace.mockResolvedValue({
      workspace: {
        projectId: 'project',
        id: api.workspaceId,
        targetBranch: 'main',
        revision: 8,
        sourceBundle: [],
      },
    });
    chooseSource(file);
    await screen.findByText(/Refresh the draft before adding/);
    expect(api.pin).not.toHaveBeenCalled();
    expect(api.draft).not.toHaveBeenCalled();
  });
});

describe('Workspace Shell attachments', () => {
  const note = new File(['Flights'], 'notes.md', { type: 'text/markdown' });
  function pick(...files: File[]) {
    fireEvent.change(screen.getByLabelText('Select files'), { target: { files } });
  }

  it('keeps valid files in the composer, flags unsupported items and sends only on request', async () => {
    await open();
    pick(
      note,
      new File(['text'], 'old.doc'),
      new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'large.pdf')
    );
    expect(screen.getByRole('alert')).toHaveTextContent(/old.doc.*large.pdf/);
    expect(api.upload).not.toHaveBeenCalled();
    click('Dismiss attachment error');
    click('Remove notes.md');
    expect(get('Send message')).toBeDisabled();
    fireEvent.drop(screen.getByRole('textbox', { name: 'Message' }), {
      dataTransfer: { files: [note] },
    });
    let resolveUpload!: (value: unknown) => void;
    api.upload.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveUpload = resolve;
        })
    );
    api.fetch.mockResolvedValueOnce(turn('Notes received'));
    click('Send message');
    await screen.findByText('Uploading…');
    await waitFor(() => expect(api.upload).toHaveBeenCalledWith('project', note));
    expect(api.save).not.toHaveBeenCalled();
    resolveUpload({ id: 'notes' });
    await screen.findByText('Notes received');
    expect(api.save.mock.calls[0][2].content_blocks).toEqual([
      { type: 'text', text: 'Attached file' },
      {
        type: 'file',
        filename: 'notes.md',
        mime_type: 'text/markdown',
        url: 't3x://projects/project/materials/notes',
      },
    ]);
    expect(screen.getByRole('list', { name: 'Message attachments' })).toHaveTextContent('notes.md');
    expect(screen.queryByLabelText('Attachments')).toBeNull();
  });

  it('pastes images and documents, then restores input and previews if upload fails', async () => {
    await open();
    const field = screen.getByRole('textbox', { name: 'Message' });
    expect(fireEvent.paste(field, { clipboardData: { items: [], files: [] } })).toBe(true);
    type('Look here');
    fireEvent.paste(field, {
      clipboardData: {
        items: [],
        files: [note, new File(['picture'], 'image.png', { type: 'image/png' })],
      },
    });
    await screen.findByRole('button', { name: 'Remove image 1' });
    api.upload.mockRejectedValueOnce(new Error('Upload failed'));
    click('Send message');
    await screen.findByRole('button', { name: 'Return to input' });
    expect(api.save).not.toHaveBeenCalled();
    click('Return to input');
    expect(field).toHaveValue('Look here');
    expect(get('Remove notes.md')).toBeEnabled();
    expect(screen.getByAltText('Attached image')).toHaveAttribute(
      'src',
      expect.stringContaining('data:image/png;base64,')
    );
    click('Remove notes.md');
    api.upload.mockResolvedValueOnce({ id: 'photo' });
    api.fetch.mockResolvedValueOnce(turn('Image received'));
    click('Send message');
    await screen.findByText('Image received');
    expect(api.save.mock.calls[0][2].content_blocks).toMatchObject([
      { type: 'text', text: 'Look here' },
      { type: 'image', mime_type: 'image/png', url: 't3x://projects/project/materials/photo' },
    ]);
  });

  it('replays the same command and material after a lost receipt', async () => {
    await open();
    api.upload.mockResolvedValue({ id: 'one' });
    api.save.mockRejectedValueOnce(new Error('Response lost'));
    pick(note);
    send('Save this message');
    await screen.findByRole('button', { name: 'Retry message' });
    expect(screen.queryByRole('button', { name: 'Return to input' })).toBeNull();
    api.fetch.mockResolvedValueOnce(turn('Retried'));
    click('Retry message');
    await screen.findByText('Retried');
    expect(api.upload).toHaveBeenCalledTimes(1);
    expect(api.save.mock.calls[1][2]).toEqual(api.save.mock.calls[0][2]);
  });

  it('keeps unsent files in the originating draft and branch', async () => {
    await open();
    pick(note);
    click('Open tools');
    click('Branches');
    click('dev');
    await screen.findByRole('button', { name: 'Send message' });
    expect(screen.queryByLabelText('Attachments')).toBeNull();
    click('Open tools');
    click('Branches');
    click('main');
    await screen.findByRole('button', { name: 'Remove notes.md' });
    expect(api.upload).not.toHaveBeenCalled();
  });

  it('provides no upload action to a reader', async () => {
    await open(false);
    expect(screen.queryByRole('button', { name: /Files and sources/ })).toBeNull();
    expect(screen.queryByLabelText('Upload source material')).toBeNull();
    fireEvent.drop(screen.getByRole('textbox', { name: 'Message' }), {
      dataTransfer: { files: [note] },
    });
    expect(screen.queryByLabelText('Attachments')).toBeNull();
    expect(api.upload).not.toHaveBeenCalled();
  });
});

describe('Workspace Shell view preferences', () => {
  const shell = () => screen.getByRole('region', { name: 'Workspace' });
  const choose = (name: string) => fireEvent.click(screen.getByRole('radio', { name }));
  function openAppearance() {
    click('Open tools');
    click('Appearance');
  }

  it('restores the ordered tabs and rechecks the exact original receipt without another write', async () => {
    const published = () =>
      Response.json({
        success: true,
        data: {
          ...proposal,
          actionId: saved.actionId,
          status: 'published',
          changes: {
            action: { ...saved, publishedAt: '2026-12-16T06:27:42Z' },
            cards: preview.cards,
          },
        },
      });
    await open();
    api.fetch.mockResolvedValueOnce(proposalResponse()).mockResolvedValueOnce(receipt());
    send();
    await screen.findByRole('button', { name: 'Apply to draft' });
    // The older card first looks for the commit that holds it.
    api.fetch.mockResolvedValueOnce(receipt()).mockResolvedValueOnce(turn('Next answer.'));
    send('Another question');
    await screen.findByText('Next answer.');
    click('Open tools');
    api.fetch.mockResolvedValueOnce(published());
    click('Check receipt');
    await within(screen.getByRole('tabpanel')).findByText('Content version 2 → 3');
    expect(get('Check receipt')).toHaveAttribute('aria-current', 'true');
    const label = (await screen.findByRole('tab', { name: /^Receipt · / })).textContent!;
    expect(screen.getByRole('tab', { name: label })).toHaveAttribute(
      'title',
      expect.stringMatching(/^Receipt · \S+/)
    );
    click('Add tool');
    click('Branches');
    expect(get('Check receipt')).not.toHaveAttribute('aria-current');
    fireEvent.mouseDown(screen.getByRole('tab', { name: label }), { button: 0 });
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Content version 2 → 3');
    // Keep the picker alongside the exact read as in a chat link opened over it.
    click('Add tool');
    fireEvent.mouseDown(screen.getByRole('tab', { name: label }), { button: 0 });
    cleanup();

    api.fetch.mockImplementation(async () => published());
    await open();
    await within(screen.getByRole('tabpanel')).findByText('Content version 2 → 3');
    await screen.findByRole('tab', { name: label });
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Branches',
      label,
      'Choose a tool',
    ]);
    expect(screen.getByRole('tab', { name: label })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Content version 2 → 3');
    expect(api.fetch.mock.calls.at(-1)?.[0]).toContain('/operations/operation');
    expect(api.save).toHaveBeenCalledTimes(2);
    expect(api.publishCandidate).not.toHaveBeenCalled();
    click('Hide tools');
    cleanup();

    const requests = api.fetch.mock.calls.length;
    api.fetch.mockImplementation(async () => receipt('unrelated'));
    await open();
    expect(api.fetch).toHaveBeenCalledTimes(requests);
    click('Open tools');
    expect(await screen.findByText(/original receipt could not be verified/)).toBeVisible();
    expect(screen.getByRole('tabpanel')).not.toHaveTextContent('Content version 2 → 3');
    click('Close Receipt · candida');
    cleanup();
    await open();
    expect(screen.queryByRole('tab', { name: /^Receipt/ })).toBeNull();
  });

  it('never substitutes a newer Draft for a restored version or opens tabs in another workspace', async () => {
    await open();
    click('Open tools');
    click('Activity');
    cleanup();
    api.read.mockResolvedValue({ ...view, compositionRevision: 3 });
    await open();
    expect(screen.getByRole('tabpanel')).toHaveTextContent(
      'The original object or version is unavailable.'
    );
    click('Add tool');
    click('Activity');
    expect(screen.getByRole('tab', { name: 'Activity' })).toBeVisible();
    cleanup();
    api.workspaceId = crypto.randomUUID();
    await open();
    expect(screen.getAllByRole('tab')).toHaveLength(1);
    expect(screen.getByRole('tab', { name: 'Choose a tool' })).toBeVisible();
  });

  it('clears private tool targets on session invalidation and keeps layout preferences', async () => {
    await open();
    openAppearance();
    choose('Continuous');
    click('Apply layout');
    cleanup();

    invalidateSessionReads();
    await open();
    expect(shell()).toHaveAttribute('data-appearance', 'continuous');
    expect(screen.getByRole('tab', { name: 'Choose a tool' })).toBeVisible();
    expect(screen.queryByRole('tab', { name: 'Appearance' })).toBeNull();
  });

  it('keeps tab navigation and resizing usable when browser storage is blocked', async () => {
    const denied = () => {
      throw new Error('blocked');
    };
    const spies = [
      vi.spyOn(sessionStorage, 'getItem').mockImplementation(denied),
      vi.spyOn(sessionStorage, 'setItem').mockImplementation(denied),
      vi.spyOn(localStorage, 'getItem').mockImplementation(denied),
      vi.spyOn(localStorage, 'setItem').mockImplementation(denied),
    ];
    try {
      await open();
      expect(shell()).toHaveAttribute('data-appearance', 'cards');
      openAppearance();
      const toggle = screen.getByRole('switch', { name: 'Resize panels' });
      fireEvent.click(toggle);
      click('Apply layout');
      click('Add tool');
      click('Branches');
      fireEvent.mouseDown(screen.getByRole('tab', { name: 'Appearance' }), { button: 0 });
      expect(toggle).toBeChecked();
      expect(get('Apply layout')).toBeDisabled();
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it('previews, cancels, applies and restores both panel widths without saving a partial drag', async () => {
    api.history.mockReturnValue({ data: { conversations: [] }, workspaceChatIds: ['first'] });
    vi.stubGlobal('innerWidth', 1280);
    vi.stubGlobal('PointerEvent', MouseEvent);
    mockWorkspaceWidth(1224);
    const toggle = () => fireEvent.click(screen.getByRole('switch', { name: 'Resize panels' }));
    const sidebar = () => screen.getByRole('separator', { name: 'Resize conversations' });
    const split = () => screen.getByRole('separator', { name: 'Resize chat and tools' });
    await open();
    openAppearance();
    choose('Right panel');
    click('Apply layout');
    click('Open conversations');
    toggle();
    fireEvent.keyDown(sidebar(), { key: 'ArrowRight' });
    expect(sidebar()).toHaveAttribute('aria-valuenow', '253');
    click('Cancel preview');
    expect(screen.queryByRole('separator')).toBeNull();
    toggle();
    expect(sidebar()).toHaveAttribute('aria-valuenow', '243');
    fireEvent.keyDown(sidebar(), { key: 'Home' });
    click('Apply layout');
    const bar = Object.assign(split(), { setPointerCapture: vi.fn() });
    fireEvent.pointerDown(bar, { clientX: 400 });
    fireEvent.pointerMove(bar, { clientX: 500 });
    fireEvent.lostPointerCapture(bar);
    expect(bar).toHaveAttribute('aria-valuenow', '417');
    fireEvent.pointerDown(bar, { clientX: 400 });
    fireEvent.pointerMove(bar, { clientX: 470 });
    fireEvent.pointerUp(bar, { clientX: 470 });
    expect(bar).toHaveAttribute('aria-valuenow', '487');
    choose('Continuous');
    fireEvent.keyDown(split(), { key: 'End' });
    click('Cancel preview');
    cleanup();

    await open();
    expect(sidebar()).toHaveAttribute('aria-valuenow', '200');
    expect(split()).toHaveAttribute('aria-valuenow', '487');
    toggle();
    click('Apply layout');
    expect(screen.queryByRole('separator')).toBeNull();
    toggle();
    expect(split()).toHaveAttribute('aria-valuenow', '487');
    click('Apply layout');
    fireEvent.doubleClick(split());
    expect(split()).toHaveAttribute('aria-valuenow', '417');
    click('Reset widths');
    expect(sidebar()).toHaveAttribute('aria-valuenow', '243');
    expect(api.save).not.toHaveBeenCalled();
  });

  it('defaults to two cards, offers Appearance in the picker and restores only the applied layout', async () => {
    await open();
    expect(shell()).toHaveAttribute('data-appearance', 'cards');
    expect(screen.queryByRole('button', { name: 'Appearance' })).toBeNull();
    openAppearance();
    expect(screen.getByRole('radio', { name: 'Two cards' })).toBeChecked();
    expect(shell()).not.toHaveTextContent('Resets on reload');
    choose('Right panel');
    click('Apply layout');
    choose('Continuous');
    expect(shell()).toHaveAttribute('data-appearance', 'continuous');
    cleanup();

    await open();
    expect(shell()).toHaveAttribute('data-appearance', 'inset');
    expect(screen.getByRole('tab', { name: 'Appearance' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(screen.getByRole('radio', { name: 'Right panel' })).toBeChecked();
    expect(get('Apply layout')).toBeDisabled();
    choose('Two cards');
    click('Cancel preview');
    expect(shell()).toHaveAttribute('data-appearance', 'inset');
    expect(api.save).not.toHaveBeenCalled();
  });

  it('restores open tools in split view even after focus and remembers each panel independently', async () => {
    api.history.mockReturnValue({ data: { conversations: [] }, workspaceChatIds: ['first'] });
    await open();
    click('Open conversations');
    click('Open tools');
    click('Branches');
    click('Focus tools');
    cleanup();

    await open();
    expect(shell()).toHaveAttribute('data-space', 'split');
    expect(get('Close conversations')).toBeVisible();
    expect(screen.getByRole('searchbox', { name: 'Search conversations' })).not.toHaveFocus();
    expect(screen.getByRole('tab', { name: 'Branches' })).toBeVisible();
    click('Hide tools');
    cleanup();

    await open();
    expect(get('Open tools')).toBeVisible();
    click('Close conversations');
    click('Open tools');
    expect(screen.getByRole('tab', { name: 'Branches' })).toBeVisible();
    click('Close Branches');
    cleanup();

    await open();
    expect(get('Open conversations')).toBeVisible();
    expect(get('Open tools')).toBeVisible();
  });
});

describe('Workspace Shell project branches', () => {
  function branches() {
    click('Open tools');
    click('Branches');
  }

  function searchFor(value: string) {
    const input = screen.getByRole('searchbox', { name: 'Find or create a branch' });
    fireEvent.change(input, { target: { value } });
    return input;
  }

  it('opens only the project main chat and switches through one Branches card without mixing input', async () => {
    await open();
    const main = screen.getByRole('region', { name: 'Workspace' });
    expect(main).not.toHaveTextContent(/Sample data|Choose a workspace|Connect workspace/);
    expect(screen.queryByRole('button', { name: /Switch branch/ })).toBeNull();
    expect(api.read.mock.calls.map((call) => call.slice(0, 2))).toEqual([
      ['project', api.workspaceId],
    ]);
    type('Main only');
    branches();
    expect(get('main')).toHaveAttribute('aria-current', 'true');
    expect(get('main')).toBeDisabled();
    expect(screen.getAllByRole('tab')).toHaveLength(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    searchFor('DE');
    expect(screen.queryByRole('button', { name: 'main' })).toBeNull();
    click('dev');
    await screen.findByRole('button', { name: 'Send message' });
    expect(api.read.mock.calls.at(-1)?.slice(0, 2)).toEqual(['project', api.workspaceId + '-dev']);
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('');
    type('Dev only');
    expect(screen.getByRole('region', { name: 'Workspace' })).toHaveTextContent(
      'Current branch dev'
    );
    expect(screen.queryByRole('button', { name: /Switch branch/ })).toBeNull();
    branches();
    expect(screen.getAllByRole('tab')).toHaveLength(1);
    expect(get('dev')).toHaveAttribute('aria-current', 'true');
    expect(get('dev')).toBeDisabled();
    click('main');
    expect(await screen.findByRole('textbox', { name: 'Message' })).toHaveValue('Main only');
    expect(screen.queryByRole('button', { name: /Switch branch/ })).toBeNull();
    expect(api.save).not.toHaveBeenCalled();
    expect(api.draft).not.toHaveBeenCalled();
  });

  it('finds a branch without offering to create one when the user can only read', async () => {
    await open(false);
    branches();
    expect(screen.queryByRole('button', { name: 'New branch' })).toBeNull();
    const readOnly = screen.getByRole('searchbox', { name: 'Find a branch' });
    fireEvent.change(readOnly, { target: { value: 'new-feature' } });
    fireEvent.keyDown(readOnly, { key: 'Enter' });
    expect(screen.getByText('No matching branches.')).toBeVisible();
    fireEvent.keyDown(readOnly, { key: 'Escape' });
    expect(get('dev')).toBeEnabled();
    expect(api.create).not.toHaveBeenCalled();
    expect(api.save).not.toHaveBeenCalled();
  });

  it('keeps the search input through validation, tab close and failure, then starts from the current branch', async () => {
    await open();
    branches();
    click('dev');
    await screen.findByRole('button', { name: 'Send message' });
    branches();
    click('New branch');
    expect(screen.getByRole('heading', { name: 'New branch' })).toBeVisible();
    expect(screen.getByText(/Your draft stays on/)).toHaveTextContent('Your draft stays on dev');
    const input = screen.getByRole('searchbox', { name: 'Find or create a branch' });
    expect(input).toHaveFocus();
    for (const value of ['..', '/bad']) {
      fireEvent.change(input, { target: { value } });
      expect(get('Create & switch')).toBeDisabled();
      fireEvent.keyDown(input, { key: 'Enter' });
    }
    searchFor('dev');
    expect(screen.getByRole('heading', { name: 'Switch branch' })).toBeVisible();
    expect(get('Switch branch')).toBeDisabled();
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.change(input, { target: { value: 'feature/my idea' } });
    expect(screen.getByText('feature/my-idea')).toBeVisible();
    expect(screen.getByRole('list', { name: 'Branches' })).toHaveTextContent('Start at dev');
    click('Close Branches');
    expect(input).toBeDisabled();
    fireEvent.keyDown(input, { key: 'Enter' });
    click('Keep editing');
    expect(input).toHaveValue('feature/my idea');
    fireEvent.keyDown(input, { key: 'Enter', repeat: true });
    expect(api.create).not.toHaveBeenCalled();
    api.create.mockRejectedValueOnce(new Error('Name unavailable.'));
    click('Create & switch');
    expect(await screen.findByRole('alert')).toHaveTextContent('Name unavailable.');
    expect(input).toHaveValue('feature/my idea');
    api.create.mockImplementationOnce(async (name) => {
      api.branches.push(name);
      return { name, project_id: 'project' };
    });
    click('Create & switch');
    expect(get('Creating…')).toBeDisabled();
    await screen.findByText('Send prepares a private draft', { exact: false });
    expect(screen.getByRole('region', { name: 'Workspace' })).toHaveTextContent(
      'Current branch feature/my-idea'
    );
    expect(api.create.mock.calls).toEqual([
      ['feature/my-idea', 'dev'],
      ['feature/my-idea', 'dev'],
    ]);
    expect(api.draft).not.toHaveBeenCalled();
    expect(api.initialize).not.toHaveBeenCalled();
    api.draft.mockImplementationOnce(async (candidate) => ({
      workspace: { ...candidate, revision: 1 },
    }));
    const prepared = {
      ...view,
      basis: { ...basis, refName: 'feature/my-idea', refHead: 'head-feature/my-idea' },
    };
    api.read.mockResolvedValueOnce(prepared);
    api.initialize.mockResolvedValueOnce({
      workspaceRevision: prepared.workspaceRevision,
      compositionRevision: prepared.compositionRevision,
      basis: {
        refName: prepared.basis.refName,
        refHead: prepared.basis.refHead,
        baseDigest: prepared.basis.baseDigest,
      },
    });
    api.fetch.mockResolvedValueOnce(turn('Started on the new branch'));
    send('Help me get started');
    await screen.findByText('Started on the new branch');
    expect(api.save).toHaveBeenCalledTimes(1);
    expect(api.draft).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'project',
        targetBranch: 'feature/my-idea',
        baseCommitHash: 'head-feature/my-idea',
      })
    );
    expect(api.initialize).toHaveBeenCalledWith(
      'project',
      api.draft.mock.calls[0][0].id,
      expect.objectContaining({
        expected_workspace_revision: 1,
        expected_ref_head: 'head-feature/my-idea',
      })
    );
  });

  it('uses a single Enter to create a new name even with partial matches, and waits for acknowledgement', async () => {
    api.branches = ['main', 'development'];
    let finish!: () => void;
    api.create.mockImplementationOnce(
      (name) =>
        new Promise((resolve) => {
          finish = () => {
            api.branches.push(name);
            resolve({ name, project_id: 'project' });
          };
        })
    );
    await open();
    branches();
    const input = searchFor('dev');
    expect(get('development')).toBeEnabled();
    expect(get('Create & switch')).toBeEnabled();
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(input, { key: 'Enter', repeat: true });
    expect(api.create).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(api.create.mock.calls).toEqual([['dev', 'main']]);
    expect(input).toBeDisabled();
    expect(get('development')).toBeDisabled();
    expect(screen.getByRole('region', { name: 'Workspace' })).not.toHaveTextContent(
      'Current branch dev'
    );
    await act(async () => finish());
    await screen.findByRole('button', { name: 'Send message' });
    expect(screen.getByRole('region', { name: 'Workspace' })).toHaveTextContent(
      'Current branch dev'
    );
    expect(api.draft).not.toHaveBeenCalled();
    expect(api.save).not.toHaveBeenCalled();
  });

  it('switches on an exact name or an arrow-selected result without creating a branch', async () => {
    await open();
    branches();
    const input = searchFor('dev');
    expect(get('Switch branch')).toBeEnabled();
    fireEvent.keyDown(input, { key: 'Enter' });
    await screen.findByRole('button', { name: 'Send message' });
    expect(api.read.mock.calls.at(-1)?.[1]).toBe(api.workspaceId + '-dev');
    branches();
    const prefix = searchFor('ma');
    fireEvent.keyDown(prefix, { key: 'ArrowDown' });
    expect(get('main')).toHaveAttribute('data-selected', 'true');
    expect(get('Switch branch')).toBeEnabled();
    fireEvent.keyDown(prefix, { key: 'Enter' });
    await screen.findByRole('button', { name: 'Send message' });
    expect(api.read.mock.calls.at(-1)?.[1]).toBe(api.workspaceId);
    expect(api.create).not.toHaveBeenCalled();
  });

  it('loads one exact commit for shared heads and never reads an empty head', async () => {
    api.branches = ['main', 'dev', 'copy'];
    api.heads = { main: 'sha256:123456789', copy: 'sha256:123456789', dev: null };
    await open();
    expect(api.commit).not.toHaveBeenCalled();
    branches();
    expect(await screen.findAllByText('Title for sha256:123456789')).toHaveLength(2);
    expect(api.commit.mock.calls).toEqual([['sha256:123456789', 'project']]);
    expect(get('main')).toHaveTextContent('1234567');
    expect(get('dev')).toHaveTextContent('No commits yet');
    expect(get('dev')).toHaveTextContent('From main');
  });

  it('ignores a late commit summary after the branch head advances', async () => {
    let finish!: () => void;
    api.heads = { main: 'old-head', dev: null };
    api.commit.mockImplementationOnce(
      (hash, project_id) =>
        new Promise((resolve) => {
          finish = () => resolve({ hash, project_id, message: 'Outdated title' });
        })
    );
    const props = {
      projectId: 'project',
      name: 'Flight notes',
      canEdit: true,
      onBranchChange: vi.fn(),
    };
    const page = render(<RepositoryWorkspaceShell {...props} />);
    await screen.findByRole('button', { name: 'Send message' });
    branches();
    expect(api.commit).toHaveBeenCalledWith('old-head', 'project');
    api.heads.main = 'new-head';
    page.rerender(<RepositoryWorkspaceShell {...props} />);
    await screen.findByText('Title for new-head');
    await act(async () => finish());
    expect(get('main')).toHaveTextContent('Title for new-head');
    expect(screen.queryByText('Outdated title')).toBeNull();
  });

  it('keeps navigation available when the head does not match the project or fails to load', async () => {
    api.commit
      .mockResolvedValueOnce({
        project_id: 'other',
        hash: 'head-main',
        message: 'Not this project',
      })
      .mockRejectedValueOnce(new Error('Not available'));
    await open();
    branches();
    expect(await screen.findAllByText('Commit details unavailable')).toHaveLength(2);
    expect(screen.queryByText('Not this project')).toBeNull();
    expect(get('dev')).toBeEnabled();
  });

  it('rejects a mismatched draft even when the branch inventory looks correct', async () => {
    api.read.mockResolvedValueOnce({ ...view, basis: { ...basis, refName: 'dev' } });
    render(
      <RepositoryWorkspaceShell
        projectId="project"
        name="Flight notes"
        canEdit
        onBranchChange={vi.fn()}
      />
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This draft belongs to another branch.'
    );
    expect(screen.queryByRole('textbox', { name: 'Message' })).toBeNull();
    click('Retry');
    await screen.findByRole('button', { name: 'Send message' });
    expect(api.save).not.toHaveBeenCalled();
  });

  it('keeps an unavailable branch recoverable without choosing another project or branch', async () => {
    const change = vi.fn();
    render(
      <RepositoryWorkspaceShell
        projectId="project"
        name="Flight notes"
        branch="missing"
        onBranchChange={change}
      />
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Choose branch' }));
    click('main');
    expect(change).toHaveBeenCalledWith('main');
    expect(api.read).not.toHaveBeenCalled();
    expect(api.draft).not.toHaveBeenCalled();
  });
});

describe('live Workspace Shell replies', () => {
  it('tracks the current operation through a streamed response, then keeps a compact history', async () => {
    await open();
    let channel!: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        channel = controller;
      },
    });
    const emit = async (event: unknown) =>
      act(async () => {
        channel.enqueue(new TextEncoder().encode('data: ' + JSON.stringify(event) + '\n\n'));
      });
    api.fetch.mockResolvedValueOnce(
      new Response(stream, { headers: { 'content-type': 'text/event-stream' } })
    );
    send();
    await screen.findByText('Working…');
    const op = { type: 'operation', operationId: 'one', name: 'requestProposal' };
    await emit({ ...op, status: 'started' });
    const summary = await screen.findByText('Generating changes…');
    fireEvent.click(summary);
    expect(screen.getByText('Proposed changes')).toBeVisible();
    expect(screen.getByLabelText('In progress')).toBeInTheDocument();
    await emit({ ...op, status: 'completed', result: { status: 'no_change' } });
    await emit({ type: 'text', content: 'No change needed.' });
    await screen.findByText('Writing…');
    await emit({
      type: 'done',
      turnHash: 'reply',
      content: 'No change needed.',
      richMessage: envelope(),
    });
    await screen.findByRole('button', { name: 'Send message' });
    expect(screen.queryByText('Writing…')).toBeNull();
    const history = screen.getByText('1 step');
    expect(history.closest('details')).not.toHaveAttribute('open');
    fireEvent.click(history);
    expect(screen.getAllByText('Proposed changes')).toHaveLength(1);
    expect(screen.queryByRole('region', { name: 'Saved change' })).toBeNull();
  });

  it('stops indicating progress on an interrupted operation without reporting success', async () => {
    await open();
    api.fetch.mockImplementationOnce(
      async (_url, { signal }) =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(
                new TextEncoder().encode(
                  'data: ' +
                    JSON.stringify({
                      type: 'operation',
                      operationId: 'read',
                      name: 'readStructure',
                      status: 'started',
                    }) +
                    '\n\n'
                )
              );
              signal.addEventListener('abort', () =>
                controller.error(new DOMException('Stopped', 'AbortError'))
              );
            },
          }),
          { headers: { 'content-type': 'text/event-stream' } }
        )
    );
    send();
    await screen.findByText('Reading…');
    click('Stop reply');
    fireEvent.click(await screen.findByText('Stopped'));
    expect(screen.getByLabelText('Unconfirmed')).toBeInTheDocument();
    expect(screen.queryByText('Reading…')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
  it('reopens Browse content in the chosen format without adopting a field jump or another draft version', async () => {
    await open(false);
    const browse = () => {
      if (!screen.queryByRole('button', { name: 'Browse content' })) click('Open tools');
      click('Browse content');
    };
    const version = () => screen.getByRole('combobox', { name: 'Content version' });
    browse();
    expect(get('Read')).toHaveAttribute('aria-pressed', 'true');
    click('Structure');
    fireEvent.change(version(), { target: { value: 'base' } });
    fireEvent.click(screen.getByTitle('network/timeout'));
    click('Read field');
    expect(get('Read')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: /^Close Browse content/ }));
    browse();
    expect(get('Structure')).toHaveAttribute('aria-pressed', 'true');
    expect(version()).toHaveValue('base');
    expect(screen.queryByRole('region', { name: 'Selected field' })).toBeNull();
    cleanup();
    sessionStorage.clear();
    api.workspaceId = crypto.randomUUID();
    await open(false);
    browse();
    expect(get('Structure')).toHaveAttribute('aria-pressed', 'true');
    expect(version()).toHaveValue('draft');
    expect(api.save).not.toHaveBeenCalled();
  });

  it('keeps the selected field through a change of format and only reads the requested version', async () => {
    api.read.mockResolvedValue({
      ...view,
      basis: { ...basis, refHead: 'abc0123456789' },
      current: {
        network: { timeout: 60, retry: 0 },
        empty: '',
        flag: 'false',
        rules: [null, false],
      },
    });
    await open(false);
    click('Open tools');
    click('Browse content');
    const panel = within(screen.getByRole('tabpanel'));
    click('Structure');
    fireEvent.click(panel.getByTitle('network/timeout'));
    const selected = () => panel.getByRole('region', { name: 'Selected field' });
    expect(selected()).toHaveTextContent('60');
    click('YAML');
    expect(panel.getByLabelText('Content YAML')).toHaveTextContent('timeout: 60');
    expect(selected()).toHaveTextContent('network/timeout');
    const stage = panel.getByRole('combobox', { name: 'Content version' });
    fireEvent.change(stage, { target: { value: 'base' } });
    expect(panel.getByLabelText('Content YAML')).toHaveTextContent('timeout: 30');
    click('Structure');
    expect(selected()).toHaveTextContent('30');
    fireEvent.change(stage, { target: { value: 'draft' } });
    fireEvent.click(panel.getByTitle('network/retry'));
    expect(selected()).toHaveTextContent('0');
    fireEvent.change(stage, { target: { value: 'base' } });
    expect(selected()).toHaveTextContent('missing or ambiguous');
    expect(api.save).not.toHaveBeenCalled();
  });

  it('includes relations in the complete YAML without discarding empty or falsy values', async () => {
    const content = {
      trees: [
        {
          key: 'report',
          slots: { value: 'false', empty: '', limit: 0, arr: [null, false] },
          children: [],
        },
      ],
      relations: [{ from: 'a', to: 'b' }],
    };
    api.read.mockResolvedValue({
      ...view,
      current: { domain: 't3x.dev/semantic-content', version: 1, content },
    });
    await open(false);
    click('Open tools');
    click('Browse content');
    click('Structure');
    const panel = within(screen.getByRole('tabpanel'));
    expect(
      panel.getByTitle('content/trees/[key=report]/slots/value').closest('tr')
    ).toHaveTextContent('"false"');
    expect(panel.getByTitle('content/relations')).toBeVisible();
    click('YAML');
    const { load } = await import('js-yaml');
    expect(load(panel.getByLabelText('Content YAML').textContent!)).toEqual(content);
  });

  it('distinguishes nested field tabs and marks only unapplied input in the strip and menu', async () => {
    api.read.mockResolvedValue({
      ...view,
      current: {
        candidate: { first: { check: { done: false } }, second: { check: { done: false } } },
      },
    });
    await open();
    click('Open tools');
    click('Edit content');
    const pick = (path: string) => click(path + ' boolean');
    const first = 'candidate/first/check/done';
    const second = 'candidate/second/check/done';
    const firstTab = () => screen.getByRole('tab', { name: 'Edit ' + first });
    pick(first);
    fireEvent.change(screen.getByLabelText(/New value/), { target: { value: 'true' } });
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Edit content' }), { button: 0 });
    pick(second);
    const secondTab = screen.getByRole('tab', { name: 'Edit ' + second });
    expect(firstTab()).toHaveTextContent('first');
    expect(firstTab()).not.toHaveTextContent('candidate');
    expect(firstTab()).toHaveAccessibleDescription('Editing');
    expect(secondTab).toHaveTextContent('second');
    expect(secondTab).not.toHaveAttribute('aria-description');
    expect(within(screen.getByRole('tabpanel')).getByText(second)).toBeVisible();
    fireEvent.keyDown(get('All tabs'), { key: 'Enter' });
    const menu = within(await screen.findByRole('menu', { name: 'All tabs' }));
    const item = menu.getByRole('menuitemradio', { name: 'Edit ' + first });
    expect(item).toHaveTextContent(first);
    expect(item).toHaveTextContent('Editing');
    fireEvent.click(item);
    expect(screen.getByRole('combobox', { name: /New value/ })).toHaveValue('true');
    click('Apply edit');
    expect(firstTab()).not.toHaveAttribute('aria-description');
    expect(api.save).not.toHaveBeenCalled();
  });

  it('retains field input across tools, validates it, and applies to the local copy only', async () => {
    await open();
    click('Open tools');
    click('Browse content');
    click('Structure');
    fireEvent.click(screen.getByTitle('network/timeout'));
    const selectedField = within(screen.getByRole('region', { name: 'Selected field' }));
    fireEvent.click(selectedField.getByRole('button', { name: 'Edit field' }));
    const box = () => screen.getByRole('textbox', { name: 'New value · number' });
    fireEvent.change(box(), { target: { value: 'not a number' } });
    expect(get('Apply edit')).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('valid number');
    expect(box()).toHaveAccessibleDescription('Not applied. Enter a valid number.');
    expect(box()).toHaveAttribute('aria-invalid', 'true');
    fireEvent.change(box(), { target: { value: '120' } });
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Browse content' }), { button: 0 });
    click('Close Edit network/timeout');
    click('Keep editing');
    expect(box()).toHaveValue('120');
    click('Close Edit network/timeout');
    click('Apply and close');
    const panel = within(screen.getByRole('tabpanel'));
    const selected = () => panel.getByRole('region', { name: 'Selected field' });
    expect(selected()).toHaveTextContent('60');
    fireEvent.change(panel.getByLabelText('Content version'), { target: { value: 'working' } });
    expect(selected()).toHaveTextContent('120');
    expect(api.save).not.toHaveBeenCalled();
    expect(api.publishCandidate).not.toHaveBeenCalled();
  });
  it('applies a keyed tree slot with a typed control and leaves relation metadata read only', async () => {
    api.read.mockResolvedValue({
      ...view,
      current: {
        domain: 't3x.dev/semantic-content',
        content: {
          trees: [{ key: 'report', slots: { ok: false }, children: [] }],
          relations: [{ to: 'b' }],
        },
      },
    });
    await open();
    click('Open tools');
    click('Edit content');
    const panel = within(screen.getByRole('tabpanel'));
    expect(panel.queryByText(/relations/)).toBeNull();
    click('report/ok boolean');
    const select = screen.getByLabelText(/New value/);
    fireEvent.change(select, { target: { value: 'true' } });
    click('Apply edit');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Edit applied');
    click('Close Edit report/ok');
    click('report/ok boolean');
    expect(screen.getByLabelText(/New value/)).toHaveValue('true');
  });
  async function stageNumber(path: string, value: string) {
    click(path + ' number');
    fireEvent.change(screen.getByRole('textbox', { name: 'New value · number' }), {
      target: { value },
    });
    click('Apply edit');
  }
  it('saves only the selected edit, keeps the other local and guards leaving the workspace', async () => {
    const current = { network: { timeout: 60, retry: 3 } };
    api.read.mockResolvedValue({ ...view, current });
    await open();
    click('Open tools');
    click('Edit content');
    await stageNumber('network/timeout', '120');
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Edit content' }), { button: 0 });
    await stageNumber('network/retry', '5');
    click('View changes');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Save network/retry' }));
    expect(screen.getByText('1 selected · 1 not selected')).toBeVisible();
    api.publish.mockImplementationOnce(manualReceipt('published'));
    api.read.mockResolvedValue({
      ...view,
      workspaceRevision: 8,
      compositionRevision: 3,
      current: { network: { timeout: 120, retry: 3 } },
    });
    click('Save selected changes');
    await waitFor(() => expect(screen.getByRole('tabpanel')).toHaveTextContent('Changes saved'));
    expect(api.publish).toHaveBeenCalledWith(
      'project',
      api.workspaceId,
      expect.objectContaining({
        request_id: expect.any(String),
        expected_revision: 2,
        expected_workspace_revision: 7,
        expected_ref_head: null,
        operations: [{ set: { path: 'network/timeout', value: 120 } }],
      })
    );
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
    expect(screen.getByRole('checkbox', { name: 'Save network/retry' })).not.toBeChecked();
    expect(screen.getByRole('tabpanel')).toHaveTextContent('~3→5');
    const link = document.createElement('a');
    link.href = '/another';
    document.body.appendChild(link);
    try {
      expect(fireEvent.click(link)).toBe(false);
      expect(screen.getByRole('dialog')).toHaveTextContent('Unsaved Content changes');
      expect(screen.getByRole('dialog')).toHaveTextContent(
        '0 of 1 selected for your private draft on main'
      );
      expect(get('Save selected and continue')).toBeDisabled();
      click('Keep editing');
      expect(screen.getByRole('checkbox', { name: 'Save network/retry' })).not.toBeChecked();
    } finally {
      link.remove();
    }
  });
  it('names the selected draft destination and keeps unselected edits local on exit', async () => {
    api.read.mockResolvedValue({ ...view, current: { network: { timeout: 60, retry: 3 } } });
    await open();
    click('Open tools');
    click('Edit content');
    await stageNumber('network/timeout', '120');
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Edit content' }), { button: 0 });
    await stageNumber('network/retry', '5');
    click('View changes');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Save network/retry' }));
    click('Add tool');
    expect(fireEvent.click(screen.getByRole('link', { name: 'Version history' }))).toBe(false);
    const guard = screen.getByRole('dialog');
    expect(guard).toHaveTextContent('1 of 2 selected for your private draft on main');
    expect(guard).toHaveTextContent('network/timeout');
    expect(guard).toHaveTextContent('Unselected changes stay local');
    expect(within(guard).getByRole('button', { name: 'Save selected changes' })).toBeEnabled();
    expect(within(guard).queryByText(/Save selected and continue/)).toBeNull();
    click('Keep editing');
    expect(api.publish).not.toHaveBeenCalled();
  });

  it('uses the original manual command after a lost response and separates failed refresh', async () => {
    await open();
    click('Open tools');
    click('Edit content');
    await stageNumber('network/timeout', '120');
    click('View changes');
    api.publish
      .mockRejectedValueOnce(new Error('Lost response'))
      .mockImplementationOnce(manualReceipt('reused'));
    click('Save selected changes');
    await screen.findByText(/Save unconfirmed/);
    expect(screen.getByRole('checkbox')).toBeDisabled();
    api.read.mockRejectedValueOnce(new Error('Unavailable'));
    click('Retry same save');
    await screen.findByText(/Couldn’t refresh the draft/);
    expect(api.publish.mock.calls[0]).toEqual(api.publish.mock.calls[1]);
    expect(screen.queryByRole('button', { name: 'Save selected changes' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Retry same save' })).toBeNull();
    expect(get('Refresh draft')).toBeEnabled();
    expect(screen.queryByRole('checkbox')).toBeNull();
    api.read.mockResolvedValue({
      ...view,
      current: { network: { timeout: 120 } },
      workspaceRevision: 8,
      compositionRevision: 3,
    });
    fireEvent.click(within(screen.getByRole('tabpanel')).getByText('Refresh draft'));
    await waitFor(() =>
      expect(screen.getByRole('tabpanel')).not.toHaveTextContent('Couldn’t refresh the draft')
    );
    expect(api.publish).toHaveBeenCalledTimes(2);
  });
  it('lists unsaved and saved changes together, each with its status and its own link', async () => {
    api.read.mockResolvedValue({ ...view, basis: { ...basis, refHead: 'head-main' } });
    await open();
    click('Open tools');
    click('Edit content');
    await stageNumber('network/timeout', '120');
    fireEvent.change(screen.getByRole('textbox', { name: 'New value · number' }), {
      target: { value: '125' },
    });
    click('View changes');
    const panel = screen.getByRole('tabpanel', { name: 'Changes' });
    expect(panel).toHaveTextContent('3 changes1 editing1 not saved1 saved');
    const rows = within(panel).getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    for (const [index, status, values] of [
      [0, 'Editing', '~120→125'],
      [1, 'Not saved', '~60→120'],
      [2, 'Saved', '~30→60'],
    ] as const) {
      expect(rows[index]).toHaveTextContent(status);
      expect(rows[index]).toHaveTextContent(values);
    }
    expect(within(panel).getAllByRole('checkbox')).toHaveLength(1);
    fireEvent.click(within(rows[2]!).getByRole('button', { name: 'Edit network/timeout' }));
    expect(screen.getByRole('textbox', { name: 'New value · number' })).toHaveValue('125');
    click('View changes');
    api.commitChanges
      .mockResolvedValueOnce({ ...view, projectId: 'project', commitDigest: 'other' })
      .mockResolvedValueOnce({
        ...view,
        projectId: 'project',
        commitDigest: 'head-main',
        netDiff: [{ ...changes[0], before: 10, after: 30 }],
      });
    fireEvent.click(screen.getByRole('button', { name: 'Last commit' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('do not match');
    click('Retry lookup');
    await within(screen.getByRole('tabpanel')).findByText('10');
    expect(screen.getByRole('heading', { name: 'Changes in head-ma' })).toBeVisible();
    expect(screen.getByRole('tabpanel')).not.toHaveTextContent('120');
    expect(api.publish).not.toHaveBeenCalled();
  });
  it('keeps the full proposal readable but protects local input and staged edits on both surfaces', async () => {
    await open();
    api.fetch.mockResolvedValueOnce(proposalResponse()).mockResolvedValueOnce(receipt());
    send();
    await screen.findByRole('button', { name: 'View diff' });
    expect(screen.getByText(/Nothing is saved yet/)).toBeVisible();
    click('Open tools');
    click('Edit content');
    click('network/timeout number');
    fireEvent.change(screen.getByRole('textbox', { name: 'New value · number' }), {
      target: { value: '120' },
    });
    expect(screen.getByRole('button', { name: 'Apply to draft' })).toBeDisabled();
    click('Apply edit');
    click('View diff');
    const buttons = screen.getAllByRole('button', { name: 'Apply to draft' });
    expect(buttons).toHaveLength(2);
    for (const button of buttons) {
      expect(button).toBeDisabled();
      fireEvent.click(button);
    }
    expect(api.publishCandidate).not.toHaveBeenCalled();
    const panel = within(screen.getByRole('tabpanel'));
    expect(panel.getByText('90')).toBeVisible();
    fireEvent.click(panel.getByRole('button', { name: 'View changes' }));
    expect(screen.getByRole('tabpanel')).toHaveTextContent('120');
  });
  it('pages through two opposite actions and opens the original action when the net diff is empty', async () => {
    const earlier = {
      ...saved,
      actionId: 'a1',
      sequence: 1,
      reason: 'Raise timeout',
      actor: { id: 'human:local-user', kind: 'human' },
      channel: 'manual',
      beforeRevision: 0,
      afterRevision: 1,
      operations: [{ set: { path: 'network/timeout', value: 90 } }],
      publishedAt: '2026-12-18T02:00:00.000Z',
    };
    const later = {
      ...earlier,
      sequence: 2,
      reason: 'Restore timeout',
      actionId: 'a2',
      beforeRevision: 1,
      afterRevision: 2,
      operations: [{ set: { path: 'network/timeout', value: 60 } }],
      publishedAt: '2026-12-18T02:10:00.000Z',
    };
    const data = {
      ...view,
      netDiff: [],
      base: view.current,
      actions: [later],
      nextBeforeSequence: 2,
      selected: { action: later, cards: [{ ...changes[0], before: 90, after: 60 }] },
    };
    api.read.mockImplementation(async (_project, _workspace, query) => {
      if (query?.before_sequence === 2)
        return { ...data, actions: [earlier], nextBeforeSequence: null };
      if (query?.action_id === 'a1')
        return {
          ...data,
          selected: { action: earlier, cards: [{ ...changes[0], before: 60, after: 90 }] },
        };
      return data;
    });
    await open(false);
    click('Open tools');
    click('Activity');
    expect(screen.getByText('Restore timeout')).toBeVisible();
    click('Load older actions');
    const older = await screen.findByRole('button', { name: /Raise timeout/ });
    expect(older).toHaveTextContent('You · Manual');
    expect(older).not.toHaveTextContent('version');
    expect(older).toHaveTextContent('1 field');
    fireEvent.click(older);
    const panel = within(screen.getByRole('tabpanel'));
    expect(panel.getByText('90')).toBeVisible();
    expect(panel.getByText('60')).toBeVisible();
    fireEvent.click(panel.getByText('Recorded operations · 1'));
    expect(panel.getByText(/1. set network\/timeout/)).toBeVisible();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Activity' }), { button: 0 });
    click('View changes');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('No content changes.');
    expect(api.publish).not.toHaveBeenCalled();
  });
  it('recovers a lost manual acknowledgement by its exact action and pins that original receipt', async () => {
    await open();
    click('Open tools');
    click('Edit content');
    await stageNumber('network/timeout', '120');
    click('View changes');
    api.publish.mockImplementationOnce(async (_p, _w, input) => {
      const action = {
        ...saved,
        actionId: input.request_id,
        operations: input.operations,
        channel: 'manual',
        generation: undefined,
      };
      api.read.mockResolvedValue({
        ...view,
        workspaceRevision: 10,
        compositionRevision: 5,
        current: { network: { timeout: 180 } },
        selected: { action, cards: [{ ...changes[0], before: 60, after: 120 }] },
      });
      throw new Error('Network offline');
    });
    click('Save selected changes');
    await screen.findByText('Changes saved');
    expect(api.read).toHaveBeenCalledWith('project', api.workspaceId, {
      action_id: api.publish.mock.calls[0][2].request_id,
      limit: 1,
    });
    click('View receipt');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Content version 2 → 3');
    expect(screen.getByRole('tabpanel')).not.toHaveTextContent('Content version 2 → 5');
    expect(api.publish).toHaveBeenCalledOnce();
  });

  it('restores only the original submitted command in the same verified session', async () => {
    api.read.mockResolvedValue({
      ...view,
      current: { network: { timeout: 60, retry: 3, hidden: 'never stored' } },
    });
    await open();
    click('Open tools');
    click('Edit content');
    await stageNumber('network/timeout', '120');
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Edit content' }), { button: 0 });
    await stageNumber('network/retry', '5');
    click('View changes');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Save network/retry' }));
    api.publish.mockRejectedValueOnce(new Error('Offline'));
    click('Save selected changes');
    await screen.findByText(/Save unconfirmed/);
    const [project, workspace, command] = api.publish.mock.calls[0];
    const key = Object.keys(sessionStorage).find((key) =>
      key.startsWith('t3x:workspace-manual-save:')
    )!;
    expect(JSON.parse(sessionStorage.getItem(key)!)).toEqual(command);
    expect(sessionStorage.getItem(key)).not.toContain('never stored');
    expect(sessionStorage.getItem(key)).not.toContain('network/retry');
    cleanup();
    api.read.mockClear();
    await open();
    await screen.findByRole('button', { name: 'Retry same save' });
    expect(api.read).toHaveBeenCalledWith(project, workspace, {
      action_id: command.request_id,
      limit: 1,
    });
    expect(api.publish).toHaveBeenCalledOnce();
    api.publish.mockImplementationOnce(manualReceipt('reused'));
    api.read.mockResolvedValue({ ...view, compositionRevision: 3, workspaceRevision: 8 });
    click('Retry same save');
    await screen.findByText('Changes saved');
    expect(api.publish.mock.calls[1]).toEqual([project, workspace, command]);
    expect(sessionStorage.getItem(key)).toBeNull();
  });
  it('drops cross-session commands and never submits them under a new viewer', async () => {
    await open();
    click('Open tools');
    click('Edit content');
    await stageNumber('network/timeout', '120');
    click('View changes');
    api.publish.mockRejectedValueOnce(new Error('Offline'));
    click('Save selected changes');
    await screen.findByText(/Save unconfirmed/);
    const key = Object.keys(sessionStorage).find((key) =>
      key.startsWith('t3x:workspace-manual-save:')
    )!;
    expect(sessionStorage.getItem(key)).toBeTruthy();
    cleanup();
    api.viewer.mockResolvedValue({ viewer: 'member', scope: 'changed' });
    api.me.mockResolvedValue({ id: 'another' });
    localStorage.setItem('t3x-user', JSON.stringify({ id: 'another' }));
    await open();
    await waitFor(() => expect(sessionStorage.getItem(key)).toBeNull());
    expect(screen.queryByRole('button', { name: 'Retry same save' })).toBeNull();
    expect(api.publish).toHaveBeenCalledOnce();
  });
  it('keeps a mismatched receipt unconfirmed and resolves it on a read without publishing twice', async () => {
    await open();
    click('Open tools');
    click('Edit content');
    await stageNumber('network/timeout', '120');
    click('View changes');
    api.publish.mockResolvedValueOnce({
      kind: 'published',
      workspaceRevision: 8,
      compositionRevision: 3,
      action: saved,
    });
    click('Save selected changes');
    await screen.findByText(/Save unconfirmed/);
    const command = api.publish.mock.calls[0][2];
    const manual = {
      ...saved,
      actionId: command.request_id,
      channel: 'manual',
      generation: undefined,
    };
    api.read.mockResolvedValueOnce({
      ...view,
      selected: {
        action: { ...manual, operations: [{ set: { path: 'network/timeout', value: 99 } }] },
        cards: [],
      },
    });
    click('Check save status');
    await screen.findByText(/Save unconfirmed/);
    expect(screen.getByRole('checkbox')).toBeDisabled();
    api.read.mockResolvedValue({
      ...view,
      workspaceRevision: 8,
      compositionRevision: 3,
      selected: { action: { ...manual, operations: command.operations }, cards: [] },
    });
    click('Check save status');
    await screen.findByText('Changes saved');
    expect(api.publish).toHaveBeenCalledOnce();
  });
  it('erases pending retry data on invalidation and never restores unverified commands', async () => {
    await open();
    click('Open tools');
    click('Edit content');
    await stageNumber('network/timeout', '120');
    click('View changes');
    api.publish.mockRejectedValueOnce(new Error('Offline'));
    click('Save selected changes');
    await screen.findByText(/Save unconfirmed/);
    const key = Object.keys(sessionStorage).find((key) =>
      key.startsWith('t3x:workspace-manual-save:')
    )!;
    cleanup();
    api.viewer.mockResolvedValue({ viewer: 'guest' });
    await open();
    await screen.findByText(/Unable to verify the session/);
    expect(screen.queryByRole('button', { name: 'Retry same save' })).toBeNull();
    act(() => invalidateSessionReads());
    expect(sessionStorage.getItem(key)).toBeNull();
    expect(api.publish).toHaveBeenCalledOnce();
  });
  const inspected = {
    ...view,
    hasChanges: true,
    schemaHasChanges: true,
    currentSchema: {
      status: 'bound',
      schemaHash: 'sha256:12345678',
      definition: { timeout: 'number' },
      bindings: [],
    },
  };
  it('previews relocation of an older unwrapped draft before preparing a new snapshot', async () => {
    api.read.mockResolvedValue({
      ...inspected,
      current: { task: { title: '准备周会讲稿' } },
      currentSchema: {
        ...inspected.currentSchema,
        bindings: [{ rootKey: 'candidate' }],
        definition: { nodes: { task: { slots: { title: { type: 'string' } } } } },
      },
    });
    await open();
    click('Open tools');
    click('Changes');
    await waitFor(() => expect(get('Preview field move')).toBeEnabled());
    click('Preview field move');
    const preview = screen.getByRole('dialog', { name: 'Move fields into the Schema structure' });
    expect(preview).toHaveTextContent('"candidate"');
    expect(within(preview).getAllByText(/准备周会讲稿/)).toHaveLength(2);
    fireEvent.click(within(preview).getByRole('button', { name: 'Cancel' }));
    expect(api.publish).not.toHaveBeenCalled();
    expect(api.prepareReview).not.toHaveBeenCalled();
    expect(api.decide).not.toHaveBeenCalled();
  });
  it('opens the linked current review scope without preparing or deciding a snapshot', async () => {
    api.read.mockResolvedValue(inspected);
    api.search = 'tool=review';
    await open();
    expect(await screen.findByText('Schema · Changed from the draft base.')).toBeVisible();
    expect(api.snapshot).not.toHaveBeenCalled();
    expect(api.prepareReview).not.toHaveBeenCalled();
    expect(api.decide).not.toHaveBeenCalled();
  });
  it('keeps a draft review distinct from a decision and opens only the selected fixed snapshot', async () => {
    const fixedReview = { snapshotId: 'snapshot-one', number: '1' };
    api.read.mockResolvedValue({ ...inspected, fixedReview });
    api.snapshot.mockRejectedValue(new Error('Review evidence temporarily unavailable.'));
    await open();
    click('Open tools');
    click('Changes');
    expect(screen.getByText('Schema · Changed from the draft base.')).toBeVisible();
    expect(api.snapshot).not.toHaveBeenCalled();
    await waitFor(() => expect(get('Open review')).toBeEnabled());
    click('Open review');
    await waitFor(() =>
      expect(api.snapshot).toHaveBeenCalledWith(
        'project',
        api.workspaceId,
        'snapshot-one',
        expect.anything()
      )
    );
    expect(await screen.findByText('Fixed Review unavailable')).toBeVisible();
    click('Back to changes');
    expect(get('Open review')).toBeEnabled();
    expect(api.prepareReview).not.toHaveBeenCalled();
    expect(api.decide).not.toHaveBeenCalled();
  });
  it('refuses to prepare against a changed schema and keeps the inspected version until reload', async () => {
    api.read.mockResolvedValue(inspected);
    await open();
    click('Open tools');
    click('Changes');
    await waitFor(() => expect(get('Prepare review')).toBeEnabled());
    api.read.mockResolvedValue({
      ...inspected,
      currentSchema: { ...inspected.currentSchema, schemaHash: 'other' },
    });
    click('Prepare review');
    expect(await screen.findByText(/Draft or branch changed/)).toBeVisible();
    expect(api.prepareReview).not.toHaveBeenCalled();
    expect(api.decide).not.toHaveBeenCalled();
  });
  it('blocks preparing a fixed review over working copy edits', async () => {
    api.read.mockResolvedValue(inspected);
    await open();
    click('Open tools');
    click('Edit content');
    await stageNumber('network/timeout', '120');
    click('Add tool');
    click('Changes');
    expect(screen.queryByRole('button', { name: 'Prepare review' })).toBeNull();
    expect(get('Save selected changes')).toBeEnabled();
    expect(screen.getAllByRole('tab', { name: 'Changes' })).toHaveLength(1);
    expect(api.prepareReview).not.toHaveBeenCalled();
    expect(api.publish).not.toHaveBeenCalled();
  });
  it('does not freeze a new review without edit access', async () => {
    api.read.mockResolvedValue(inspected);
    await open(false);
    click('Open tools');
    click('Changes');
    expect(await screen.findByText('Preparing a review requires edit access.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Prepare review' })).toBeNull();
  });
  it('pins workspace, content and branch for a new fixed review without deciding on it', async () => {
    api.read.mockResolvedValue(inspected);
    api.prepareReview.mockRejectedValue(new Error('Preparation unavailable'));
    await open();
    click('Open tools');
    click('Changes');
    await waitFor(() => expect(get('Prepare review')).toBeEnabled());
    click('Prepare review');
    await waitFor(() =>
      expect(api.prepareReview).toHaveBeenCalledWith(
        'project',
        api.workspaceId,
        expect.objectContaining({
          expected_workspace_revision: 7,
          expected_revision: 2,
          expected_ref_head: null,
          request_id: expect.any(String),
        })
      )
    );
    expect(await screen.findByText(/Preparation unavailable/)).toBeVisible();
    expect(api.decide).not.toHaveBeenCalled();
  });
  const behind = {
    ...view,
    basis: { ...basis, refHead: 'branch-before' },
    synchronization: { required: true, currentRefHead: 'branch-now' },
  };
  const branchDiff = {
    workspaceRevision: 7,
    refName: 'main',
    baseHead: 'branch-before',
    currentRefHead: 'branch-now',
    preparationDigest: 'compare-1',
    base: { label: 'First' },
    ours: { label: 'First', timeout: 60 },
    theirs: { label: 'Second' },
    conflicts: [],
  };
  it('keeps the committed link pinned and resumes an existing managed draft without rewriting it', async () => {
    api.completed = true;
    api.heads.main = 'branch-now';
    api.read.mockResolvedValue(behind);
    render(
      <RepositoryWorkspaceShell
        projectId="project"
        name="Flight notes"
        canEdit
        onBranchChange={vi.fn()}
      />
    );
    const link = await screen.findByRole('link', { name: /in State/ });
    expect(link).toHaveAttribute('href', expect.stringContaining('commit=branch-before'));
    const result = new URL(
      screen.getByRole('link', { name: /View in History/ }).getAttribute('href')!,
      location.href
    );
    expect(result.searchParams.get('commit')).toBe('branch-before');
    expect(result.searchParams.get('returnTo')).toContain('workspace-shell');
    click('Continue on main');
    expect(await screen.findByText(/Your draft is still on its original base/)).toBeVisible();
    expect(api.draft).not.toHaveBeenCalled();
    expect(api.initialize).not.toHaveBeenCalled();
    expect(api.decideReconciliation).not.toHaveBeenCalled();
  });
  it('shows branch changes from the draft base and syncs only a confirmed comparison', async () => {
    api.heads.main = 'branch-now';
    api.read.mockResolvedValue(behind);
    api.prepareReconciliation.mockResolvedValue(branchDiff);
    await open();
    click('View branch changes');
    const comparison = new URL(
      screen.getByRole('link', { name: 'Compare committed versions' }).getAttribute('href')!,
      location.href
    );
    expect(comparison.searchParams.get('base')).toBe('branch-before');
    expect(comparison.searchParams.get('target')).toBe('branch-now');
    expect(comparison.searchParams.get('returnTo')).toContain('workspace-shell');
    expect(api.prepareReconciliation).not.toHaveBeenCalled();
    click('Preview branch changes');
    expect(await screen.findByText('Second')).toBeVisible();
    expect(screen.getByText('First')).toBeVisible();
    expect(api.decideReconciliation).not.toHaveBeenCalled();
    api.decideReconciliation.mockImplementationOnce(async () => {
      api.read.mockRejectedValueOnce(new Error('Read failed'));
      return {
        kind: 'reconciled',
        workspaceRevision: 8,
        preparationDigest: branchDiff.preparationDigest,
      };
    });
    click('Keep my edits and sync');
    expect(await screen.findByText(/Draft synced. Refresh/)).toBeVisible();
    expect(
      within(screen.getByRole('region', { name: 'Chat' })).queryByText('Refresh draft')
    ).toBeNull();
    click('Hide tools');
    expect(get('Refresh draft')).toBeEnabled();
    click('Open tools');
    expect(within(screen.getByRole('tabpanel')).getByText('Refresh draft')).toBeVisible();
    expect(api.decideReconciliation).toHaveBeenCalledWith(
      'project',
      api.workspaceId,
      expect.objectContaining({
        action: 'adopt',
        preparation_digest: 'compare-1',
        expected_workspace_revision: 7,
        expected_ref_head: 'branch-now',
      })
    );
    api.read.mockResolvedValue({
      ...view,
      basis: { ...basis, refHead: 'branch-now' },
      synchronization: { required: false, currentRefHead: 'branch-now' },
      workspaceRevision: 8,
    });
    click('Refresh draft');
    expect(await screen.findByText(/based on the current branch head/)).toBeVisible();
    expect(api.decideReconciliation).toHaveBeenCalledTimes(1);
  });
  it('blocks a comparison that came from a different base and preserves the draft', async () => {
    api.read.mockResolvedValue(behind);
    api.prepareReconciliation.mockResolvedValue({ ...branchDiff, baseHead: 'another' });
    await open();
    click('View branch changes');
    click('Preview branch changes');
    expect(await screen.findByText(/draft or branch changed. Load it again/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Keep my edits and sync' })).toBeNull();
    expect(api.decideReconciliation).not.toHaveBeenCalled();
  });
  it('retains only the original sync request across remount and does not replay it automatically', async () => {
    api.read.mockResolvedValue(behind);
    api.prepareReconciliation.mockResolvedValue(branchDiff);
    api.decideReconciliation.mockRejectedValueOnce(new Error('Lost response'));
    await open();
    click('View branch changes');
    click('Preview branch changes');
    click((await screen.findByRole('button', { name: 'Keep my edits and sync' })).textContent!);
    expect(await screen.findByText(/Sync unconfirmed/)).toBeVisible();
    const submitted = api.decideReconciliation.mock.calls[0][2];
    expect(JSON.stringify(sessionStorage)).not.toContain('Second');
    cleanup();
    await open();
    expect(await screen.findByText(/previous branch sync is unconfirmed/)).toBeVisible();
    click('Review sync');
    expect(api.decideReconciliation).toHaveBeenCalledTimes(1);
    api.decideReconciliation.mockResolvedValue({
      kind: 'reused',
      preparationDigest: branchDiff.preparationDigest,
      workspaceRevision: 8,
    });
    api.read.mockResolvedValue({ ...view, workspaceRevision: 8 });
    click('Retry original sync');
    await waitFor(() => expect(api.decideReconciliation).toHaveBeenCalledTimes(2));
    expect(api.decideReconciliation.mock.calls[1][2]).toEqual(submitted);
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Retry original sync' })).toBeNull()
    );
  });
  it('rejects a stale read after a successful sync and reloads without sending a new decision', async () => {
    api.read.mockResolvedValue(behind);
    api.prepareReconciliation.mockResolvedValue(branchDiff);
    api.decideReconciliation.mockResolvedValue({
      kind: 'reconciled',
      workspaceRevision: 8,
      preparationDigest: branchDiff.preparationDigest,
    });
    await open();
    click('View branch changes');
    click('Preview branch changes');
    fireEvent.click(await screen.findByRole('button', { name: 'Keep my edits and sync' }));
    expect(await screen.findByText(/Draft synced. Refresh/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Keep my edits and sync' })).toBeNull();
    api.read.mockResolvedValue({
      ...view,
      workspaceRevision: 8,
      basis: { ...basis, refHead: 'branch-now' },
      synchronization: { currentRefHead: 'branch-now', required: false },
    });
    click('Refresh draft');
    expect(await screen.findByText(/based on the current branch head/)).toBeVisible();
    expect(api.decideReconciliation).toHaveBeenCalledTimes(1);
  });
  it('keeps a working copy open when refreshing the workspace list fails', async () => {
    const element = (
      <RepositoryWorkspaceShell
        projectId="project"
        name="Flight notes"
        canEdit
        onBranchChange={vi.fn()}
      />
    );
    const ui = render(element);
    await screen.findByRole('button', { name: 'Send message' });
    click('Open tools');
    click('Edit content');
    await stageNumber('network/timeout', '120');
    click('View changes');
    api.listError = 'Inventory offline';
    ui.rerender(
      <RepositoryWorkspaceShell
        projectId="project"
        name="Flight notes"
        canEdit
        onBranchChange={vi.fn()}
      />
    );
    expect(await screen.findByText(/Inventory offline/)).toBeVisible();
    expect(get('Save selected changes')).toBeDisabled();
    expect(screen.getByRole('tabpanel')).toHaveTextContent('120');
  });
  const resetPreview = {
    ...branchDiff,
    baseHead: null,
    currentRefHead: null,
    base: view.base,
    ours: view.current,
  };
  it('discards only local edits after an in-card confirmation and leaves saved actions alone', async () => {
    await open();
    click('Open tools');
    click('Edit content');
    await stageNumber('network/timeout', '120');
    fireEvent.change(screen.getByRole('textbox', { name: 'New value · number' }), {
      target: { value: '125' },
    });
    click('View changes');
    click('Discard or reset');
    expect(screen.getByText(/1 applied · 1 still in editors/)).toBeVisible();
    click('Discard edits…');
    expect(get('Back')).toHaveFocus();
    click('Back');
    expect(screen.getByText(/1 applied · 1 still in editors/)).toBeVisible();
    click('Discard edits…');
    click('Discard local edits');
    expect(screen.getByText(/Local edits discarded/)).toBeVisible();
    expect(api.prepareReconciliation).not.toHaveBeenCalled();
    expect(api.decideReconciliation).not.toHaveBeenCalled();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Changes' }), { button: 0 });
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByRole('tabpanel')).not.toHaveTextContent('Not saved');
  });
  it('checks the exact reset target, preserves sources and reviews and retries only the read after an acknowledged reset', async () => {
    api.prepareReconciliation.mockResolvedValue(resetPreview);
    await open();
    click('Open tools');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'reset' } });
    click('Discard or reset');
    expect(screen.getByText(/Sources, Schema edits and recorded reviews stay/)).toBeVisible();
    expect(screen.getByText(/can’t undo a single saved action here/)).toBeVisible();
    click('Reset draft content…');
    await waitFor(() => expect(get('Reset content')).toBeEnabled());
    expect(get('Back')).toHaveFocus();
    click('Back');
    expect(api.decideReconciliation).not.toHaveBeenCalled();
    api.decideReconciliation.mockImplementationOnce(async () => {
      api.read.mockRejectedValueOnce(new Error('Reload unavailable'));
      return {
        kind: 'discarded',
        workspaceRevision: 8,
        preparationDigest: branchDiff.preparationDigest,
      };
    });
    click('Reset draft content…');
    await waitFor(() => expect(get('Reset content')).toBeEnabled());
    click('Reset content');
    expect(await screen.findByText(/Draft content reset. Refresh/)).toBeVisible();
    expect(api.decideReconciliation).toHaveBeenCalledWith(
      'project',
      api.workspaceId,
      expect.objectContaining({
        action: 'reset_content',
        expected_ref_head: null,
        expected_workspace_revision: 7,
        preparation_digest: 'compare-1',
      })
    );
    api.read.mockResolvedValue({
      ...view,
      workspaceRevision: 8,
      compositionRevision: 0,
      current: view.base,
      netDiff: [],
      basis: { ...basis, contentEpoch: 'new' },
    });
    click('Refresh draft');
    const empty = await screen.findByText('No saved content edits to reset.');
    expect(empty.previousElementSibling).toHaveTextContent('Saved draft content');
    expect(screen.queryByRole('button', { name: 'Reset draft content…' })).toBeNull();
    expect(api.decideReconciliation).toHaveBeenCalledTimes(1);
  });
  it('cannot reset when the prepared values do not match the inspected draft', async () => {
    api.prepareReconciliation.mockResolvedValue({
      ...resetPreview,
      ours: { network: { timeout: 90 } },
    });
    await open();
    click('Open tools');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'reset' } });
    click('Discard or reset');
    click('Reset draft content…');
    await screen.findByText(/target changed/);
    expect(get('Reset content')).toBeDisabled();
    click('Back');
    expect(api.decideReconciliation).not.toHaveBeenCalled();
  });
  it('routes an unconfirmed reset back to an explicit reset confirmation after refresh', async () => {
    api.prepareReconciliation.mockResolvedValue(resetPreview);
    api.decideReconciliation.mockRejectedValueOnce(new Error('Lost reply'));
    await open();
    click('Open tools');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'reset' } });
    click('Discard or reset');
    click('Reset draft content…');
    await waitFor(() => expect(get('Reset content')).toBeEnabled());
    click('Reset content');
    expect(await screen.findByText(/Reset unconfirmed/)).toBeVisible();
    cleanup();
    await open();
    await screen.findByText(/previous draft reset is unconfirmed/);
    click('Review reset');
    click('Check reset');
    expect(api.decideReconciliation).toHaveBeenCalledTimes(1);
    expect(get('Back')).toHaveFocus();
    api.decideReconciliation.mockResolvedValue({
      kind: 'reused',
      preparationDigest: 'compare-1',
      workspaceRevision: 8,
    });
    api.read.mockResolvedValue({
      ...view,
      workspaceRevision: 8,
      compositionRevision: 0,
      actions: [],
      current: view.base,
      netDiff: [],
    });
    click('Retry original reset');
    await waitFor(() => expect(api.decideReconciliation).toHaveBeenCalledTimes(2));
    expect(api.decideReconciliation.mock.calls[1]).toEqual(api.decideReconciliation.mock.calls[0]);
    expect(await screen.findByText(/No saved content edits to reset/)).toBeVisible();
  });
  it('returns to the exact reply from the active result, even after another answer opens a second result', async () => {
    await open();
    api.fetch.mockResolvedValueOnce(
      turn('The delay is [60 seconds](#workspace-field=network%2Ftimeout).')
    );
    send();
    const link = await screen.findByRole('button', { name: '60 seconds' });
    fireEvent.click(link);
    const original = screen.getByRole('tab', { name: /network\/timeout/ });
    api.fetch.mockResolvedValueOnce(
      turn('The latest edits.', { kind: 'display', format: 'preview', target: { kind: 'changes' } })
    );
    send('Changes');
    const other = await screen.findByRole('button', { name: 'View details' });
    expect(original).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(other);
    type('In progress');
    click('Focus tools');
    click('Back to message');
    expect(other).toHaveFocus();
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('In progress');
    fireEvent.mouseDown(original, { button: 0 });
    click('Back to message');
    expect(link).toHaveFocus();
    expect(api.fetch).toHaveBeenCalledTimes(2);
  });
  it('returns from a detail to the existing list without recreating it and forgets a closed parent', async () => {
    await open();
    click('Open tools');
    click('Edit content');
    const list = screen.getByRole('searchbox', { name: 'Find a field to edit' });
    fireEvent.change(list, { target: { value: 'timeout' } });
    click('network/timeout number');
    fireEvent.change(screen.getByRole('textbox', { name: 'New value · number' }), {
      target: { value: '95' },
    });
    click('Back to Edit content');
    expect(list).toHaveValue('timeout');
    click('network/timeout Editing');
    expect(screen.getByRole('textbox', { name: 'New value · number' })).toHaveValue('95');
    click('Close Edit content');
    expect(screen.queryByRole('button', { name: 'Back to Edit content' })).toBeNull();
  });
  it('recalls each conversation’s previous open result without carrying a message origin into another thread', async () => {
    await open();
    const id = crypto.randomUUID();
    const message = 'The delay is [60 seconds](#workspace-field=network%2Ftimeout).';
    api.fetch.mockResolvedValueOnce(turn(message, undefined, [], {}, id));
    api.listTurns.mockResolvedValue({
      turns: [
        {
          role: 'assistant',
          turn_hash: id,
          content: message,
          rings: { workspace_assistant: { richMessage: envelope() } },
        },
      ],
    });
    send();
    fireEvent.click(await screen.findByRole('button', { name: '60 seconds' }));
    click('Open conversations');
    click('New chat');
    expect(screen.queryByRole('button', { name: 'Back to message' })).toBeNull();
    click('Add tool');
    click('Activity');
    click('Open conversations');
    click('Chat first');
    const anchor = await screen.findByRole('button', { name: '60 seconds' });
    expect(screen.getByRole('tab', { name: /network\/timeout/ })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    click('Back to message');
    expect(anchor).toHaveFocus();
  });
  it('reuses one tab for repeated references and returns to the last link that opened it', async () => {
    await open();
    const reply = 'See [timeout](#workspace-field=network%2Ftimeout).';
    api.fetch.mockResolvedValueOnce(turn(reply)).mockResolvedValueOnce(turn(reply));
    send('First');
    fireEvent.click(await screen.findByRole('button', { name: 'timeout' }));
    send('Again');
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'timeout' })).toHaveLength(2));
    const second = screen.getAllByRole('button', { name: 'timeout' })[1];
    fireEvent.click(second);
    expect(screen.getAllByRole('tab')).toHaveLength(1);
    click('Back to message');
    expect(second).toHaveFocus();
  });
  it('finds current values and pinned draft differences from the same input without a nested tools menu', async () => {
    await open();
    click('Open tools');
    expect(screen.queryByRole('button', { name: 'More tools' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Discard or reset' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /not saved/ })).toBeNull();
    const search = screen.getByRole('searchbox');
    fireEvent.change(search, { target: { value: 'network/timeout' } });
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    const field = screen.getByRole('button', { name: 'network/timeout' });
    expect(field).toHaveFocus();
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    const diff = screen.getByRole('button', { name: /Changed · network\/timeout/ });
    expect(diff).toHaveFocus();
    fireEvent.click(diff);
    const panel = screen.getByRole('tabpanel');
    expect(panel).toHaveTextContent('Empty branch → Draft on main');
    expect(panel).toHaveTextContent('30');
    expect(panel).toHaveTextContent('60');
    click('View changes');
    expect(screen.getByRole('tab', { name: 'Changes' })).toHaveAttribute('aria-selected', 'true');
    expect(api.publish).not.toHaveBeenCalled();
  });

  it('preserves the branch, commit and page of a matching historical action and reports partial search', async () => {
    await open(false);
    const hash = '54321abc';
    api.listCommits.mockRejectedValueOnce(new Error('unavailable')).mockResolvedValue([
      {
        project_id: 'project',
        hash,
        message: 'Old limits',
        committed_at: '2026-12-18T01:00:00Z',
      },
    ]);
    const page = {
      projectId: 'project',
      commitDigest: hash,
      committedAt: '2026-12-18T01:00:00Z',
      source: 'authoring',
      schemaCards: [],
      actions: [],
      nextBeforeSequence: 9,
    };
    api.commitChanges.mockResolvedValueOnce(page).mockResolvedValue({
      ...page,
      nextBeforeSequence: null,
      actions: [
        {
          action: {
            ...saved,
            actor: { id: 'author' },
            actionId: 'action-8',
            reason: 'Previous limit',
            sequence: 8,
            publishedAt: page.committedAt,
          },
          cards: [{ nodeId: 'n', path: 'archive/delay', before: 1, after: 3 }],
          before: { archive: { delay: 1 } },
          after: { archive: { delay: 3 } },
        },
      ],
      current: { archive: { delay: 3 } },
    });
    click('Open tools');
    const input = screen.getByRole('searchbox');
    fireEvent.change(input, { target: { value: 'archive/delay' } });
    expect(await screen.findByText(/Some commits couldn’t/)).toBeVisible();
    expect(screen.getByText('No matching tools or current content.')).toBeVisible();
    click('Retry');
    const result = await screen.findByRole('button', { name: /archive\/delay/ });
    expect(screen.getByRole('heading', { name: 'Commits on main' })).toBeVisible();
    expect(api.listCommits).toHaveBeenCalledWith('project', 'main', 50, 0, expect.anything());
    fireEvent.change(input, { target: { value: 'old limits' } });
    expect(screen.getByRole('button', { name: /Commit 54321ab/ })).toBeVisible();
    expect(result).not.toBeInTheDocument();
    fireEvent.change(input, { target: { value: 'archive/delay' } });
    fireEvent.click(screen.getByRole('button', { name: /archive\/delay/ }));
    expect(
      await screen.findByRole('region', { name: 'Selected committed change details' })
    ).toHaveTextContent('Selected action · A8');
    expect(api.commitChanges).toHaveBeenLastCalledWith('project', hash, 9, expect.anything());
    expect(api.listCommits).toHaveBeenCalledTimes(2);
    cleanup();
    await open(false);
    expect(
      await screen.findByRole('region', { name: 'Selected committed change details' })
    ).toHaveTextContent('Selected action · A8');
    expect(api.commitChanges).toHaveBeenLastCalledWith('project', hash, 9, expect.anything());
    expect(api.publish).not.toHaveBeenCalled();
  });

  it('keeps the local comparison separate and shows one suggestion for the applied copy', async () => {
    await open();
    click('Open tools');
    click('Edit content');
    await stageNumber('network/timeout', '120');
    click('Add tool');
    expect(screen.getByText('Changes · 1 not saved')).toBeVisible();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '120' } });
    fireEvent.click(screen.getByRole('button', { name: /Changed · network\/timeout/ }));
    const panel = screen.getByRole('tabpanel');
    expect(panel).toHaveTextContent('Draft on main → Not saved');
    expect(panel).toHaveTextContent('120');
    expect(api.publish).not.toHaveBeenCalled();
  });
  it('opens the selected State field on the private draft and links back to the pinned source', async () => {
    api.search =
      'tool=propose&fromCommit=old-commit&fromView=structure&field=network%2Ftimeout&workspace=other';
    api.read.mockResolvedValue({ ...view, basis: { ...basis, refHead: 'new-base' } });
    await open();
    expect(screen.getByRole('region', { name: 'Selected field' })).toHaveTextContent(
      'network/timeout'
    );
    expect(screen.getByText(/Private draft on main/)).toHaveTextContent(
      'Base new-bas · Different from linked State'
    );
    expect(screen.queryByText(/Select a field to inspect it/)).toBeNull();
    const back = screen.getByRole('link', { name: /Back to State/ });
    const url = new URL(back.getAttribute('href')!, location.origin);
    expect(url.searchParams.get('field')).toBe('network/timeout');
    expect(url.searchParams.get('commit')).toBe('old-commit');
    expect(url.searchParams.has('workspace')).toBe(false);
    click('Edit field');
    expect(screen.getByRole('textbox', { name: 'New value · number' })).toHaveValue('60');
    click('Add tool');
    const classic = screen.getByRole('link', { name: 'Classic workspace' });
    expect(
      new URL(classic.getAttribute('href')!, location.origin).searchParams.get('workspace')
    ).toBe(api.workspaceId);
    const history = screen.getByRole('link', { name: 'Version history' });
    const target = new URL(history.getAttribute('href')!, location.origin).searchParams;
    expect(target.get('field')).toBe('network/timeout');
    const resume = new URL(target.get('returnTo')!, location.origin);
    expect(Object.fromEntries(resume.searchParams)).toEqual({
      tab: 'workspace-shell',
      tool: 'propose',
      fromView: 'structure',
      fromCommit: 'old-commit',
      field: 'network/timeout',
      resume: 'history',
    });
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Edit network/timeout' }), { button: 0 });
    cleanup();
    api.search = resume.searchParams.toString();
    await open();
    expect(screen.getByRole('textbox', { name: 'New value · number' })).toHaveValue('60');
    expect(screen.getByRole('link', { name: /Back to State/ })).toHaveAttribute(
      'href',
      url.pathname + url.search
    );
    cleanup();
    api.workspaceId = crypto.randomUUID();
    await open();
    expect(screen.getByRole('region', { name: 'Selected field' })).toHaveTextContent(
      'network/timeout'
    );
    expect(screen.queryByRole('tab', { name: 'Edit network/timeout' })).toBeNull();
    expect(api.draft).not.toHaveBeenCalled();
    expect(api.publish).not.toHaveBeenCalled();
    expect(api.save).not.toHaveBeenCalled();
  });

  it('returns from the draft definition to the original field editor with the State base still visible', async () => {
    api.search = 'tool=propose&fromCommit=old&fromView=code&field=network%2Ftimeout';
    api.read.mockResolvedValue({ ...inspected, basis: { ...basis, refHead: 'new-base' } });
    await open();
    click('Edit field');
    const back = () => screen.getByRole('link', { name: /Back to State/ }).getAttribute('href');
    const original = back();
    const href = screen.getByRole('link', { name: 'View draft Schema' }).getAttribute('href')!;
    const reader = new URL(href, location.origin).searchParams;
    expect(reader.get('workspace')).toBe(api.workspaceId);
    expect(reader.get('schemaField')).toBe('network/timeout');
    const resume = new URL(reader.get('returnTo')!, location.origin).searchParams;
    expect(resume.get('resume')).toBe('schema');
    expect(resume.has('workspace')).toBe(false);
    cleanup();
    api.search = resume.toString();
    await open();
    expect(screen.getByRole('textbox', { name: 'New value · number' })).toHaveValue('60');
    expect(screen.getByText(/Private draft on main/)).toHaveTextContent(
      'Different from linked State'
    );
    expect(back()).toBe(original);
    expect(api.publish).not.toHaveBeenCalled();
    expect(api.save).not.toHaveBeenCalled();
  });

  it('identifies an expired field tab without substituting the current draft or guessing across bases', async () => {
    api.search = 'tool=propose&fromCommit=old&fromView=structure&field=network%2Ftimeout';
    await open();
    cleanup();
    api.search = '';
    api.read.mockResolvedValue({
      ...view,
      compositionRevision: 3,
      current: { network: { timeout: 120 } },
    });
    await open();
    expect(screen.getByRole('tab', { name: 'network/timeout · earlier draft' })).toBeVisible();
    expect(screen.getByRole('tabpanel')).toHaveTextContent(
      'This earlier draft is no longer available.'
    );
    expect(screen.getByRole('tabpanel')).not.toHaveTextContent('120');
    click('Open the current field');
    expect(screen.getByRole('region', { name: 'Selected field' })).toHaveTextContent('120');
    cleanup();
    api.read.mockResolvedValue({
      ...view,
      compositionRevision: 4,
      basis: { ...basis, contentEpoch: 'fresh' },
    });
    await open();
    expect(screen.queryByRole('tab', { name: /network/ })).toBeNull();
    expect(screen.getByRole('tabpanel')).toHaveTextContent(
      'The original object or version is unavailable.'
    );
    expect(api.publish).not.toHaveBeenCalled();
  });

  it('never opens a different restored editor or resumes one on a new State visit', async () => {
    const entry = 'tool=propose&fromCommit=head-main&fromView=structure&field=network%2F';
    api.read.mockResolvedValue({
      ...view,
      current: { network: { timeout: 60, retry: 3 } },
      basis: { ...basis, refHead: 'head-main' },
    });
    api.search = entry + 'timeout';
    await open();
    expect(screen.queryByText(/Different from linked State/)).toBeNull();
    click('Edit field');
    cleanup();
    await open();
    expect(screen.getByRole('region', { name: 'Selected field' })).toHaveTextContent(
      'network/timeout'
    );
    click('Edit field');
    cleanup();
    api.search = entry + 'retry&resume=history';
    await open();
    expect(screen.getByRole('region', { name: 'Selected field' })).toHaveTextContent(
      'network/retry'
    );
    expect(screen.queryByRole('textbox', { name: 'New value · number' })).toBeNull();
    expect(api.publish).not.toHaveBeenCalled();
  });

  it('rejects a share link with conflicting commits rather than opening either version', async () => {
    api.search = 'tool=share&fromCommit=first&fromCommit=second&fromView=overview';
    await open();
    expect(screen.getByText('Invalid State link.')).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Share card' })).toBeNull();
    expect(api.commit).not.toHaveBeenCalled();
    expect(api.publish).not.toHaveBeenCalled();
  });

  it('does not replace a missing State field with another draft value', async () => {
    api.search = 'tool=propose&fromCommit=old&fromView=code&field=removed';
    await open(false);
    expect(screen.getByText(/Field missing or ambiguous/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Edit field' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Selected field' })).toBeNull();
    expect(api.publish).not.toHaveBeenCalled();
  });

  it('opens a share link before draft preparation and never replaces an unreadable commit with HEAD', async () => {
    api.search = 'tool=share&fromCommit=historic&fromView=overview';
    api.completed = true;
    api.commit.mockResolvedValue({
      hash: 'head-main',
      project_id: 'project',
      content: { trees: [], relations: [] },
    });
    api.commitChanges.mockResolvedValue({ projectId: 'project', commitDigest: 'historic' });
    render(
      <RepositoryWorkspaceShell projectId="project" name="Flight notes" onBranchChange={vi.fn()} />
    );
    expect(await screen.findByText(/Commit does not match/)).toBeVisible();
    expect(api.commit.mock.calls.map((args) => args.slice(0, 2))).toContainEqual([
      'historic',
      'project',
    ]);
    expect(get('Download card')).toBeDisabled();
    expect(get('Copy card link')).toBeDisabled();
    expect(api.draft).not.toHaveBeenCalled();
    expect(api.initialize).not.toHaveBeenCalled();
    expect(api.publish).not.toHaveBeenCalled();
  });
  it('identifies a status check as a read and keeps the same manual save available', async () => {
    await open();
    expect(screen.getByRole('heading', { name: 'Workspace' })).toBeVisible();
    click('Open tools');
    click('Edit content');
    await stageNumber('network/timeout', '120');
    click('View changes');
    api.publish.mockRejectedValueOnce(new Error('Lost response'));
    click('Save selected changes');
    await screen.findByText(/Save unconfirmed/);
    let finish!: (data: typeof view) => void;
    api.read.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    click('Check save status');
    await waitFor(() => expect(finish).toBeDefined());
    expect(get('Checking save…')).toBeDisabled();
    expect(get('Retry same save')).toBeDisabled();
    expect(screen.queryByText('Saving…')).toBeNull();
    expect(api.publish).toHaveBeenCalledTimes(1);
    await act(async () => finish(view));
    expect(await screen.findByRole('button', { name: 'Retry same save' })).toBeEnabled();
    expect(api.publish).toHaveBeenCalledTimes(1);
  });

  it('reports a manual refusal with the original details and retains the selected edit', async () => {
    await open();
    click('Open tools');
    click('Edit content');
    await stageNumber('network/timeout', '120');
    click('View changes');
    api.publish.mockRejectedValueOnce(
      new T3xApiError(
        'VALUE_INVALID',
        'Timeout exceeds the allowed range.',
        422,
        { path: 'network/timeout', maximum: 90 },
        'ref-412'
      )
    );
    click('Save selected changes');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Draft not saved. Timeout exceeds the allowed range.'
    );
    fireEvent.click(screen.getByText('Error details'));
    const panel = screen.getByRole('tabpanel');
    expect(panel).toHaveTextContent('VALUE_INVALID');
    expect(panel).toHaveTextContent('ref-412');
    expect(panel).toHaveTextContent('"maximum": 90');
    expect(screen.getByRole('checkbox')).toBeChecked();
    expect(panel).toHaveTextContent('120');
    expect(screen.queryByText('Retry same save')).toBeNull();
    expect(api.publish).toHaveBeenCalledTimes(1);
  });

  it('checks a proposal status after a timeout without resubmitting the proposal', async () => {
    await open();
    api.fetch.mockResolvedValueOnce(proposalResponse()).mockResolvedValueOnce(receipt());
    send();
    const apply = await screen.findByRole('button', { name: 'Apply to draft' });
    api.publishCandidate.mockRejectedValueOnce(new Error('Lost response'));
    api.read.mockRejectedValueOnce(new Error('Cannot look up the action'));
    api.fetch.mockResolvedValueOnce(receipt());
    fireEvent.click(apply);
    const check = await screen.findByRole('button', { name: 'Check save status' });
    let resolveLookup!: (result: Response) => void;
    api.fetch.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveLookup = resolve;
        })
    );
    fireEvent.click(check);
    expect(await screen.findByText('Checking save…')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Retry same save' })).toBeNull();
    expect(api.publishCandidate).toHaveBeenCalledTimes(1);
    await act(async () =>
      resolveLookup(
        Response.json({
          success: true,
          data: {
            operationId: 'operation',
            transitionId: 'candidate',
            status: 'no_change',
            workspaceRevision: 8,
          },
        })
      )
    );
    expect(await screen.findByText('Already up to date. No action was added.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Retry same save' })).toBeNull();
    expect(api.publishCandidate).toHaveBeenCalledTimes(1);
  });
  it('keeps the receipt pinned and offers a read when the next draft already went further', async () => {
    await open();
    click('Open tools');
    click('Edit content');
    await stageNumber('network/timeout', '120');
    click('View changes');
    api.publish.mockImplementationOnce(manualReceipt('published'));
    api.read.mockResolvedValue({
      ...view,
      workspaceRevision: 10,
      compositionRevision: 5,
      current: { network: { timeout: 180 } },
    });
    click('Save selected changes');
    await screen.findByText(/This receipt still shows your original save/);
    const panel = within(screen.getByRole('tabpanel'));
    expect(panel.getByText('Changes saved')).toBeVisible();
    expect(panel.queryByText(/couldn’t refresh/i)).toBeNull();
    expect(panel.queryByText('Refreshing the draft…')).toBeNull();
    expect(panel.queryByText('Save selected changes')).toBeNull();
    expect(get('Refresh draft')).toBeEnabled();
    click('Refresh draft');
    await waitFor(() => expect(panel.queryByText('Refresh draft')).toBeNull());
    expect(panel.getByText('Changes saved')).toBeVisible();
    click('View receipt');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Content version 2 → 3');
    expect(screen.getByRole('tabpanel')).not.toHaveTextContent('Content version 2 → 5');
    expect(api.publish).toHaveBeenCalledOnce();
  });
  it('returns refresh to chat when the saved result is in a hidden narrow pane', async () => {
    mockWorkspaceWidth(680);
    await open();
    click('Open tools');
    click('Edit content');
    await stageNumber('network/timeout', '120');
    click('View changes');
    api.publish.mockImplementationOnce(manualReceipt('published'));
    api.read.mockRejectedValueOnce(new Error('Read failed'));
    click('Save selected changes');
    await screen.findByText(/Couldn’t refresh the draft/);
    const chat = within(screen.getByRole('region', { name: 'Chat' }));
    const pane = within(screen.getByRole('group', { name: 'Visible pane' }));
    expect(chat.queryByText('Refresh draft')).toBeNull();
    fireEvent.click(pane.getByRole('button', { name: 'Chat' }));
    expect(chat.getByText('Refresh draft')).toBeEnabled();
    fireEvent.click(pane.getByRole('button', { name: 'Tools' }));
    expect(chat.queryByText('Refresh draft')).toBeNull();
    expect(get('Refresh draft')).toBeEnabled();
    expect(api.publish).toHaveBeenCalledOnce();
  });

  it('never sends a local edit under a different authenticated principal', async () => {
    localStorage.setItem('t3x-user', JSON.stringify({ id: 'owner' }));
    api.viewer.mockResolvedValue({ viewer: 'member', scope: 'account-session' });
    api.me.mockResolvedValue({ id: 'another' });
    await open();
    click('Open tools');
    click('Edit content');
    await stageNumber('network/timeout', '120');
    click('View changes');
    click('Save selected changes');
    expect(await screen.findByText(/No changes were sent/)).toBeVisible();
    expect(screen.getByRole('checkbox')).toBeChecked();
    expect(api.publish).not.toHaveBeenCalled();
  });
  it('keeps an unconfirmed custom conflict value with its exact request until acknowledged', async () => {
    api.read.mockResolvedValue(behind);
    api.prepareReconciliation.mockResolvedValue({
      ...branchDiff,
      conflicts: [
        {
          id: 'conflict-1',
          path: '/timeout',
          scope: 'content',
          kind: 'value',
          base: { source: 'base', present: true, value: 30 },
          ours: { source: 'workspace_draft', present: true, value: 60 },
          theirs: { source: 'branch', present: true, value: 45 },
        },
      ],
    });
    api.decideReconciliation.mockRejectedValueOnce(new Error('Lost response'));
    await open();
    click('View branch changes');
    click('Preview branch changes');
    fireEvent.click(await screen.findByRole('button', { name: 'Write my own' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Custom value for /timeout' }), {
      target: { value: '90' },
    });
    click('Validate and apply resolutions');
    await screen.findByText(/Sync unconfirmed/);
    const original = api.decideReconciliation.mock.calls[0][2];
    expect(original.resolutions).toEqual([
      { conflict_id: 'conflict-1', choice: 'custom', value: 90 },
    ]);
    cleanup();
    await open();
    await screen.findByText(/previous branch sync is unconfirmed/);
    click('Review sync');
    expect(api.decideReconciliation).toHaveBeenCalledTimes(1);
    api.decideReconciliation.mockResolvedValue({
      kind: 'reused',
      preparationDigest: branchDiff.preparationDigest,
      workspaceRevision: 8,
    });
    api.read.mockResolvedValue({
      ...view,
      workspaceRevision: 8,
      basis: { ...basis, refHead: 'branch-now' },
      synchronization: { currentRefHead: 'branch-now', required: false },
    });
    click('Retry original sync');
    await waitFor(() => expect(api.decideReconciliation).toHaveBeenCalledTimes(2));
    expect(api.decideReconciliation.mock.calls[1][2]).toEqual(original);
    await waitFor(() =>
      expect(
        Object.keys(sessionStorage).filter((key) => key.startsWith('t3x:workspace-manual-save:'))
      ).toEqual([])
    );
  });

  it('allows reading without dispatching chat writes for a read-only workspace', async () => {
    await open(false);
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveAttribute('readonly');
    expect(get('Send message')).toBeDisabled();
    click('Open tools');
    fireEvent.click(within(screen.getByRole('tabpanel')).getByText('Browse content'));
    expect(screen.getByRole('tabpanel')).toHaveTextContent('60');
    expect(api.save).not.toHaveBeenCalled();
    expect(api.fetch).not.toHaveBeenCalled();
    expect(api.publishCandidate).not.toHaveBeenCalled();
  });

  it('uses the original Markdown target, keeps tools hidden until requested and shares a tab with search', async () => {
    await open();
    api.fetch.mockResolvedValueOnce(
      turn('**Timeout** is [60 seconds](#workspace-field=network%2Ftimeout).')
    );
    send();
    const link = await screen.findByRole('button', { name: '60 seconds' }, { timeout: 5000 });
    expect(JSON.parse(api.fetch.mock.calls[0][1].body)).toMatchObject({
      message_format: 'rich-v1',
      display_paths: ['network', 'network/timeout'],
      if_revision: 8,
      allow_proposal: true,
    });
    expect(screen.queryByRole('tabpanel')).toBeNull();
    expect(screen.getByText('Timeout')).toHaveAttribute('data-streamdown', 'strong');
    type('Current input');
    fireEvent.click(link);
    expect(screen.getByRole('tabpanel')).toHaveTextContent('60');
    click('Add tool');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'network/timeout' } });
    fireEvent.click(
      within(screen.getByRole('tabpanel')).getByRole('button', { name: 'network/timeout' })
    );
    expect(screen.getAllByRole('tab')).toHaveLength(1);
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Current input');
    expect(api.publishCandidate).not.toHaveBeenCalled();
  });

  it('presents a structured summary and one current suggestion with the same field and version', async () => {
    await open();
    api.fetch.mockResolvedValueOnce(
      turn('Here is the current value.', {
        kind: 'display',
        format: 'preview',
        target: { kind: 'field', path: 'network/timeout' },
      })
    );
    send();
    expect(await screen.findByRole('region', { name: 'network/timeout' })).toHaveTextContent('60');
    click('Open tools');
    const picker = within(screen.getByRole('tabpanel'));
    expect(picker.getByText('Current work')).toBeVisible();
    fireEvent.click(picker.getByRole('button', { name: 'network/timeout' }));
    click('View details');
    expect(screen.getAllByRole('tab')).toHaveLength(1);
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Draft');
    api.fetch.mockResolvedValueOnce(
      turn('Use the comparison.', { kind: 'display', format: 'tool', target: { kind: 'changes' } })
    );
    send('Compare');
    fireEvent.click(await screen.findByRole('button', { name: 'Changes' }));
    expect(screen.getByRole('tabpanel')).toHaveTextContent('30');
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    expect(api.publishCandidate).not.toHaveBeenCalled();
  });

  it('shows only the first three list items until the user requests details', async () => {
    api.read.mockResolvedValue({
      ...view,
      current: {
        features: [{ title: 'Offline reading' }, { name: 'Sync' }, 'Search', 'Print'],
      },
    });
    await open();
    api.fetch.mockResolvedValueOnce(
      turn('Current features', {
        kind: 'display',
        format: 'preview',
        target: { kind: 'field', path: 'features' },
      })
    );
    send('Preview the features');
    const list = await screen.findByRole('region', { name: 'features' });
    for (const text of ['Offline reading', 'Sync', 'Search', '+ 1 more'])
      expect(list).toHaveTextContent(text);
    expect(list).not.toHaveTextContent('Print');
    click('View details');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Print');
  });

  it('stages an editable answer, restores earlier text and only sends on explicit request', async () => {
    await open();
    api.fetch.mockResolvedValueOnce(
      turn(question.question, { kind: 'input', question }, [
        {
          type: 'operation',
          operationId: 'op',
          status: 'completed',
          name: 'askClarification',
          result: { question, status: 'awaiting_answer' },
        },
      ])
    );
    send();
    await screen.findByRole('region', { name: 'Clarification' });
    type('Keep this');
    click('90 seconds');
    const input = screen.getByRole('textbox', { name: 'Message' });
    expect(input).toHaveValue('Keep this\n90 seconds');
    expect(input).toHaveFocus();
    click('Undo answer');
    expect(input).toHaveValue('Keep this');
    fireEvent.change(screen.getByRole('textbox', { name: 'Your answer' }), {
      target: { value: '120 seconds' },
    });
    click('Use answer');
    expect(input).toHaveValue('Keep this\n120 seconds');
    expect(api.save).toHaveBeenCalledTimes(1);
    api.fetch.mockResolvedValueOnce(turn('Understood.'));
    click('Send message');
    await screen.findByText('Understood.');
    expect(api.save).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('region', { name: 'Clarification' })).toBeNull();
  });

  it('keeps an unfinished clarification, undo and reading position in their own conversation', async () => {
    await open();
    const operation = {
      type: 'operation',
      operationId: 'op',
      status: 'completed',
      name: 'askClarification',
      result: { question, status: 'awaiting_answer' },
    };
    const block = { kind: 'input', question };
    const turnHash = crypto.randomUUID();
    api.fetch.mockResolvedValueOnce(turn(question.question, block, [operation], {}, turnHash));
    api.listTurns.mockResolvedValue({
      turns: [
        {
          role: 'assistant',
          turn_hash: turnHash,
          content: question.question,
          rings: { workspace_assistant: { richMessage: envelope(block), operations: [operation] } },
        },
      ],
    });
    send();
    const custom = await screen.findByRole('textbox', { name: 'Your answer' });
    fireEvent.change(custom, { target: { value: 'Custom delay' } });
    type('Original');
    click('90 seconds');
    const first = screen.getByRole('log');
    Object.defineProperties(first, { clientHeight: { value: 200 }, scrollHeight: { value: 800 } });
    first.scrollTop = 110;
    fireEvent.scroll(first);
    click('Open conversations');
    click('New chat');
    expect(screen.queryByRole('textbox', { name: 'Your answer' })).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('');
    type('Another thread');
    click('Open conversations');
    click('Chat first');
    expect(await screen.findByRole('textbox', { name: 'Your answer' })).toHaveValue('Custom delay');
    expect(screen.getByRole('log').scrollTop).toBe(110);
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Original\n90 seconds');
    click('Undo answer');
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Original');
    expect(api.save).toHaveBeenCalledOnce();
  });

  it('shares one save and its verified result between the full preview and chat', async () => {
    await open();
    api.fetch.mockResolvedValueOnce(proposalResponse()).mockResolvedValueOnce(receipt());
    let finish!: (value: unknown) => void;
    api.publishCandidate.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    send();
    const chatButton = await screen.findByRole('button', { name: 'Apply to draft' });
    click('View diff');
    const previewPanel = within(screen.getByRole('tabpanel'));
    const apply = previewPanel.getByRole('button', { name: 'Apply to draft' });
    expect(api.publishCandidate).not.toHaveBeenCalled();
    fireEvent.click(apply);
    fireEvent.click(chatButton);
    expect(previewPanel.getByText('Applying to draft…')).toBeVisible();
    expect(api.publishCandidate).toHaveBeenCalledOnce();
    expect(api.publishCandidate).toHaveBeenCalledWith('project', api.workspaceId, 'candidate', {
      request_id: 'compose:candidate',
    });
    api.read.mockResolvedValueOnce({
      ...view,
      actions: [saved],
      workspaceRevision: 9,
      compositionRevision: 3,
      selected: { action: saved, cards: preview.cards },
    });
    await act(async () =>
      finish({
        kind: 'published',
        workspaceRevision: 9,
        compositionRevision: 3,
        action: saved,
      })
    );
    expect(await previewPanel.findByText('Saved')).toBeVisible();
    expect(screen.getByRole('region', { name: 'Saved change' })).toHaveTextContent('90');
    expect(screen.queryByRole('button', { name: 'Apply to draft' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Review changes' })).toBeNull();
    expect(api.publishCandidate).toHaveBeenCalledOnce();
  });

  it.each([
    { latest: true, compositionRevision: 3 },
    { latest: false, compositionRevision: 4 },
  ])('offers Review only on the latest saved change · latest $latest', async ({
    latest,
    compositionRevision,
  }) => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    onTestFinished(() => vi.useRealTimers());
    await open();
    api.fetch.mockResolvedValueOnce(proposalResponse()).mockResolvedValueOnce(receipt());
    send();
    api.publishCandidate.mockResolvedValueOnce({
      kind: 'published',
      workspaceRevision: 9,
      compositionRevision: 3,
      action: saved,
    });
    const after = {
      ...view,
      hasChanges: true,
      actions: [saved],
      workspaceRevision: 9,
      compositionRevision,
      selected: { action: saved, cards: preview.cards },
    };
    api.read.mockResolvedValue(after);
    fireEvent.click(await screen.findByRole('button', { name: 'Apply to draft' }));
    const card = within(await screen.findByRole('region', { name: 'Saved change' }));
    if (!latest) {
      await waitFor(() => expect(api.read).toHaveBeenCalledTimes(2));
      expect(card.queryByRole('button', { name: 'Review changes' })).toBeNull();
      return;
    }
    fireEvent.click(await card.findByRole('button', { name: 'Review changes' }));
    expect(
      within(screen.getByRole('tabpanel')).getByRole('heading', { name: 'Changes' })
    ).toBeVisible();
    api.read.mockResolvedValue({ ...after, workspaceRevision: 10, actions: [], hasChanges: false });
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    expect(screen.getByText('A newer draft is available.')).toBeVisible();
    expect(card.queryByRole('button', { name: 'Review changes' })).toBeNull();
  });

  it('revalidates a restored preview before allowing a save, then keeps the exact result visible', async () => {
    await open();
    api.fetch.mockResolvedValueOnce(proposalResponse()).mockResolvedValueOnce(receipt());
    send();
    await screen.findByRole('button', { name: 'View diff' });
    click('View diff');
    cleanup();

    api.read.mockResolvedValue({ ...view, workspaceRevision: 8 });
    api.listTurns.mockResolvedValue({
      turns: [
        {
          role: 'assistant',
          turn_hash: crypto.randomUUID(),
          content: 'Recorded answer',
          rings: {
            workspace_assistant: {
              richMessage: envelope(proposal),
              operations: [proposalOperation()],
            },
          },
        },
      ],
    });
    api.fetch.mockImplementation(async () => receipt());
    api.previewCandidate.mockClear();
    await open();
    const panel = within(await screen.findByRole('tabpanel', { name: /^Network/ }));
    const apply = await panel.findByRole('button', { name: 'Apply to draft' });
    expect(api.previewCandidate).toHaveBeenCalledWith(
      'project',
      api.workspaceId,
      'candidate',
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );
    expect(api.publishCandidate).not.toHaveBeenCalled();
    api.publishCandidate.mockResolvedValueOnce({
      kind: 'published',
      workspaceRevision: 9,
      compositionRevision: 3,
      action: saved,
    });
    api.read.mockResolvedValueOnce({
      ...view,
      actions: [saved],
      workspaceRevision: 9,
      compositionRevision: 3,
    });
    fireEvent.click(apply);
    await screen.findByRole('region', { name: 'Saved change' });
    expect(panel.getByText('Saved')).toBeVisible();
    expect(panel.getByText('90')).toBeVisible();
    expect(api.publishCandidate).toHaveBeenCalledOnce();
  });

  it('shows a new proposal beside the chat without taking focus and marks its card', async () => {
    await open();
    click('Open tools');
    fireEvent.click(screen.getByRole('button', { name: /^Go to Changes/ }));
    api.fetch.mockResolvedValueOnce(proposalResponse()).mockResolvedValueOnce(receipt());
    send();
    await screen.findByRole('button', { name: 'View diff' });
    const tab = await screen.findByRole('tab', { name: /^Network/ });
    expect(tab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('region', { name: 'Tool panel' })).not.toContainElement(
      document.activeElement as HTMLElement
    );
    expect(screen.getByRole('region', { name: 'Proposal preview' })).toHaveAttribute('data-open');
    // The fixed places stay one click away, and say which one is open.
    click('Go to Activity');
    expect(get('Go to Activity')).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('region', { name: 'Proposal preview' })).not.toHaveAttribute(
      'data-open'
    );
    expect(api.publishCandidate).not.toHaveBeenCalled();
  });

  describe('a GitHub change prepared in chat', () => {
    const state = (value: string, extra = {}) => ({
      state: value,
      url: null,
      message: null,
      ...extra,
    });
    const block = {
      kind: 'github',
      change: {
        type: 'pull_request',
        owner: 'octo',
        repo: 'app',
        title: 'Raise the timeout',
        body: 'Allows slow networks.',
        base: 'main',
        head: 'timeout',
        files: [{ type: 'replace', path: 'config.ts', find: '30', replace: '60' }],
      },
    };
    async function prepare() {
      api.fetch.mockImplementation(async () => turn('It is ready.', block, [], {}, 'turn-1'));
      await open();
      send('Open a GitHub pull request');
      return screen.findByRole('region', { name: 'GitHub pull request' });
    }

    it('sends the saved reply only on a click, and links to GitHub', async () => {
      const url = 'https://github.com/octo/app/pull/3';
      api.githubChange.mockResolvedValue(state('ready'));
      api.sendGitHub.mockResolvedValue(state('done', { url }));
      const card = await prepare();
      expect(card).toHaveTextContent('octo/app, from timeout into main');
      expect(card).toHaveTextContent('config.ts');
      const button = within(card).getByRole('button', { name: 'Create pull request' });
      await waitFor(() => expect(button).toBeEnabled());
      expect(api.sendGitHub).not.toHaveBeenCalled();
      fireEvent.click(button);
      expect(await within(card).findByRole('link', { name: 'Open pull request' })).toHaveAttribute(
        'href',
        url
      );
      expect(api.sendGitHub).toHaveBeenCalledExactlyOnceWith('project', 'turn-1');
      expect(within(card).queryByRole('button')).toBeNull();
    });

    it('explains a refusal and offers to try again', async () => {
      api.githubChange.mockResolvedValue(state('ready'));
      api.sendGitHub.mockResolvedValue(state('failed', { message: 'GitHub refused this' }));
      const card = await prepare();
      const button = within(card).getByRole('button', { name: 'Create pull request' });
      await waitFor(() => expect(button).toBeEnabled());
      fireEvent.click(button);
      expect(await within(card).findByRole('alert')).toHaveTextContent('GitHub refused this');
      expect(within(card).getByRole('button', { name: 'Try again' })).toBeEnabled();
    });

    it('can check again when its state could not be read', async () => {
      api.githubChange.mockRejectedValueOnce(new Error('offline'));
      api.githubChange.mockResolvedValue(state('ready'));
      const card = await prepare();
      fireEvent.click(await within(card).findByRole('button', { name: 'Check again' }));
      const button = await within(card).findByRole('button', { name: 'Create pull request' });
      await waitFor(() => expect(button).toBeEnabled());
      expect(api.sendGitHub).not.toHaveBeenCalled();
    });

    it('does not offer to repeat a change that GitHub did not confirm', async () => {
      api.githubChange.mockResolvedValue(state('unknown', { message: 'Check GitHub first.' }));
      const card = await prepare();
      expect(await within(card).findByRole('alert')).toHaveTextContent('Check GitHub first.');
      expect(within(card).queryByRole('button')).toBeNull();
    });
  });

  describe('a pull request prepared in chat', () => {
    const block = {
      kind: 'pull_request',
      title: 'Raise the timeout',
      description: 'Allows slow networks.',
      sourceBranch: 'timeouts',
      targetBranch: 'main',
      sourceCommitId: 'sha256:source',
      targetCommitId: 'sha256:target',
      changes: 2,
    };
    const created = {
      number: 7,
      title: 'Raise the timeout',
      status: 'checking',
      source_branch: 'timeouts',
      target_branch: 'main',
      source_commit_id: 'sha256:source',
    };
    async function prepare(canEdit = true) {
      api.fetch.mockImplementation(async () => turn('It is ready to create.', block));
      await open(canEdit);
      send('Open a pull request');
      return screen.findByRole('region', { name: 'Pull request' });
    }

    it('creates it only on a click, against the commits on the card', async () => {
      api.pullRequests.mockResolvedValue({ pull_requests: [] });
      api.createPullRequest.mockResolvedValue(created);
      const card = await prepare();
      expect(card).toHaveTextContent('2 changes from timeouts into main');
      const button = within(card).getByRole('button', { name: 'Create pull request' });
      await waitFor(() => expect(button).toBeEnabled());
      expect(api.createPullRequest).not.toHaveBeenCalled();
      fireEvent.click(button);
      await waitFor(() => expect(card).toHaveTextContent('Pull request 7 · Checking'));
      expect(api.createPullRequest).toHaveBeenCalledExactlyOnceWith('project', {
        title: block.title,
        description: block.description,
        source_branch: 'timeouts',
        target_branch: 'main',
        expected_source_commit_id: 'sha256:source',
        expected_target_commit_id: 'sha256:target',
      });
      expect(within(card).getByRole('link', { name: 'Open pull request' })).toHaveAttribute(
        'href',
        expect.stringContaining('pr=7')
      );
      expect(within(card).queryByRole('button')).toBeNull();
    });

    it('shows one that already exists instead of offering to create it again', async () => {
      api.pullRequests.mockResolvedValue({ pull_requests: [{ ...created, status: 'merged' }] });
      const card = await prepare();
      await waitFor(() => expect(card).toHaveTextContent('Pull request 7 · Merged'));
      expect(within(card).queryByRole('button')).toBeNull();
    });

    it('can check again when the list could not be read', async () => {
      api.pullRequests.mockRejectedValueOnce(new Error('offline'));
      api.pullRequests.mockResolvedValue({ pull_requests: [] });
      const card = await prepare();
      fireEvent.click(await within(card).findByRole('button', { name: 'Check again' }));
      const button = await within(card).findByRole('button', { name: 'Create pull request' });
      await waitFor(() => expect(button).toBeEnabled());
      expect(api.createPullRequest).not.toHaveBeenCalled();
    });

    it('explains a refusal, and finds one whose response was lost', async () => {
      api.pullRequests.mockResolvedValue({ pull_requests: [] });
      api.createPullRequest.mockRejectedValue(new Error('A branch moved after comparison.'));
      const card = await prepare();
      const button = within(card).getByRole('button', { name: 'Create pull request' });
      await waitFor(() => expect(button).toBeEnabled());
      fireEvent.click(button);
      expect(await within(card).findByRole('alert')).toHaveTextContent('A branch moved');
      api.pullRequests.mockResolvedValue({ pull_requests: [created] });
      fireEvent.click(button);
      await waitFor(() => expect(card).toHaveTextContent('Pull request 7'));
    });
  });

  it('counts changed fields in the navigation exactly as the list does', async () => {
    await open();
    click('Open tools');
    fireEvent.click(screen.getByRole('button', { name: /^Go to Changes/ }));
    const total = /(\d+) changes?/.exec(screen.getByRole('tabpanel').textContent ?? '')?.[1];
    expect(Number(total)).toBeGreaterThan(0);
    expect(
      screen.getByRole('button', { name: new RegExp(`^Go to Changes, ${total} items?$`) })
    ).toBeVisible();
  });

  it('leaves a closed panel closed when a proposal arrives', async () => {
    await open();
    api.fetch.mockResolvedValueOnce(proposalResponse()).mockResolvedValueOnce(receipt());
    send();
    await screen.findByRole('button', { name: 'View diff' });
    expect(screen.queryByRole('tab')).toBeNull();
    expect(get('Open tools')).toBeVisible();
  });

  it('keeps a pinned preview readable but disarms it when the conversation changes', async () => {
    await open();
    api.fetch.mockResolvedValueOnce(proposalResponse()).mockResolvedValueOnce(receipt());
    send();
    await screen.findByRole('button', { name: 'View diff' });
    click('View diff');
    const panel = within(screen.getByRole('tabpanel'));
    expect(panel.getByRole('button', { name: 'Apply to draft' })).toBeEnabled();
    click('Open conversations');
    click('New chat');
    expect(panel.getByText('90')).toBeVisible();
    expect(panel.queryByRole('button', { name: 'Apply to draft' })).toBeNull();
    expect(api.publishCandidate).not.toHaveBeenCalled();
  });

  it('distinguishes a proposal without a save from an unavailable lookup and rechecks read-only', async () => {
    await open();
    api.fetch.mockResolvedValueOnce(proposalResponse()).mockResolvedValueOnce(receipt());
    send();
    await screen.findByRole('button', { name: 'Apply to draft' });
    // The older card first looks for the commit that holds it.
    api.fetch.mockResolvedValueOnce(receipt()).mockResolvedValueOnce(turn('Next answer.'));
    send('Another question');
    await screen.findByText('Next answer.');
    api.fetch.mockResolvedValueOnce(receipt());
    click('Check receipt');
    const panel = within(screen.getByRole('tabpanel'));
    expect(await panel.findByText('No save recorded')).toBeVisible();
    expect(panel.queryByRole('alert')).toBeNull();
    expect(panel.getByText('Draft version 8')).toBeInTheDocument();
    api.fetch.mockResolvedValueOnce(
      Response.json({
        success: true,
        data: {
          ...proposal,
          actionId: saved.actionId,
          status: 'published',
          changes: { action: saved, cards: preview.cards },
        },
      })
    );
    fireEvent.click(panel.getByRole('button', { name: 'Check again' }));
    expect(await panel.findByText('Saved')).toBeVisible();
    expect(panel.getByText('Content version 2 → 3')).toBeInTheDocument();
    expect(panel.getByText('90')).toBeVisible();
    expect(api.publishCandidate).not.toHaveBeenCalled();
  });

  it('verifies the preview and applies once only on click with an exact receipt and no commit', async () => {
    await open();
    const warning = 'This would overwrite a later edit.';
    api.fetch
      .mockResolvedValueOnce(proposalResponse([warning, warning, { html: 'Ignore' }]))
      .mockResolvedValueOnce(receipt());
    let confirm!: (value: unknown) => void;
    api.publishCandidate.mockReturnValueOnce(
      new Promise((resolve) => {
        confirm = resolve;
      })
    );
    send();
    const apply = await screen.findByRole('button', { name: 'Apply to draft' });
    expect(api.publishCandidate).not.toHaveBeenCalled();
    expect(screen.getAllByText(warning)).toHaveLength(1);
    click('View diff');
    expect(screen.getByRole('tabpanel')).toHaveTextContent(warning);
    expect(screen.getByRole('tabpanel')).toHaveTextContent('90');
    fireEvent.click(apply);
    fireEvent.click(apply);
    expect(api.publishCandidate).toHaveBeenCalledOnce();
    expect(api.publishCandidate).toHaveBeenCalledWith('project', api.workspaceId, 'candidate', {
      request_id: 'compose:candidate',
    });
    api.read.mockRejectedValueOnce(new Error('Read offline'));
    await act(async () =>
      confirm({ kind: 'published', workspaceRevision: 9, compositionRevision: 3, action: saved })
    );
    expect(await screen.findByRole('region', { name: 'Saved change' })).toHaveTextContent(
      'Open the receipt to see what was saved.'
    );
    expect(screen.getByText(/The draft couldn’t refresh/)).toBeVisible();
    const panel = within(screen.getByRole('tabpanel'));
    expect(panel.getByText('Saved')).toBeVisible();
    expect(panel.getByRole('button', { name: 'Refresh draft' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Apply to draft' })).toBeNull();
    expect(api.publishCandidate).toHaveBeenCalledOnce();
  });

  it.each([
    ['mismatched', 'The original proposal could not be verified.'],
    ['expired', 'This proposal belongs to a different draft revision.'],
    ['denied', 'Read only.'],
  ])('disables a %s proposal', async (kind, text) => {
    await open();
    api.fetch
      .mockResolvedValueOnce(proposalResponse())
      .mockResolvedValueOnce(receipt(kind === 'mismatched' ? 'other' : undefined));
    if (kind === 'expired')
      api.previewCandidate.mockResolvedValue({ ...preview, workspaceRevision: 9 });
    if (kind === 'denied') api.previewCandidate.mockResolvedValue({ ...preview, canApply: false });
    send();
    await waitFor(() =>
      expect(screen.getByRole('region', { name: 'Proposal preview' })).toHaveTextContent(text)
    );
    expect(screen.queryByRole('button', { name: 'Apply to draft' })).toBeNull();
    expect(api.publishCandidate).not.toHaveBeenCalled();
  });

  it('recovers a lost acknowledgement without repeating the save or inventing a receipt', async () => {
    await open();
    api.fetch.mockResolvedValueOnce(proposalResponse()).mockResolvedValueOnce(receipt());
    send();
    const apply = await screen.findByRole('button', { name: 'Apply to draft' });
    api.publishCandidate.mockRejectedValueOnce(new Error('Connection lost'));
    api.read.mockResolvedValueOnce({
      ...view,
      selected: { action: { ...saved, actionId: 'other' } },
    });
    api.fetch.mockResolvedValueOnce(
      Response.json({
        success: true,
        data: {
          operationId: 'operation',
          transitionId: 'candidate',
          actionId: saved.actionId,
          status: 'published',
          changes: { action: saved, cards: preview.cards },
        },
      })
    );
    fireEvent.click(apply);
    expect(await screen.findByRole('region', { name: 'Saved change' })).toHaveTextContent(
      'Open the receipt to see what was saved.'
    );
    expect(api.publishCandidate).toHaveBeenCalledTimes(1);
    expect(api.read).toHaveBeenCalledWith('project', api.workspaceId, {
      action_id: 'compose:candidate',
      limit: 1,
    });
    expect(screen.queryByText(/Save unconfirmed/)).toBeNull();
  });

  it('rechecks an uncertain save and retries only after a second click with the original key', async () => {
    await open();
    api.fetch.mockResolvedValueOnce(proposalResponse()).mockResolvedValueOnce(receipt());
    send();
    const apply = await screen.findByRole('button', { name: 'Apply to draft' });
    api.publishCandidate.mockRejectedValueOnce(new Error('Connection lost'));
    api.read.mockRejectedValueOnce(new Error('Offline'));
    api.fetch.mockResolvedValueOnce(receipt());
    fireEvent.click(apply);
    const retry = await screen.findByRole('button', { name: 'Retry same save' });
    expect(screen.getByRole('alert')).toHaveTextContent('Save unconfirmed');
    expect(screen.queryByRole('region', { name: 'Saved change' })).toBeNull();
    expect(api.publishCandidate).toHaveBeenCalledOnce();
    api.publishCandidate.mockResolvedValueOnce({
      kind: 'reused',
      workspaceRevision: 9,
      compositionRevision: 3,
      action: saved,
    });
    fireEvent.click(retry);
    await screen.findByRole('region', { name: 'Saved change' });
    expect(api.publishCandidate).toHaveBeenCalledTimes(2);
    expect(api.publishCandidate.mock.calls[0]).toEqual(api.publishCandidate.mock.calls[1]);
  });

  it('shows a definitive permission refusal without offering a duplicate save', async () => {
    await open();
    api.fetch.mockResolvedValueOnce(proposalResponse()).mockResolvedValueOnce(receipt());
    send();
    const apply = await screen.findByRole('button', { name: 'Apply to draft' });
    api.publishCandidate.mockRejectedValueOnce(
      new T3xApiError('FORBIDDEN', 'Edit access removed', 403)
    );
    fireEvent.click(apply);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Draft not saved. Edit access removed'
    );
    expect(screen.getByText('FORBIDDEN')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Apply to draft' })).toBeNull();
    expect(screen.queryByText('Saved')).toBeNull();
    expect(api.publishCandidate).toHaveBeenCalledOnce();
  });

  it('offers a read-only diff with no save button in either location', async () => {
    await open();
    api.previewCandidate.mockResolvedValue({ ...preview, canApply: false });
    api.fetch.mockResolvedValueOnce(proposalResponse()).mockResolvedValueOnce(receipt());
    send();
    fireEvent.click(await screen.findByRole('button', { name: 'View diff' }));
    const panel = within(screen.getByRole('tabpanel'));
    expect(panel.getByText(/Read only/)).toBeVisible();
    expect(panel.getByText('90')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Apply to draft' })).toBeNull();
    expect(api.publishCandidate).not.toHaveBeenCalled();
  });

  it('shows no change in the panel and chat without inventing a saved action', async () => {
    await open();
    api.fetch.mockResolvedValueOnce(proposalResponse()).mockResolvedValueOnce(receipt());
    api.publishCandidate.mockResolvedValue({
      kind: 'no_change',
      workspaceRevision: 8,
      compositionRevision: 2,
    });
    send();
    fireEvent.click(await screen.findByRole('button', { name: 'View diff' }));
    const panel = within(screen.getByRole('tabpanel'));
    fireEvent.click(panel.getByRole('button', { name: 'Apply to draft' }));
    expect(await panel.findByText('Already up to date. No action was added.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Apply to draft' })).toBeNull();
    expect(screen.queryByText('Saved')).toBeNull();
    expect(api.publishCandidate).toHaveBeenCalledOnce();
  });

  it('ignores an old proposal read after switching to a new conversation', async () => {
    await open();
    let respond!: (value: unknown) => void;
    api.previewCandidate.mockReturnValueOnce(
      new Promise((resolve) => {
        respond = resolve;
      })
    );
    api.fetch.mockResolvedValueOnce(proposalResponse()).mockResolvedValueOnce(receipt());
    send();
    await waitFor(() => expect(api.previewCandidate).toHaveBeenCalledOnce());
    click('Open conversations');
    click('New chat');
    type('In the second chat');
    await act(async () => respond(preview));
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('In the second chat');
    expect(screen.queryByRole('button', { name: 'Apply to draft' })).toBeNull();
    expect(api.publishCandidate).not.toHaveBeenCalled();
  });

  it.each([
    { version: 9 },
    { workspaceId: 'other' },
    { contentEpoch: 'old' },
    { baseDigest: 'older' },
    { refHead: 'another' },
  ])('keeps text and fails closed for an incompatible subject %o', async (extra) => {
    await open();
    api.fetch.mockResolvedValueOnce(
      turn(
        'Recorded text.',
        { kind: 'display', format: 'preview', target: { kind: 'field', path: 'network/timeout' } },
        [],
        extra
      )
    );
    send();
    expect(await screen.findByText('Recorded text.')).toBeVisible();
    expect(await screen.findByText(/unavailable for the selected version/)).toBeVisible();
    expect(screen.queryByRole('region', { name: 'network/timeout' })).toBeNull();
    expect(api.previewCandidate).not.toHaveBeenCalled();
  });

  it('never treats model prose, unknown controls or missing operations as proof of a save', async () => {
    await open();
    for (const block of [proposal, { kind: 'run', html: '<button>Submit</button>' }]) {
      api.fetch.mockResolvedValueOnce(turn('Saved to draft.', block));
      send();
      await waitFor(() =>
        expect(screen.getAllByText(/unavailable for the selected version/)).toHaveLength(
          api.save.mock.calls.length
        )
      );
    }
    expect(screen.queryByRole('region', { name: 'Saved change' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Submit' })).toBeNull();
    expect(api.previewCandidate).not.toHaveBeenCalled();
    expect(api.publishCandidate).not.toHaveBeenCalled();
  });

  it('follows the saved Draft in one Changes tab and marks the earlier message stale', async () => {
    await open();
    api.fetch.mockResolvedValueOnce(
      turn('Compare these versions.', {
        kind: 'display',
        format: 'tool',
        target: { kind: 'changes' },
      })
    );
    send();
    fireEvent.click(await screen.findByRole('button', { name: 'Changes' }));
    expect(screen.getByRole('tab', { name: 'Changes' })).toHaveAttribute('aria-selected', 'true');
    api.fetch.mockResolvedValueOnce(proposalResponse()).mockResolvedValueOnce(receipt());
    send('Set it to 90');
    const apply = await screen.findByRole('button', { name: 'Apply to draft' });
    api.publishCandidate.mockResolvedValueOnce({
      kind: 'published',
      workspaceRevision: 9,
      compositionRevision: 3,
      action: saved,
    });
    api.read.mockResolvedValueOnce({
      ...view,
      workspaceRevision: 9,
      compositionRevision: 3,
      current: { network: { timeout: 90 } },
      netDiff: [{ ...changes[0], after: 90 }],
    });
    fireEvent.click(apply);
    await screen.findByText(/unavailable for the selected version/);
    expect(screen.getByRole('tabpanel', { name: 'Changes' })).toHaveTextContent('90');
    expect(screen.getAllByRole('tab')).toHaveLength(1);
  });

  it('gives each fixed review its own tab even when the current Draft has another review', async () => {
    await open();
    api.fetch.mockResolvedValueOnce(
      turn(
        '[Earlier](#workspace-review=S1) [Later](#workspace-review=S2) [Again](#workspace-review=S1)'
      )
    );
    send();
    await screen.findByRole('button', { name: 'Earlier' });
    // Snapshot reads are deliberately offline. No failed read may substitute the live review.
    api.fetch.mockImplementation(() => Promise.reject(new Error('Review offline')));
    click('Earlier');
    click('Later');
    click('Again');
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    expect(screen.getByRole('tab', { name: 'Review · S1' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(screen.getByRole('tab', { name: 'Review · S2' })).toHaveAttribute(
      'aria-selected',
      'false'
    );
    // Refresh is disabled while the read is running, and the read must fail first.
    await waitFor(() =>
      expect(
        within(screen.getByRole('tabpanel')).getByRole('button', { name: 'Refresh' })
      ).toBeEnabled()
    );
    expect(api.publishCandidate).not.toHaveBeenCalled();
  });
});
