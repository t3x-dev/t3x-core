// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { dump, JSON_SCHEMA } from 'js-yaml';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectStateTab } from '@/components/project/ProjectStateTab';
import { RepositoryAddressContext } from '@/components/project/RepositoryRouteContext';
import { PRD_CORE_ARTIFACT, PRD_MODULE_ARTIFACTS } from '@/data/schemaModules';
import type { YSchemaValidationSummary } from '@/domain/project/yschemaValidation';
import type { CommittedSchemaState } from '@/hooks/commits/useCommittedSchema';
import { useCanvasStore } from '@/store/canvasStore';
import type { ProjectSummary } from '@/store/projectStore';
import type { ApiCommit, SkillArtifact } from '@/types/api';
import type { SchemaArtifactPreview } from '@/types/schemaModules';
import type { WorkspaceCandidate } from '@/types/workspaces';

const hookMocks = vi.hoisted(() => ({
  branchHeads: {} as Record<string, string | null>,
  branchesLoading: false,
  awaitingStateHead: false,
  isStateHeadCurrent: vi.fn(),
  branchesError: null as string | null,
  nativeView: null as unknown,
  commitChanges: {
    loading: false,
    data: { source: 'authoring', actions: [], nextBeforeSequence: null },
  } as unknown,
  committedSchema: { loading: false, snapshot: null, retry: vi.fn() } as CommittedSchemaState,
  createBranch: vi.fn(),
  fetchStateExport: vi.fn(),
  downloadStateExport: vi.fn(),
  loadCanvas: vi.fn(),
  loadCommit: vi.fn(),
  loadCommits: vi.fn(),
  loadOperations: vi.fn(),
  projectWorkspaces: [] as WorkspaceCandidate[],
  refreshBranches: vi.fn(),
  refreshWorkspaces: vi.fn(),
  saveDraft: vi.fn(),
  schemaArtifacts: [] as SchemaArtifactPreview[],
  skillArtifact: null as SkillArtifact | null,
}));

vi.mock('@/infrastructure/stateExport', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/infrastructure/stateExport')>()),
  fetchStateExport: hookMocks.fetchStateExport,
  downloadStateExport: hookMocks.downloadStateExport,
}));

vi.mock('@/hooks/commits/useCommittedSchema', () => ({
  useCommittedSchema: () => hookMocks.committedSchema,
}));

vi.mock('@/hooks/workspaces/useCommitTransitionView', () => ({
  useCommitTransitionView: () => ({ view: hookMocks.nativeView, loading: false, error: null }),
}));

vi.mock('@/hooks/workspaces/useWorkspaceCommitChanges', () => ({
  useWorkspaceCommitChanges: () => hookMocks.commitChanges,
}));

vi.mock('@/components/project/StateOverviewView', () => ({
  StateOverviewView: ({
    commitDigest,
    reader,
    schemaHref,
    modifiedTimes,
    onViewStructure,
    historyHref,
    workspaceHref,
    commit,
  }: {
    commitDigest: string | null;
    reader?: (expanded: boolean, expand: () => void) => import('react').ReactNode;
    schemaHref?: string;
    modifiedTimes?: ReadonlyMap<string, string>;
    onViewStructure?: (path: string) => void;
    historyHref?: string;
    workspaceHref?: string;
    commit?: ApiCommit | null;
  }) =>
    commitDigest === null ? (
      <section aria-label="Overview">
        No commits yet
        {workspaceHref ? <a href={workspaceHref}>Open Workspace</a> : null}
      </section>
    ) : (
      <section aria-label="Overview">
        {schemaHref ? <a href={schemaHref}>View schemas</a> : null}
        <button type="button" onClick={() => onViewStructure?.('prd/summary')}>
          Open summary in Structure
        </button>
        {modifiedTimes?.get('prd/summary')}
        {modifiedTimes?.get('prd/requirements')}
        {commit?.hash === commitDigest ? (
          <a href={`${historyHref}&commit=${encodeURIComponent(commit.hash)}`}>{commit.message}</a>
        ) : null}
        {reader ? reader(true, () => {}) : 'Structured reader'}
      </section>
    ),
}));

vi.mock('@/components/canvas', () => ({
  CanvasWorkspace: ({
    embedded,
    focusedBranch,
    focusedCommitHash,
    projectName,
    stateHref,
  }: {
    embedded?: boolean;
    focusedBranch?: string;
    focusedCommitHash?: string;
    projectName: string;
    stateHref?: string;
  }) => (
    <div
      data-embedded={String(embedded)}
      data-focused-branch={focusedBranch}
      data-focused-commit={focusedCommitHash}
      data-testid="state-canvas-workspace"
    >
      {projectName}
      {stateHref ? <a href={stateHref}>Back to State</a> : null}
    </div>
  ),
}));

const navigationMocks = vi.hoisted(() => ({
  pathname: '/t3x-dev/test-project',
  router: { push: vi.fn(), replace: vi.fn() },
  search: '',
}));

vi.mock('next/navigation', () => ({
  usePathname: () => navigationMocks.pathname,
  useRouter: () => navigationMocks.router,
  useSearchParams: () => new URLSearchParams(navigationMocks.search),
}));

vi.mock('@/hooks/shared/useBranches', () => ({
  useBranches: () => ({
    branchHeads: hookMocks.branchHeads,
    branches: ['main', 'feature/prd-audience'],
    create: hookMocks.createBranch,
    loading: hookMocks.branchesLoading,
    awaitingStateHead: hookMocks.awaitingStateHead,
    isStateHeadCurrent: hookMocks.isStateHeadCurrent,
    error: hookMocks.branchesError,
    refresh: hookMocks.refreshBranches,
  }),
}));

vi.mock('@/hooks/commits/useCommitByHash', () => ({
  useCommitByHash: () => ({ loadCommit: hookMocks.loadCommit }),
}));

vi.mock('@/hooks/workspaces/useProjectWorkspaces', () => ({
  useProjectWorkspaces: () => ({
    error: null,
    loading: false,
    refresh: hookMocks.refreshWorkspaces,
    workspaces: hookMocks.projectWorkspaces,
  }),
}));

vi.mock('@/hooks/workspaces/useWorkspaceFlow', () => ({
  useWorkspaceFlow: () => ({ saveDraft: hookMocks.saveDraft }),
}));

vi.mock('@/hooks/commits/useCommitsList', () => ({
  useCommitsList: () => ({ loadCommits: hookMocks.loadCommits }),
}));

vi.mock('@/hooks/commits/useCommitByHash', () => ({
  useCommitByHash: () => ({ loadCommit: hookMocks.loadCommit }),
}));

vi.mock('@/hooks/commits/useCommitOperations', () => ({
  useCommitOperations: () => ({ loadOperations: hookMocks.loadOperations }),
}));

vi.mock('@/hooks/canvas/useCanvasNodeActions', () => ({
  useCanvasNodeActions: () => ({ load: hookMocks.loadCanvas }),
}));

vi.mock('@/hooks/projects/useSkillArtifact', () => ({
  useSkillArtifact: () => ({
    artifact: hookMocks.skillArtifact,
    error: null,
    loading: false,
  }),
}));

vi.mock('@/hooks/schemas/useSchemaArtifactRegistry', () => ({
  useSchemaArtifactRegistry: () => ({
    artifacts: hookMocks.schemaArtifacts,
    error: undefined,
    pending: false,
  }),
}));

const PRD_COMMIT: ApiCommit = {
  author: { type: 'agent', name: 'T3X' },
  branch: 'main',
  committed_at: '2026-07-09T08:00:00.000Z',
  content: {
    trees: [
      {
        key: 'prd',
        slots: { title: 'PRD audience handoff' },
        children: [
          {
            key: 'summary',
            slots: {
              problem: 'You: i need food and drink',
              audience: '',
              outcome: 'Office workers',
            },
            children: [],
          },
          {
            key: 'requirements',
            slots: {},
            children: [
              {
                key: '0',
                slots: {
                  title: 'Find food and drinks',
                  priority: 'P1',
                  acceptance: 'Users can quickly find satisfying options',
                },
                children: [],
              },
            ],
          },
          {
            key: 'metadata',
            slots: { version: '1.0.0', source: 'source_chat:conv_d4d239f3' },
            children: [],
          },
          {
            key: 'rollout_plan',
            slots: {},
            children: [
              {
                key: 'phase_1',
                slots: {
                  audience: 'Internal accounts',
                  exposure: '1 percent',
                  gateway: 'Primary gateway',
                  owner: 'Checkout platform',
                  rollback: 'Kill switch',
                  success_gate: 'No duplicate orders',
                  verification_window: 'Seventh rollout field remains visible',
                },
                children: [],
              },
            ],
          },
        ],
      },
    ],
    relations: [],
  },
  hash: `sha256:cb5813f30e0e6a525${'0'.repeat(47)}`,
  message: 'PRD audience handoff committed',
  parents: ['sha256:base-prd'],
  project_id: 'proj_test',
  provenance: { method: 'workspace' },
  schema: 't3x/commit/v2',
  sources: [{ type: 'conversation', id: 'conv_d4d239f3' }],
  yops_log_ids: ['op_1', 'op_2', 'op_3'],
};

const MUST_CONDITION_KEYS = [
  'for_every_relevant_case_must_define_degradation_path',
  'for_every_relevant_case_must_define_retry_eligibility',
  'for_every_relevant_case_must_define_responsible_service',
  'for_every_relevant_case_must_define_operational_response',
  'cases_not_resolvable_automatically_need_manual_handling_path',
  'for_every_relevant_case_must_define_expected_system_behavior',
  'cases_not_resolvable_automatically_need_operational_runbook_link_or_reference',
] as const;

const MUST_CONDITIONS_COMMIT: ApiCommit = {
  ...PRD_COMMIT,
  content: {
    ...PRD_COMMIT.content,
    trees: [
      {
        ...PRD_COMMIT.content.trees[0]!,
        slots: {
          ...PRD_COMMIT.content.trees[0]!.slots,
          ...Object.fromEntries(MUST_CONDITION_KEYS.map((key) => [key, true])),
        },
      },
    ],
  },
  hash: 'sha256:must-conditions',
  message: 'PRD must conditions committed',
};

const DENSE_RULE_KEYS = [
  'delivery_must_be_incremental',
  'cannot_replace_payment_gateway',
  'must_fit_existing_architecture',
  'cannot_rewrite_entire_order_platform',
] as const;

const DENSE_RULES_COMMIT: ApiCommit = {
  ...PRD_COMMIT,
  content: {
    ...PRD_COMMIT.content,
    trees: [
      {
        ...PRD_COMMIT.content.trees[0]!,
        children: [
          ...PRD_COMMIT.content.trees[0]!.children,
          {
            key: 'constraints',
            slots: Object.fromEntries(DENSE_RULE_KEYS.map((key) => [key, true])),
            children: [],
          },
          {
            key: 'retry_eligibility',
            slots: {
              retry_action_visibility_rule: 'Only show retry after an eligible backend decision.',
              ...Object.fromEntries(DENSE_RULE_KEYS.map((key) => [`retry_${key}`, true] as const)),
            },
            children: [],
          },
        ],
      },
    ],
  },
  hash: 'sha256:dense-rules',
  message: 'Dense rule groups committed',
};

const PARENT_COMMIT: ApiCommit = {
  ...PRD_COMMIT,
  committed_at: '2026-07-08T08:00:00.000Z',
  content: {
    ...PRD_COMMIT.content,
    trees: [
      {
        key: 'prd',
        slots: { title: 'PRD audience handoff' },
        children: [
          {
            key: 'summary',
            slots: {
              problem: 'Users need food and drink',
              audience: '',
              outcome: 'Find a meal',
            },
            children: [],
          },
          ...PRD_COMMIT.content.trees[0]!.children.slice(1),
        ],
      },
    ],
  },
  hash: PRD_COMMIT.parents[0]!,
  message: 'Parent PRD state',
  parents: [],
};

const VALIDATION: YSchemaValidationSummary = {
  checkedAt: '2026-07-09T08:01:00.000Z',
  commitHash: PRD_COMMIT.hash,
  errorCount: 0,
  fixCount: 0,
  gapCount: 1,
  gaps: [
    {
      code: 'REQUIRED_SLOT_MISSING',
      label: 'Missing required field',
      message: 'audience is required.',
      path: 'prd.summary.audience',
    },
  ],
  ready: false,
  runId: 'ysvr_1',
  schemaName: 't3x/prd',
  status: 'failed',
  valid: true,
};

const PROMPT_COMMIT: ApiCommit = {
  ...PRD_COMMIT,
  content: {
    relations: [
      { from: 'messages/system_policy', to: 'messages/user_task', type: 'precedes' },
      { from: 'messages/user_task', to: 'variables/user_request', type: 'uses_variable' },
    ],
    trees: [
      {
        children: [],
        key: 'manifest',
        slots: {
          name: 'extract-requirements',
          summary: 'Extract source-backed requirements.',
        },
      },
      {
        children: [],
        key: 'contract',
        slots: {
          goal: 'Produce grounded requirements.',
          inputs: ['Request'],
          non_goals: ['Invent facts'],
          outputs: ['JSON'],
          truth_policy: 'evidence_only',
        },
      },
      {
        children: [
          {
            children: [],
            key: 'user_request',
            slots: {
              description: 'Request to extract.',
              on_missing: 'ask_user',
              required: true,
              source: 'user',
              value_type: 'string',
            },
          },
        ],
        key: 'variables',
        slots: {},
      },
      {
        children: [
          {
            children: [],
            key: 'user_task',
            slots: {
              on_missing_variable: 'report_and_stop',
              optional: false,
              purpose: 'Provide request.',
              role: 'user',
              sequence: 2,
              template: '{{user_request}}',
            },
          },
          {
            children: [],
            key: 'system_policy',
            slots: {
              on_missing_variable: 'report_and_stop',
              optional: false,
              purpose: 'Set policy.',
              role: 'system',
              sequence: 1,
              template: 'Use source evidence only.',
            },
          },
        ],
        key: 'messages',
        slots: {},
      },
      {
        children: [],
        key: 'runtime',
        slots: {
          mode: 'chat',
          response_format: 'json',
          streaming: false,
          tool_policy: 'none',
        },
      },
      {
        children: [],
        key: 'output',
        slots: { format: 'json', on_parse_failure: 'report_and_stop', strict: true },
      },
      {
        children: [
          {
            children: [],
            key: 'compile_templates',
            slots: { blocking: true, kind: 'template_compile', run_when: 'pre_compile' },
          },
        ],
        key: 'checks',
        slots: {},
      },
    ],
  },
  hash: 'sha256:prompt',
  message: 'Add extract requirements Prompt',
  parents: [],
  provenance: { method: 'workspace', schema_ref: { name: 't3x/prompt', version: 'v1' } },
  sources: [{ id: 'conv_prompt', title: 'Prompt brief', type: 'conversation' }],
  yops_log_ids: ['op_prompt'],
};

const PROMPT_VALIDATION: YSchemaValidationSummary = {
  checkedAt: '2026-07-30T08:01:00.000Z',
  commitHash: PROMPT_COMMIT.hash,
  errorCount: 1,
  fixCount: 0,
  gapCount: 0,
  gaps: [],
  issues: [
    {
      code: 'INVALID_TYPE',
      label: 'Invalid type',
      message: 'Template must be a string.',
      path: 'messages.system_policy.template',
    },
  ],
  ready: false,
  runId: 'ysvr_prompt',
  schemaName: 't3x/prompt',
  status: 'failed',
  valid: false,
};

function setupHookMocks() {
  hookMocks.committedSchema = { loading: false, snapshot: null, retry: vi.fn() };
  hookMocks.branchHeads = {};
  hookMocks.branchesLoading = false;
  hookMocks.awaitingStateHead = false;
  hookMocks.isStateHeadCurrent.mockReturnValue(true);
  hookMocks.branchesError = null;
  hookMocks.loadCommit.mockResolvedValue(PRD_COMMIT);
  hookMocks.createBranch.mockResolvedValue({
    branch_id: 'branch_feature_checkout_retry',
    created_at: '2026-07-09T08:02:00.000Z',
    head_commit_hash: PRD_COMMIT.hash,
    is_current: false,
    name: 'feature/checkout-retry',
    parent_branch: 'main',
    updated_at: '2026-07-09T08:02:00.000Z',
  });
  hookMocks.saveDraft.mockResolvedValue({ workspace: {} });
  hookMocks.loadCommit.mockResolvedValue(PARENT_COMMIT);
  hookMocks.loadCommits.mockResolvedValue([PRD_COMMIT]);
  hookMocks.loadOperations.mockResolvedValue({
    commit_hash: PRD_COMMIT.hash,
    operations: [
      {
        created_at: '2026-07-09T08:00:00.000Z',
        id: 'op_1',
        model: null,
        source: 'source_chat',
        turn_hash: 'turn_1',
        yops: [
          { set: { path: 'prd.summary.problem', value: 'You: i need food and drink' } },
          { set: { path: 'prd.summary.outcome', value: 'Office workers' } },
          {
            populate: {
              path: 'prd.requirements.0',
              values: {
                title: 'Find food and drinks',
                priority: 'P1',
                acceptance: 'Users can quickly find satisfying options',
              },
            },
          },
        ],
      },
    ],
  });
}

function renderStateTab(
  validation: YSchemaValidationSummary | null = VALIDATION,
  projectDescription?: string
) {
  const element = () => (
    <ProjectStateTab
      initialView="structure"
      canEditRepository
      projectId="proj_test"
      projectName="Test Project"
      projectDescription={projectDescription}
      validation={validation}
    />
  );
  const result = render(element());
  return {
    ...result,
    updateSearch(search: string) {
      navigationMocks.search = search;
      result.rerender(element());
    },
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

describe('ProjectStateTab', () => {
  it('does not take focus back from the toolbar when a linked field is revealed late', async () => {
    const frames = new Map<number, FrameRequestCallback>();
    let serial = 0;
    const request = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      frames.set(++serial, cb);
      return serial;
    });
    const cancel = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      frames.delete(id);
    });
    try {
      hookMocks.loadCommits.mockResolvedValue([{ ...PRD_COMMIT, address_number: '23' }]);
      navigationMocks.search = 'view=structure&field=prd%2Fsummary';
      render(
        <ProjectStateTab
          projectId="proj_test"
          repositoryPath="/t3x-dev/test-project"
          projectName="Test Project"
          canEditRepository={false}
        />
      );
      const trigger = await screen.findByRole('button', { name: 'Version actions' });
      await waitFor(() =>
        expect(screen.getByRole('table').querySelector('tr[aria-selected=true]')).toHaveTextContent(
          'summary'
        )
      );
      act(() => trigger.focus());
      expect(trigger).toHaveFocus();
      const queued = [...frames.values()];
      expect(queued.length).toBeGreaterThan(0);
      frames.clear();
      act(() => {
        for (const tick of queued) tick(performance.now());
      });
      expect(trigger).toHaveFocus();
    } finally {
      request.mockRestore();
      cancel.mockRestore();
    }
  });

  it('shares the resolved version with readers without publishing it or leaking navigation state', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    try {
      const commit = { ...PRD_COMMIT, address_number: '23' };
      hookMocks.loadCommits.mockResolvedValue([commit]);
      navigationMocks.search =
        'view=structure&field=prd%2Fsummary&returnTo=%2Fteam%2Fprivate&token=private';
      render(
        <ProjectStateTab
          projectId="proj_test"
          repositoryPath="/t3x-dev/test-project"
          projectName="Test Project"
          canEditRepository={false}
        />
      );
      fireEvent.click(await screen.findByRole('button', { name: 'Version actions' }));
      const menu = within(screen.getByRole('dialog', { name: 'Version actions' }));
      expect(menu.getByText(/Recipients need repository access/)).toBeVisible();
      fireEvent.click(menu.getByRole('button', { name: 'Copy version link' }));
      expect(await menu.findByText('Version link copied.')).toBeVisible();
      expect(writeText).toHaveBeenCalledWith(
        `${window.location.origin}/t3x-dev/test-project/commits/23?view=structure`
      );
      expect(screen.queryByRole('button', { name: 'Publish Content' })).toBeNull();
      expect(hookMocks.fetchStateExport).not.toHaveBeenCalled();
    } finally {
      if (original) Object.defineProperty(navigator, 'clipboard', original);
      else Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it('shares the inspected historical number even when the branch is ahead', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    try {
      hookMocks.branchHeads = { main: PRD_COMMIT.hash };
      navigationMocks.search = 'view=code';
      navigationMocks.pathname = '/team/repo/commits/7';
      render(
        <ProjectStateTab
          projectId="proj_test"
          projectName="Test Project"
          repositoryPath="/team/repo"
          commitAddress={{ id: PARENT_COMMIT.hash, number: '7' }}
        />
      );
      fireEvent.click(await screen.findByRole('button', { name: 'Version actions' }));
      fireEvent.click(screen.getByRole('button', { name: 'Copy version link' }));
      expect(await screen.findByText('Version link copied.')).toBeVisible();
      expect(writeText).toHaveBeenCalledWith(
        `${window.location.origin}/team/repo/commits/7?view=code`
      );
    } finally {
      if (original) Object.defineProperty(navigator, 'clipboard', original);
      else Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it.each([
    'yaml',
    'json',
  ] as const)('exports the inspected historical State as %s irrespective of the tree filter', async (format) => {
    const historical = { ...PARENT_COMMIT, hash: `sha256:${'d'.repeat(64)}` };
    hookMocks.branchHeads = { main: PRD_COMMIT.hash };
    hookMocks.loadCommit.mockResolvedValue(historical);
    const artifact = { format, content: 'complete response' };
    hookMocks.fetchStateExport.mockResolvedValue(artifact);
    navigationMocks.search = new URLSearchParams({
      view: 'structure',
      commit: historical.hash,
    }).toString();
    renderStateTab();
    const field = await screen.findByRole('textbox', { name: 'Find a field or value' });
    fireEvent.change(field, { target: { value: 'no fields matching' } });
    expect(screen.getByText('No matching fields.')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Version actions' }));
    fireEvent.click(screen.getByRole('button', { name: 'Export full State' }));
    expect(screen.getByRole('dialog', { name: 'Export State' })).toHaveTextContent(historical.hash);
    fireEvent.click(screen.getByRole('radio', { name: format.toUpperCase() }));
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    await screen.findByText('Download started.');
    expect(hookMocks.fetchStateExport).toHaveBeenCalledWith(
      'proj_test',
      historical.hash,
      format,
      expect.any(AbortSignal)
    );
    expect(hookMocks.downloadStateExport).toHaveBeenCalledWith(artifact);
  });

  it('opens the inspected share card in Workspace and still restores legacy preview links', async () => {
    const commit = { ...PRD_COMMIT, hash: `sha256:${'a'.repeat(64)}`, parents: [] };
    hookMocks.branchHeads = { main: commit.hash };
    hookMocks.loadCommit.mockResolvedValue(commit);
    hookMocks.fetchStateExport.mockResolvedValue({
      content: JSON.stringify({
        domain: 't3x.dev/semantic-content',
        version: 1,
        content: commit.content,
      }),
    });
    hookMocks.committedSchema = {
      loading: false,
      retry: vi.fn(),
      snapshot: {
        status: 'bound',
        schemaHash: `sha256:${'b'.repeat(64)}`,
        bindings: [
          { schemaName: 'Care Checklist', canonicalName: 't3x/care-checklist', version: '1.0.0' },
        ],
        definition: {},
      },
    };
    navigationMocks.search = 'view=structure';
    const { updateSearch } = renderStateTab(null, 'The project description.');

    const structure = await screen.findByRole('region', { name: 'State structure' });
    const row = within(structure).getByText('problem').closest('tr')!;
    fireEvent.click(row);
    expect(within(structure).queryByRole('button', { name: 'View share card' })).toBeNull();
    const trigger = screen.getByRole('button', { name: 'Version actions' });
    fireEvent.click(trigger);
    const card = await screen.findByRole('link', { name: 'Open share card' });
    const destination = new URL(card.getAttribute('href')!, location.origin);
    expect(destination.searchParams.get('tab')).toBe('workspace-shell');
    expect(destination.searchParams.get('tool')).toBe('share');
    expect(destination.searchParams.get('fromCommit')).toBe(commit.hash);
    fireEvent.keyDown(card, { key: 'Escape' });
    const previewQuery = new URLSearchParams({
      view: 'structure',
      artifact: commit.hash,
    }).toString();
    const previewHref = `${navigationMocks.pathname}?${previewQuery}`;
    updateSearch(previewQuery);
    const dialog = screen.getByRole('dialog', { name: 'Share card' });
    const summary = await within(dialog).findByRole('region', { name: 'Content summary' });
    const header = dialog.querySelector('article header') as HTMLElement;
    expect(within(header).getByRole('heading', { name: 'Test Project' })).toBeVisible();
    expect(within(header).getByText('The project description.')).toBeVisible();
    expect(within(header).getByText('Content', { exact: true })).toBeVisible();
    const schemaLabel = within(dialog).getByText('Care Checklist@1.0.0');
    expect(schemaLabel).not.toBeVisible();
    fireEvent.click(within(dialog).getByText('Version details · 1 Schema'));
    expect(schemaLabel).toBeVisible();
    expect(within(dialog).getByText(commit.hash)).toBeVisible();
    expect(within(summary).getByText('You: i need food and drink')).toBeVisible();
    expect(summary).not.toHaveTextContent('t3x.dev/semantic-content');
    expect(hookMocks.fetchStateExport).toHaveBeenCalledWith(
      'proj_test',
      commit.hash,
      'yaml',
      expect.any(AbortSignal)
    );
    expect(hookMocks.loadCommit).toHaveBeenCalledTimes(1);
    fireEvent.click(within(dialog).getByText('Full data (YAML)'));
    expect(within(dialog).getByText(/"domain":"t3x.dev\/semantic-content"/)).toBeVisible();
    const historyState = vi
      .spyOn(window.history, 'state', 'get')
      .mockReturnValueOnce({ t3xStateArtifact: previewHref });
    const back = vi.spyOn(window.history, 'back').mockImplementationOnce(() => {});
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close share card' }));
    expect(back).toHaveBeenCalledOnce();
    back.mockRestore();
    historyState.mockRestore();
    updateSearch('view=structure');
    expect(screen.queryByRole('dialog', { name: 'Share card' })).toBeNull();
    expect(row).toHaveAttribute('aria-selected', 'true');
    expect(navigationMocks.router.replace).not.toHaveBeenCalled();
  });

  it('expands long values and keeps the summary limit distinct from full data', async () => {
    const commit = { ...PRD_COMMIT, hash: `sha256:${'c'.repeat(64)}`, parents: [] };
    const longValue = 'A long reading note. '.repeat(30);
    const yaml = JSON.stringify({
      note: longValue,
      tasks: Array.from({ length: 20 }, (_, index) => ({ title: `Task ${index}`, done: false })),
    });
    hookMocks.loadCommit.mockResolvedValue(commit);
    hookMocks.fetchStateExport.mockResolvedValue({ content: yaml });
    navigationMocks.search = new URLSearchParams({
      view: 'structure',
      artifact: commit.hash,
    }).toString();
    renderStateTab();

    const dialog = await screen.findByRole('dialog', { name: 'Share card' });
    const summary = await within(dialog).findByRole('region', { name: 'Content summary' });
    expect(within(summary).getByText('First 16 fields')).toBeVisible();
    const fullNote = within(summary).getByText(longValue.trim());
    expect(fullNote).not.toBeVisible();
    fireEvent.click(within(summary).getByText('Show more'));
    expect(fullNote).toBeVisible();
    expect(fullNote.textContent).toBe(longValue);
    expect(within(summary).queryByText('Task 19')).toBeNull();
    fireEvent.click(within(dialog).getByText('Full data (YAML)'));
    expect(dialog.querySelector('pre code')?.textContent).toBe(yaml);
  });

  it('keeps the full YAML and export available when the 110-level summary fails', async () => {
    let payload: ApiCommit['content']['trees'][number]['slots'][string] = 'present';
    for (let depth = 0; depth < 110; depth++) payload = { next: payload };
    const content: ApiCommit['content'] = {
      trees: [
        { key: 'root', slots: { payload }, children: [] },
        { key: 'target', slots: { value: false }, children: [] },
      ],
      relations: [{ from: 'root', to: 'target', type: 'references' }],
    };
    const commit = { ...PRD_COMMIT, hash: `sha256:${'d'.repeat(64)}`, parents: [], content };
    const yaml = dump(
      { domain: 't3x.dev/semantic-content', version: 1, content },
      { schema: JSON_SCHEMA, noRefs: true }
    );
    hookMocks.loadCommit.mockResolvedValue(commit);
    hookMocks.fetchStateExport.mockResolvedValue({ content: yaml });
    navigationMocks.search = new URLSearchParams({
      view: 'structure',
      artifact: commit.hash,
    }).toString();
    renderStateTab();

    const dialog = await screen.findByRole('dialog', { name: 'Share card' });
    expect(await within(dialog).findByText(/Content summary is unavailable/)).toBeVisible();
    expect(dialog.querySelector('.t3x-artifact-description')).toBeNull();
    expect(dialog.querySelector('.t3x-artifact-tag-schema')).toBeNull();
    expect(
      within(dialog).getByRole('button', { name: 'Download card', exact: true })
    ).toBeEnabled();
    fireEvent.click(within(dialog).getByText('Full data (YAML)'));
    const rawYaml = within(dialog).getByText(/next: present/);
    expect(rawYaml).toBeVisible();
    expect(rawYaml.textContent).toBe(yaml);
  });

  it('pins the Commit from a direct preview address and stays on that version after close', async () => {
    const historical = { ...PRD_COMMIT, hash: 'historical-commit', parents: [] };
    hookMocks.branchHeads = { main: PRD_COMMIT.hash };
    hookMocks.loadCommit.mockResolvedValue(historical);
    navigationMocks.search = new URLSearchParams({
      view: 'code',
      artifact: historical.hash,
    }).toString();
    renderStateTab();

    const dialog = await screen.findByRole('dialog', { name: 'Share card' });
    expect(hookMocks.loadCommit).toHaveBeenCalledExactlyOnceWith(historical.hash, 'proj_test');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close share card' }));
    expect(navigationMocks.router.replace).toHaveBeenCalledWith(
      `${navigationMocks.pathname}?view=code&commit=${historical.hash}`,
      { scroll: false }
    );
  });

  it('opens a fixed-version share link and removes its preview flag when closed', async () => {
    const legacy = { ...PRD_COMMIT, hash: 'legacy-commit', parents: [] };
    hookMocks.loadCommit.mockResolvedValue(legacy);
    const query = new URLSearchParams({ view: 'structure', commit: legacy.hash });
    navigationMocks.search = `${query}&artifact=1`;
    renderStateTab();

    const dialog = await screen.findByRole('dialog', { name: 'Share card' });
    expect(await within(dialog).findByText('Structure data (YAML)')).toBeVisible();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close share card' }));
    expect(navigationMocks.router.replace).toHaveBeenCalledWith(
      `${navigationMocks.pathname}?${query}`,
      { scroll: false }
    );
  });

  it('shows the pointed State before slow change evidence and starts evidence requests in parallel', async () => {
    const operations = deferred<{ commit_hash: string; operations: [] }>();
    const parent = deferred<ApiCommit>();
    hookMocks.branchHeads = { main: PRD_COMMIT.hash };
    hookMocks.loadCommit.mockImplementation((hash: string) =>
      hash === PRD_COMMIT.hash ? Promise.resolve(PRD_COMMIT) : parent.promise
    );
    hookMocks.loadOperations.mockReturnValue(operations.promise);
    renderStateTab();

    const body = await screen.findByRole('region', { name: 'State structure' });
    expect(within(body).getByText('problem')).toBeVisible();
    expect(screen.queryByText('Loading state')).not.toBeInTheDocument();
    expect(screen.getByText('Loading change details…')).toBeVisible();
    expect(hookMocks.loadCommits).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(hookMocks.loadCommit).toHaveBeenCalledWith(PARENT_COMMIT.hash, 'proj_test')
    );
    expect(hookMocks.loadOperations).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole('button', { name: 'Code', exact: true }));
    expect(screen.queryByText('Loading state')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tree', exact: true }));
    const restoredBody = screen.getByRole('region', { name: 'State structure' });
    expect(restoredBody).toBeVisible();
    expect(hookMocks.loadCommit).toHaveBeenCalledTimes(2);

    await act(async () => {
      operations.resolve({ commit_hash: PRD_COMMIT.hash, operations: [] });
      parent.resolve(PARENT_COMMIT);
    });
    expect(screen.queryByText('Loading change details…')).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'State structure' })).toBe(restoredBody);
  });

  it('labels expected Schema fields separately from actual empty Content in Tree and Code', async () => {
    hookMocks.loadCommits.mockResolvedValue([
      { ...PRD_COMMIT, content: { trees: [], relations: [] } },
    ]);
    hookMocks.committedSchema = {
      loading: false,
      retry: vi.fn(),
      snapshot: {
        status: 'bound',
        schemaHash: `sha256:${'a'.repeat(64)}`,
        bindings: [],
        definition: {
          nodes: {
            checklist: {
              requiredSlots: ['title'],
              slots: { title: { type: 'string', default: 'Never stored default' } },
            },
          },
        },
      },
    };
    renderStateTab(null);
    expect(await screen.findByRole('heading', { name: 'No Content yet' })).toBeVisible();
    expect(screen.getByText('From committed Schema · No stored values')).toBeVisible();
    expect(screen.getByText('0 fields')).toBeVisible();
    expect(screen.queryByText('Never stored default')).not.toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'State structure rows' })).queryByRole('cell')
    ).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Workspace' })).toHaveAttribute(
      'href',
      expect.stringContaining('tab=workspace-shell')
    );
    fireEvent.click(screen.getByRole('button', { name: 'Code', exact: true }));
    const code = await screen.findByRole('region', { name: 'Canonical YAML content' });
    expect(code).toHaveTextContent('{}');
    expect(code).not.toHaveTextContent('checklist');
    expect(screen.getByRole('button', { name: /Expected structure/ })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
  });

  it.each([
    'loading',
    'failed',
  ] as const)('keeps real Tree and Code readable when Schema is %s', async (status) => {
    hookMocks.committedSchema = {
      loading: status === 'loading',
      error: status === 'failed' ? 'Schema unavailable' : undefined,
      retry: vi.fn(),
    };
    renderStateTab();
    const tree = await screen.findByRole('region', { name: 'State structure rows' });
    expect(tree).toHaveTextContent('Office workers');
    fireEvent.click(screen.getByRole('button', { name: 'Code', exact: true }));
    expect(await screen.findByRole('region', { name: 'Canonical YAML content' })).toHaveTextContent(
      'Office workers'
    );
    expect(screen.getAllByTestId('state-page-footer')).toHaveLength(1);
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Overview', exact: true }), { button: 0 });
    expect(screen.getAllByTestId('state-page-footer')).toHaveLength(1);
    expect(screen.getAllByRole('link', { name: 'History', exact: true })).toHaveLength(1);
    expect(screen.getByTestId('state-page-footer')).toHaveTextContent('Test Project');
  });

  it('does not pin a cached HEAD during the entry check', async () => {
    hookMocks.branchHeads = { main: PARENT_COMMIT.hash };
    hookMocks.branchesLoading = true;
    hookMocks.awaitingStateHead = true;
    const view = renderStateTab();
    expect(hookMocks.loadCommit).not.toHaveBeenCalled();
    expect(hookMocks.loadCommits).not.toHaveBeenCalled();
    hookMocks.branchHeads = { main: PRD_COMMIT.hash };
    hookMocks.branchesLoading = false;
    hookMocks.awaitingStateHead = false;
    hookMocks.loadCommit.mockImplementation(async (hash) =>
      hash === PRD_COMMIT.hash ? PRD_COMMIT : PARENT_COMMIT
    );
    view.updateSearch('view=structure');
    expect(await screen.findByRole('region', { name: 'State structure rows' })).toHaveTextContent(
      'Office workers'
    );
    expect(screen.queryByRole('button', { name: 'View latest' })).not.toBeInTheDocument();
  });

  it('discards an unresolved initial HEAD when a commit invalidates that read', async () => {
    const old = deferred<ApiCommit[]>();
    hookMocks.branchesLoading = true;
    hookMocks.loadCommits.mockReturnValueOnce(old.promise);
    const view = renderStateTab();
    // The event and the obsolete completion can run before React commits another render.
    hookMocks.isStateHeadCurrent.mockReturnValue(false);
    await act(async () => old.resolve([PARENT_COMMIT]));
    expect(screen.queryByRole('link', { name: PARENT_COMMIT.message })).not.toBeInTheDocument();
    hookMocks.awaitingStateHead = true;
    view.updateSearch('');
    hookMocks.branchHeads = { main: PRD_COMMIT.hash };
    hookMocks.awaitingStateHead = false;
    hookMocks.branchesLoading = false;
    hookMocks.isStateHeadCurrent.mockReturnValue(true);
    hookMocks.loadCommit.mockImplementation(async (hash) =>
      hash === PRD_COMMIT.hash ? PRD_COMMIT : PARENT_COMMIT
    );
    view.updateSearch('view=structure');
    expect(await screen.findByRole('region', { name: 'State structure rows' })).toHaveTextContent(
      'Office workers'
    );
  });

  it('renders the exact branch head while the branch selector is still loading', async () => {
    hookMocks.branchesLoading = true;
    const head = deferred<ApiCommit[]>();
    hookMocks.loadCommits.mockReturnValueOnce(head.promise);
    const view = renderStateTab();
    const pending = screen.getByRole('region', { name: 'State version status' });
    expect(within(pending).getByRole('heading', { name: 'Structure' })).toBeVisible();
    expect(within(pending).getByRole('button', { name: 'Tree', pressed: true })).toBeVisible();
    expect(within(pending).getByRole('status')).toHaveTextContent('Loading state');
    expect(hookMocks.loadCommits).toHaveBeenCalledExactlyOnceWith('proj_test', 'main', 1);
    expect(hookMocks.loadCommit).not.toHaveBeenCalled();
    await act(async () => head.resolve([PRD_COMMIT]));
    expect(await screen.findByRole('region', { name: 'State structure' })).toBeVisible();
    hookMocks.branchesLoading = false;
    hookMocks.branchHeads = { main: PRD_COMMIT.hash };
    hookMocks.loadCommit.mockImplementation(async (hash: string) =>
      hash === PRD_COMMIT.hash ? PRD_COMMIT : PARENT_COMMIT
    );
    view.rerender(
      <ProjectStateTab initialView="structure" projectId="proj_test" projectName="Test Project" />
    );
    expect(await screen.findByRole('region', { name: 'State structure' })).toBeVisible();
    expect(hookMocks.loadCommits).toHaveBeenCalledOnce();
    expect(hookMocks.loadCommit).not.toHaveBeenCalledWith(PRD_COMMIT.hash, 'proj_test');
  });

  it('uses the directory head read without waiting for an unavailable branch picker', async () => {
    hookMocks.branchesError = 'Branch service offline';
    render(
      <RepositoryAddressContext.Provider
        value={{
          current: null,
          retry: () => {},
          directoryStateEntry: {
            project: { id: 'proj_test' } as ProjectSummary,
            userId: null,
            readEpoch: 0,
            expiresAt: Date.now() + 15_000,
            head: Promise.resolve([PRD_COMMIT]),
          },
        }}
      >
        <ProjectStateTab initialView="structure" projectId="proj_test" projectName="Test Project" />
      </RepositoryAddressContext.Provider>
    );
    expect(await screen.findByRole('link', { name: PRD_COMMIT.message! })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Retry branches' })).toBeVisible();
    expect(hookMocks.loadCommits).not.toHaveBeenCalled();
    expect(hookMocks.loadCommit).not.toHaveBeenCalledWith(PRD_COMMIT.hash, 'proj_test');
  });

  it('revalidates a directory prefetch invalidated before the repository subscribed', async () => {
    const directoryStateEntry = {
      project: { id: 'proj_test' } as ProjectSummary,
      userId: null,
      readEpoch: 0,
      expiresAt: Date.now() + 15_000,
      head: Promise.resolve([PARENT_COMMIT]),
      headValidity: AbortSignal.abort(),
    };
    const state = () => (
      <RepositoryAddressContext.Provider
        value={{ current: null, retry: () => {}, directoryStateEntry }}
      >
        <ProjectStateTab initialView="structure" projectId="proj_test" projectName="Test Project" />
      </RepositoryAddressContext.Provider>
    );
    hookMocks.branchesLoading = true;
    const view = render(state());
    await act(async () => {});
    expect(screen.queryByRole('link', { name: PARENT_COMMIT.message })).not.toBeInTheDocument();
    expect(hookMocks.loadCommits).not.toHaveBeenCalled();
    hookMocks.branchesLoading = false;
    hookMocks.branchHeads = { main: PRD_COMMIT.hash };
    hookMocks.loadCommit.mockImplementation(async (hash) =>
      hash === PRD_COMMIT.hash ? PRD_COMMIT : PARENT_COMMIT
    );
    view.rerender(state());
    expect(await screen.findByRole('region', { name: 'State structure rows' })).toHaveTextContent(
      'Office workers'
    );
    expect(screen.queryByRole('button', { name: 'View latest' })).not.toBeInTheDocument();
  });

  it('advertises the first commit on an inspected empty branch', async () => {
    hookMocks.branchHeads = { main: null };
    const view = renderStateTab();
    expect(await screen.findByText('No committed structure')).toBeVisible();
    hookMocks.branchHeads = { main: PRD_COMMIT.hash };
    hookMocks.loadCommit.mockImplementation(async (hash) =>
      hash === PRD_COMMIT.hash ? PRD_COMMIT : PARENT_COMMIT
    );
    view.updateSearch('view=structure');
    expect(screen.getByText('No committed structure')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'View latest' }));
    expect(await screen.findByRole('region', { name: 'State structure rows' })).toHaveTextContent(
      'Office workers'
    );
  });

  it('keeps an inspected directory snapshot after its prefetch is invalidated', async () => {
    const changed = new AbortController();
    const directoryStateEntry = {
      project: { id: 'proj_test' } as ProjectSummary,
      userId: null,
      readEpoch: 0,
      expiresAt: Date.now() + 15_000,
      head: Promise.resolve([PARENT_COMMIT]),
      headValidity: changed.signal,
    };
    const state = () => (
      <RepositoryAddressContext.Provider
        value={{ current: null, retry: () => {}, directoryStateEntry }}
      >
        <ProjectStateTab initialView="structure" projectId="proj_test" projectName="Test Project" />
      </RepositoryAddressContext.Provider>
    );
    hookMocks.branchHeads = { main: PARENT_COMMIT.hash };
    const view = render(state());
    expect(await screen.findByRole('link', { name: PARENT_COMMIT.message })).toBeVisible();
    changed.abort();
    hookMocks.branchHeads = { main: PRD_COMMIT.hash };
    view.rerender(state());
    expect(screen.getByRole('link', { name: PARENT_COMMIT.message })).toBeVisible();
    expect(screen.getByRole('button', { name: 'View latest' })).toBeVisible();
  });

  it('reuses a confirmed empty directory HEAD while branch metadata catches up', async () => {
    const head = deferred<ApiCommit[]>();
    const directoryStateEntry = {
      project: { id: 'proj_test' } as ProjectSummary,
      userId: null,
      readEpoch: 0,
      expiresAt: Date.now() + 15_000,
      head: head.promise,
    };
    const state = () => (
      <RepositoryAddressContext.Provider
        value={{ current: null, retry: () => {}, directoryStateEntry }}
      >
        <ProjectStateTab initialView="structure" projectId="proj_test" projectName="Test Project" />
      </RepositoryAddressContext.Provider>
    );
    hookMocks.branchesLoading = true;
    const view = render(state());
    expect(screen.queryByText('No committed structure')).not.toBeInTheDocument();
    await act(async () => head.resolve([]));
    expect(await screen.findByText('No committed structure')).toBeVisible();
    hookMocks.branchesLoading = false;
    hookMocks.branchHeads = { main: null };
    view.rerender(state());
    expect(screen.getByText('No committed structure')).toBeVisible();
    expect(hookMocks.loadCommits).not.toHaveBeenCalled();
    expect(hookMocks.loadCommit).not.toHaveBeenCalled();
  });

  it('uses the registered branch head if it changed during directory navigation', async () => {
    const latest = { ...PRD_COMMIT, hash: 'sha256:updated-at-open', message: 'Updated at open' };
    hookMocks.branchHeads = { main: latest.hash };
    hookMocks.loadCommit.mockResolvedValue(latest);
    render(
      <RepositoryAddressContext.Provider
        value={{
          current: null,
          retry: () => {},
          directoryStateEntry: {
            project: { id: 'proj_test' } as ProjectSummary,
            userId: null,
            readEpoch: 0,
            expiresAt: Date.now() + 15_000,
            head: Promise.resolve([PRD_COMMIT]),
          },
        }}
      >
        <ProjectStateTab initialView="structure" projectId="proj_test" projectName="Test Project" />
      </RepositoryAddressContext.Provider>
    );
    expect(await screen.findByRole('link', { name: latest.message })).toBeVisible();
    expect(hookMocks.loadCommit).toHaveBeenCalledWith(latest.hash, 'proj_test');
    expect(screen.queryByText(PRD_COMMIT.message!)).not.toBeInTheDocument();
    expect(hookMocks.loadCommits).not.toHaveBeenCalled();
  });

  it('keeps evidence loading across a branch pointer refresh and ignores late evidence from the old version', async () => {
    const operations = deferred<{ commit_hash: string; operations: [] }>();
    const newerHead = { ...PRD_COMMIT, hash: 'sha256:newer', message: 'New version' };
    hookMocks.branchHeads = { main: PRD_COMMIT.hash };
    hookMocks.loadCommit.mockImplementation(async (hash: string) =>
      hash === PRD_COMMIT.hash ? PRD_COMMIT : hash === newerHead.hash ? newerHead : PARENT_COMMIT
    );
    hookMocks.loadOperations.mockReturnValueOnce(operations.promise);
    const view = renderStateTab();
    await screen.findByRole('region', { name: 'State structure' });
    hookMocks.branchHeads = { main: newerHead.hash };
    view.rerender(
      <ProjectStateTab initialView="structure" projectId="proj_test" projectName="Test Project" />
    );
    expect(screen.getByText(PRD_COMMIT.message!)).toBeVisible();
    expect(screen.getByText('Loading change details…')).toBeVisible();
    expect(hookMocks.loadOperations).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'View latest' }));
    await screen.findByRole('link', { name: 'New version' });
    await act(async () => operations.reject(new Error('Old request failed')));
    expect(screen.getByRole('link', { name: 'New version' })).toBeVisible();
    expect(screen.queryByText('YOps log unavailable.')).not.toBeInTheDocument();
    expect(screen.queryByText('Loading change details…')).not.toBeInTheDocument();
  });

  it('does not reuse a pinned main revision when switching projects', async () => {
    const view = renderStateTab();
    await screen.findByRole('region', { name: 'State structure' });
    hookMocks.loadCommits.mockResolvedValue([]);
    hookMocks.loadCommit.mockClear();
    view.rerender(
      <ProjectStateTab initialView="structure" projectId="proj_other" projectName="Other" />
    );
    expect(await screen.findByText('No committed structure')).toBeVisible();
    expect(hookMocks.loadCommits).toHaveBeenLastCalledWith('proj_other', 'main', 100);
    expect(hookMocks.loadCommit).not.toHaveBeenCalled();
    expect(screen.queryByText(PRD_COMMIT.message!)).not.toBeInTheDocument();
  });

  it.each([
    [
      { ...PRD_COMMIT, hash: 'sha256:wrong' },
      'Branch HEAD response does not match the registered branch pointer.',
    ],
    [
      { ...PRD_COMMIT, project_id: 'proj_other' },
      'Commit response does not match the selected project.',
    ],
  ])('rejects a mismatched direct State response before showing content', async (commit, message) => {
    hookMocks.branchHeads = { main: PRD_COMMIT.hash };
    hookMocks.loadCommit.mockResolvedValue(commit);
    renderStateTab();
    expect(await screen.findByText(message)).toBeVisible();
    expect(screen.queryByRole('region', { name: 'State structure' })).not.toBeInTheDocument();
    expect(hookMocks.loadOperations).not.toHaveBeenCalled();
  });

  it('creates a branch through the server without overwriting its inherited Schema with a client Draft', async () => {
    const inventory = deferred<void>();
    hookMocks.refreshWorkspaces.mockReturnValueOnce(inventory.promise);
    renderStateTab();
    await screen.findByRole('link', { name: 'PRD audience handoff committed' });
    fireEvent.click(screen.getByRole('button', { name: /Switch branches\/tags/ }));
    fireEvent.change(screen.getByPlaceholderText('Find or create branch'), {
      target: { value: 'feature/new-schema' },
    });
    fireEvent.click(
      screen.getByRole('menuitem', { name: /Create branch feature\/new-schema from main/ })
    );
    await waitFor(() => expect(hookMocks.refreshWorkspaces).toHaveBeenCalled());
    expect(hookMocks.createBranch).toHaveBeenCalledWith('feature/new-schema', 'main');
    expect(navigationMocks.router.push).not.toHaveBeenCalled();
    await act(async () => inventory.resolve());
    expect(hookMocks.saveDraft).not.toHaveBeenCalled();
    expect(navigationMocks.router.push).toHaveBeenCalledWith(
      '/project/proj_test?tab=workspace-shell&branch=feature%2Fnew-schema'
    );
  });
  it.each([
    'route',
    'project',
    'unmount',
    'return',
    'view',
  ] as const)('does not follow a late branch creation after a %s context change', async (change) => {
    const creation = deferred<void>();
    hookMocks.createBranch.mockReturnValueOnce(creation.promise);
    const view = renderStateTab();
    await screen.findByRole('link', { name: 'PRD audience handoff committed' });
    fireEvent.click(screen.getByRole('button', { name: /Switch branches\/tags/ }));
    fireEvent.change(screen.getByPlaceholderText('Find or create branch'), {
      target: { value: 'feature/new-schema' },
    });
    fireEvent.click(
      screen.getByRole('menuitem', { name: /Create branch feature\/new-schema from main/ })
    );
    expect(hookMocks.createBranch).toHaveBeenCalledWith('feature/new-schema', 'main');
    if (change === 'unmount') view.unmount();
    else if (change === 'view') {
      fireEvent.click(screen.getByRole('button', { name: 'Close branch switcher' }));
      fireEvent.mouseDown(screen.getByRole('tab', { name: /Overview/ }), { button: 0 });
    } else {
      navigationMocks.search = '?branch=feature%2Fprd-audience';
      view.rerender(
        <ProjectStateTab
          initialView="structure"
          projectId={change === 'project' ? 'proj_other' : 'proj_test'}
          projectName="Test Project"
          validation={VALIDATION}
        />
      );
      if (change === 'return') {
        navigationMocks.search = '';
        view.rerender(
          <ProjectStateTab
            initialView="structure"
            projectId="proj_test"
            projectName="Test Project"
            validation={VALIDATION}
          />
        );
      }
    }
    await act(async () => {
      creation.resolve();
      await creation.promise;
    });
    expect(navigationMocks.router.push).not.toHaveBeenCalled();
  });

  it.each([
    'structure',
    'code',
  ])('preserves the saved %s view when an explicit Overview link is opened', async (savedView) => {
    const key = 't3x.state-view:proj_test';
    localStorage.setItem(key, savedView);
    const element = <ProjectStateTab projectId="proj_test" projectName="Test Project" />;
    const view = render(element);
    await waitFor(() =>
      expect(view.container.querySelector('[data-state-view]')).toHaveAttribute(
        'data-state-view',
        savedView
      )
    );
    navigationMocks.search = 'view=overview';
    view.rerender(<ProjectStateTab projectId="proj_test" projectName="Test Project" />);
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: 'Overview', exact: true })).toHaveAttribute(
        'aria-selected',
        'true'
      )
    );
    expect(localStorage.getItem(key)).toBe(savedView);
    view.unmount();
    navigationMocks.search = '';
    const reopened = render(element);
    await waitFor(() =>
      expect(reopened.container.querySelector('[data-state-view]')).toHaveAttribute(
        'data-state-view',
        savedView
      )
    );
    localStorage.removeItem(key);
  });

  it('remembers Canvas separately from the last Snapshot view and opens an addressed field in Structure', async () => {
    const element = <ProjectStateTab projectId="proj_test" projectName="Test Project" />;
    localStorage.setItem('t3x.state-view:proj_test', 'code');
    navigationMocks.search = '';
    const page = render(element);
    fireEvent.click(await screen.findByRole('tab', { name: /Canvas/ }));
    await screen.findByTestId('state-canvas-workspace');
    page.unmount();
    navigationMocks.search = 'field=network%2Ftimeout';
    const link = render(element);
    expect(await screen.findByRole('tab', { name: 'Structure' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    link.unmount();
    navigationMocks.search = '';
    render(element);
    expect(await screen.findByTestId('state-canvas-workspace')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /Snapshot/ }));
    await waitFor(() =>
      expect(document.querySelector('[data-state-view]')).toHaveAttribute('data-state-view', 'code')
    );
  });

  it('defaults to Overview and keeps legacy Render links on the same revision', async () => {
    navigationMocks.search = `view=render&commit=${encodeURIComponent(PRD_COMMIT.hash)}`;
    hookMocks.loadCommit.mockImplementation(async (hash) =>
      hash === PRD_COMMIT.hash ? PRD_COMMIT : PARENT_COMMIT
    );
    render(<ProjectStateTab projectId="proj_test" projectName="Fresh" canEditRepository />);
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: /Overview/ })).toHaveAttribute('aria-selected', 'true')
    );
    expect(screen.getByRole('tablist', { name: 'State views' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'History' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Propose change' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Snapshot/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: /Canvas/ })).toHaveAttribute('aria-selected', 'false');
    expect(screen.queryByRole('tab', { name: /Render/ })).toBeNull();
    const overview = screen.getByRole('tab', { name: 'Overview' });
    const structure = screen.getByRole('tab', { name: 'Structure' });
    expect(screen.getByRole('tabpanel', { name: 'Overview' }).id).toBe(
      overview.getAttribute('aria-controls')
    );
    act(() => overview.focus());
    fireEvent.keyDown(overview, { key: 'ArrowRight' });
    await waitFor(() => expect(structure).toHaveFocus());
    expect(overview).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(structure, { key: 'Enter' });
    expect(screen.getByRole('tabpanel', { name: 'Structure' }).id).toBe(
      structure.getAttribute('aria-controls')
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Code', exact: true }));
    expect(navigationMocks.router.replace).toHaveBeenLastCalledWith(
      expect.stringContaining(`commit=${encodeURIComponent(PRD_COMMIT.hash)}`),
      { scroll: false }
    );
    expect(navigationMocks.router.replace).toHaveBeenLastCalledWith(
      expect.stringContaining('view=code'),
      { scroll: false }
    );
  });

  it('keeps State readable without advertising changes to a read-only viewer', async () => {
    render(
      <ProjectStateTab projectId="proj_test" projectName="Test Project" canEditRepository={false} />
    );
    expect(await screen.findByText('Read-only access')).toBeVisible();
    expect(screen.getByRole('link', { name: 'History' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Propose change' })).toBeNull();
  });

  it('honors an explicit historical commit instead of the registered branch HEAD', async () => {
    navigationMocks.search = `commit=${encodeURIComponent(PARENT_COMMIT.hash)}`;
    hookMocks.branchHeads = { main: PRD_COMMIT.hash };
    hookMocks.loadCommit.mockImplementation(async (hash: string) =>
      hash === PARENT_COMMIT.hash ? PARENT_COMMIT : PRD_COMMIT
    );
    renderStateTab();
    await waitFor(() =>
      expect(hookMocks.loadCommit).toHaveBeenCalledWith(PARENT_COMMIT.hash, 'proj_test')
    );
    expect(await screen.findByRole('link', { name: PARENT_COMMIT.message })).toBeInTheDocument();
  });

  it('creates a branch from the explicitly focused historical commit', async () => {
    navigationMocks.search = `commit=${encodeURIComponent(PARENT_COMMIT.hash)}`;
    hookMocks.branchHeads = { main: PRD_COMMIT.hash };
    hookMocks.loadCommit.mockImplementation(async (hash: string) =>
      hash === PARENT_COMMIT.hash ? PARENT_COMMIT : PRD_COMMIT
    );
    renderStateTab();
    await screen.findByRole('link', { name: PARENT_COMMIT.message });
    fireEvent.click(screen.getByRole('button', { name: /Switch branches\/tags/ }));
    fireEvent.change(screen.getByPlaceholderText('Find or create branch'), {
      target: { value: 'restore/historical-state' },
    });
    expect(screen.getByText(/Create from commit/)).toBeVisible();
    expect(screen.queryByText(/Create from the latest commit/)).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('menuitem', {
        name: /Create branch restore\/historical-state from commit/,
      })
    );
    await waitFor(() =>
      expect(hookMocks.createBranch).toHaveBeenCalledWith(
        'restore/historical-state',
        'main',
        PARENT_COMMIT.hash
      )
    );
  });

  beforeEach(() => {
    localStorage.clear();
    window.history.replaceState(null, '', '/');
    vi.clearAllMocks();
    navigationMocks.pathname = '/t3x-dev/test-project';
    navigationMocks.search = '';
    navigationMocks.router.replace.mockImplementation((href: string) => {
      const url = new URL(href, 'https://t3x.local');
      navigationMocks.pathname = url.pathname;
      navigationMocks.search = url.search;
    });
    setupHookMocks();
    hookMocks.schemaArtifacts = [];
    hookMocks.skillArtifact = null;
    hookMocks.nativeView = null;
    hookMocks.commitChanges = {
      loading: false,
      data: { source: 'authoring', actions: [], nextBeforeSequence: null },
    };
    hookMocks.projectWorkspaces = [];
    useCanvasStore.setState({
      edges: [],
      loadError: null,
      loading: false,
      nodes: [],
      projectId: 'proj_test',
    } as never);
  });

  it.each([
    ['passed', 'Native validation passed'],
    ['failed', 'Native validation needs review'],
  ])('uses recorded native %s checks instead of guessing a State schema', async (outcome, label) => {
    const native = {
      ...PRD_COMMIT,
      provenance: { method: 'transition_v2' },
      content: { trees: [{ key: 'candidate', slots: {}, children: [] }], relations: [] },
    };
    hookMocks.branchHeads = { main: native.hash };
    hookMocks.loadCommit.mockResolvedValue(native);
    hookMocks.loadCommits.mockResolvedValue([native]);
    hookMocks.nativeView = {
      mode: 'transition',
      checks: { validation: { observation: 'observed', outcomes: [outcome] } },
    };
    render(
      <ProjectStateTab
        initialView="structure"
        projectId="proj_test"
        projectName="Test Project"
        onRunValidation={vi.fn()}
      />
    );
    expect((await screen.findAllByText(label)).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Run validation' })).not.toBeInTheDocument();
  });

  it('keeps the same pinned snapshot mounted when branch refresh returns a new map', async () => {
    navigationMocks.search = `?commit=${encodeURIComponent(PRD_COMMIT.hash)}`;
    hookMocks.branchHeads = { main: PRD_COMMIT.hash };
    hookMocks.loadCommit.mockImplementation(async (hash: string) =>
      hash === PRD_COMMIT.hash ? PRD_COMMIT : PARENT_COMMIT
    );
    const view = renderStateTab();
    expect(await screen.findByText(PRD_COMMIT.message)).toBeInTheDocument();
    const calls = hookMocks.loadCommits.mock.calls.length;
    hookMocks.branchHeads = { main: PRD_COMMIT.hash };
    view.rerender(
      <ProjectStateTab
        initialView="structure"
        projectId="proj_test"
        projectName="Test Project"
        validation={VALIDATION}
      />
    );
    expect(screen.getByText(PRD_COMMIT.message)).toBeInTheDocument();
    expect(hookMocks.loadCommits).toHaveBeenCalledTimes(calls);
  });

  it('distinguishes a pinned branch tip from an older version when returning to History', async () => {
    hookMocks.branchHeads = { main: PRD_COMMIT.hash };
    hookMocks.loadCommit.mockImplementation(async (hash: string) =>
      hash === PRD_COMMIT.hash ? PRD_COMMIT : PARENT_COMMIT
    );
    const returnTo = `/team/repo/history?view=list&q=title&commit=${encodeURIComponent(PRD_COMMIT.hash)}`;
    navigationMocks.search = new URLSearchParams({
      commit: PRD_COMMIT.hash,
      branch: 'main',
      returnTo,
    }).toString();
    renderStateTab();
    expect(await screen.findByText(/Pinned at branch tip/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Return to branch' })).toBeVisible();
    const commitLink = screen.getByRole('link', { name: `View commit ${PRD_COMMIT.hash}` });
    expect(commitLink).toHaveAttribute('title', PRD_COMMIT.hash);
    const changeUrl = new URL(commitLink.getAttribute('href')!, location.href);
    const listUrl = new URL(
      screen.getByRole('link', { name: 'History' }).getAttribute('href')!,
      location.href
    );
    expect(changeUrl.searchParams.get('commit')).toBe(PRD_COMMIT.hash);
    expect(listUrl.searchParams.has('commit')).toBe(false);
    expect(listUrl.searchParams.get('returnTo')).toBe(changeUrl.searchParams.get('returnTo'));
    expect(listUrl.searchParams.get('returnTo')).not.toContain('returnTo=');
    expect(screen.getByRole('link', { name: 'Back to History' })).toHaveAttribute('href', returnTo);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Details', exact: true }));
    const traceLink = await screen.findByRole('link', { name: /View selected commit/ });
    const destination = new URL(traceLink.getAttribute('href')!, 'http://localhost');
    expect(destination.searchParams.get('commit')).toBe(PRD_COMMIT.hash);
    expect(destination.searchParams.get('returnTo')).toBe(
      `${navigationMocks.pathname}?${navigationMocks.search}`
    );
  });

  it('loads the branch HEAD into the restored Structure layout and navigation', async () => {
    renderStateTab();
    await screen.findByRole('region', { name: 'State structure' });
    expect(screen.getByRole('tab', { name: /Structure/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('tab', { name: /Render/ })).toBeNull();
    expect(
      screen.queryByRole('complementary', { name: 'State relationships' })
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: 'Field trace' })).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Details', exact: true }));
    expect(screen.getByRole('complementary', { name: 'Field trace' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Find a field or value...')).toBeInTheDocument();
    expect(hookMocks.loadCommits).toHaveBeenCalledWith('proj_test', 'main', 100);
    expect(hookMocks.loadOperations).toHaveBeenCalledWith(PRD_COMMIT.hash, 'proj_test');
    expect(screen.getByRole('link', { name: 'History' })).toHaveAttribute(
      'href',
      '/project/proj_test/history?returnTo=%2Ft3x-dev%2Ftest-project&branch=main'
    );
    expect(screen.getByRole('link', { name: 'Propose change' })).toHaveAttribute(
      'href',
      '/project/proj_test?tool=propose&fromCommit=' +
        encodeURIComponent(PRD_COMMIT.hash) +
        '&fromView=structure&tab=workspace-shell'
    );
    const tree = screen.getByRole('region', { name: 'State structure' });
    expect(within(tree).getByRole('region', { name: 'State structure rows' })).toHaveAttribute(
      'tabindex',
      '0'
    );
    expect(
      within(tree)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent)
    ).toEqual(['Field', 'Value', 'Last modified']);
    const fieldTime = (path: string) =>
      within(within(tree).getByRole('table')).getByTitle(path).closest('tr')?.querySelector('time');
    await waitFor(() => {
      expect(fieldTime('prd/summary/problem')).toHaveAttribute('datetime', PRD_COMMIT.committed_at);
      expect(fieldTime('prd/summary/audience')).toHaveAttribute(
        'datetime',
        PARENT_COMMIT.committed_at
      );
    });
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
  });

  it('keeps tree expansion separate from inspection and restores it after searching', async () => {
    renderStateTab();
    const tree = within(await screen.findByRole('region', { name: 'State structure' }));
    const toggle = tree.getByRole('button', { name: 'Collapse summary' });
    fireEvent.keyDown(toggle, { key: 'Enter' });
    fireEvent.click(toggle);
    expect(tree.queryByTitle('prd/summary/problem')).toBeNull();
    expect(tree.queryByRole('complementary', { name: 'Field trace' })).toBeNull();
    const search = tree.getByRole('textbox', { name: 'Find a field or value' });
    fireEvent.change(search, { target: { value: 'problem' } });
    expect(tree.getByTitle('prd/summary/problem')).toBeVisible();
    expect(tree.getByRole('button', { name: 'Collapse summary' })).toBeDisabled();
    fireEvent.click(tree.getByRole('button', { name: 'Clear search' }));
    expect(search).toHaveFocus();
    expect(tree.queryByTitle('prd/summary/problem')).toBeNull();
    const summary = tree.getByTitle('prd/summary').closest('tr')!;
    fireEvent.keyDown(summary, { key: 'Enter' });
    expect(tree.getByRole('complementary', { name: 'Field trace' })).toHaveTextContent(
      'prd/summary'
    );
    expect(tree.getByRole('button', { name: 'Expand summary' })).toBeVisible();
    fireEvent.click(tree.getByRole('button', { name: 'Hide details' }));
    expect(summary).toHaveFocus();
    fireEvent.change(search, { target: { value: 'abc-xyz-none' } });
    expect(tree.getByText('No matching fields.')).toBeVisible();
    fireEvent.keyDown(search, { key: 'Escape' });
    expect(search).toHaveValue('');
  });

  it('temporarily hides field details when a filter has no matching rows', async () => {
    renderStateTab();
    const tree = within(await screen.findByRole('region', { name: 'State structure' }));
    const find = tree.getByRole('textbox', { name: 'Find a field or value' });
    const details = tree.getByRole('checkbox', { name: 'Details' });
    fireEvent.click(tree.getByTitle('prd/summary/problem').closest('tr')!);
    expect(details).toBeChecked();
    fireEvent.change(find, { target: { value: 'abc-xyz-none' } });
    expect(tree.getByText('No matching fields.')).toBeVisible();
    expect(details).toBeDisabled();
    expect(details).not.toBeChecked();
    expect(tree.queryByRole('complementary', { name: 'Field trace' })).toBeNull();
    fireEvent.keyDown(find, { key: 'Escape' });
    expect(find).toHaveFocus();
    expect(details).toBeChecked();
    expect(tree.getByRole('complementary', { name: 'Field trace' })).toHaveTextContent(
      'prd/summary/problem'
    );
  });

  it('opens the actual last modification from the field and returns to the selected version', async () => {
    const original = {
      ...PARENT_COMMIT,
      content: PRD_COMMIT.content,
      address_number: '28',
      committed_at: '2026-04-01T18:00:00Z',
    };
    const current = { ...PRD_COMMIT, address_number: '45' };
    hookMocks.loadCommits.mockResolvedValue([current]);
    hookMocks.loadCommit.mockResolvedValue(original);
    renderStateTab();
    const tree = within(await screen.findByRole('region', { name: 'State structure' }));
    const field = tree.getByTitle('prd/summary/problem').closest('tr')!;
    await waitFor(() =>
      expect(field.querySelector('time')).toHaveAttribute('datetime', original.committed_at)
    );
    fireEvent.click(field);
    const details = tree.getByRole('complementary', { name: 'Field trace' });
    const button = within(details).getByRole('button', { name: /Field history/ });
    expect(button.querySelector('time')).toHaveAttribute('datetime', original.committed_at);
    const calls = hookMocks.loadCommit.mock.calls.length;
    fireEvent.click(button);
    const timeline = within(await tree.findByRole('region', { name: 'Field history' }));
    const link = await timeline.findByRole('link', { name: /View commit/ });
    const url = new URL(link.getAttribute('href')!, location.href);
    expect(url.pathname).toBe('/t3x-dev/test-project/history/28');
    expect(url.searchParams.get('field')).toBe('prd/summary/problem');
    expect(url.searchParams.get('returnTo')).toBe(
      '/t3x-dev/test-project/commits/45?view=structure&field=prd%2Fsummary%2Fproblem'
    );
    expect(timeline.getAllByRole('article')).toHaveLength(1);
    expect(hookMocks.loadCommit.mock.calls).toHaveLength(calls);
    fireEvent.click(timeline.getByRole('button', { name: 'Back to field details' }));
    expect(tree.getByRole('region', { name: 'Value at this Commit' })).toHaveTextContent(
      'You: i need food and drink'
    );
  });

  it('leaves last modified unknown when the first parent is unavailable', async () => {
    hookMocks.loadCommit.mockRejectedValue(new Error('Parent unavailable'));
    renderStateTab();
    const tree = await screen.findByRole('region', { name: 'State structure' });
    expect(await within(tree).findByText('Parent commit unavailable.')).toBeInTheDocument();
    const field = within(tree).getByTitle('prd/summary/problem').closest('tr')!;
    expect(
      within(field).getByRole('cell', { name: 'Last modified time unavailable' })
    ).toHaveTextContent('—');
    expect(field.querySelector('time')).toBeNull();
    fireEvent.click(field);
    const details = screen.getByRole('complementary', { name: 'Field trace' });
    expect(details).toHaveTextContent('Parent value unavailable');
    expect(details).toHaveTextContent('You: i need food and drink');
    expect(details).not.toHaveTextContent('Added in this commit');
    expect(details).not.toHaveTextContent('No direct change recorded');
  });

  it('keeps empty text identifiable in both the stored field and its details', async () => {
    renderStateTab();
    const tree = within(await screen.findByRole('region', { name: 'State structure' }));
    const field = tree.getByTitle('prd/summary/audience').closest('tr')!;
    expect(field).toHaveTextContent('""');
    fireEvent.click(field);
    const current = tree.getByRole('region', { name: 'Value at this Commit' });
    expect(current).toHaveTextContent('string');
    expect(current).toHaveTextContent('""');
    expect(tree.getByRole('button', { name: 'Copy field path' })).toBeEnabled();
  });

  it('explains a reading group without fabricating a path or change', async () => {
    hookMocks.loadCommits.mockResolvedValue([MUST_CONDITIONS_COMMIT]);
    renderStateTab();
    const tree = within(await screen.findByRole('region', { name: 'State structure' }));
    fireEvent.click(tree.getByText('Must conditions'));
    const trace = tree.getByRole('complementary', { name: 'Field trace' });
    expect(trace).toHaveTextContent('Expand the group to inspect a stored value');
    expect(trace).not.toHaveTextContent('$must_conditions');
    expect(within(trace).queryByRole('button', { name: 'Copy field path' })).toBeNull();
  });

  it('selects a state row and shows its change provenance', async () => {
    hookMocks.commitChanges = {
      loading: false,
      data: {
        source: 'authoring',
        nextBeforeSequence: null,
        actions: [
          {
            action: {
              actionId: 'a1',
              sequence: 1,
              channel: 'assistant',
              actor: {
                kind: 'service',
                id: 'service:t3x-proposal-generator',
                delegator: { kind: 'human', id: 'human:local-user' },
              },
              publishedAt: '2026-07-09T07:55:00.000Z',
              reason: 'Clarify the problem.',
              operations: [
                { set: { path: 'prd/summary/problem', value: 'You: i need food and drink' } },
              ],
            },
            cards: [
              {
                nodeId: 'problem',
                path: 'prd/summary/problem',
                before: 'Users need food and drink',
                after: 'You: i need food and drink',
              },
            ],
            before: { prd: { summary: { problem: 'Users need food and drink' } } },
            after: { prd: { summary: { problem: 'You: i need food and drink' } } },
          },
        ],
      },
    };
    renderStateTab();
    const tree = await screen.findByRole('region', { name: 'State structure' });
    const row = within(within(tree).getByRole('table')).getByText('problem').closest('tr')!;
    fireEvent.click(row);
    expect(row).toHaveAttribute('aria-selected', 'true');
    const details = screen.getByRole('complementary', { name: 'Field trace' });
    expect(details).toHaveTextContent('prd/summary/problem');
    expect(details).toHaveTextContent('Value at this Commit');
    expect(details).toHaveTextContent('Users need food and drink');
    expect(details).toHaveTextContent('You: i need food and drink');
    const action = within(details).getByRole('region', { name: 'Action details' });
    expect(action).toHaveTextContent('Clarify the problem.');
    expect(action).toHaveTextContent('Published by');
    expect(action).toHaveTextContent('You');
    fireEvent.click(within(action).getByText('View exact YOps · 1 operation'));
    expect(await within(action).findByText('"prd/summary/problem"')).toBeVisible();
  });

  it('traces the selected parent and leaf with their stored values', async () => {
    renderStateTab();
    await screen.findByRole('region', { name: 'State structure' });
    const table = () =>
      within(screen.getByRole('region', { name: 'State structure' })).getByRole('table');
    fireEvent.click(within(table()).getByTitle('prd').closest('tr')!);
    const trace = screen.getByRole('complementary', { name: 'Field trace' });
    expect(trace).toHaveTextContent('Value at this Commit');
    expect(trace).toHaveTextContent('Parent → Result');
    trace.scrollTop = 280;
    const expandRoot = within(table()).queryByRole('button', { name: 'Expand prd' });
    if (expandRoot) fireEvent.click(expandRoot);
    fireEvent.click(within(table()).getByText('summary').closest('tr')!);
    expect(trace).toHaveTextContent('prd/summary');
    expect(trace.scrollTop).toBe(0);
    const expand = within(table()).queryByRole('button', { name: 'Expand summary' });
    if (expand) fireEvent.click(expand);
    fireEvent.click(within(table()).getByTitle('prd/summary/audience').closest('tr')!);
    expect(trace).toHaveTextContent('prd/summary/audience');
    expect(trace).toHaveTextContent('Matches Base · no change');
  });

  it('dates changed folders without fetching older history or guessing unchanged dates', async () => {
    navigationMocks.search = 'view=overview';
    hookMocks.loadCommit.mockResolvedValue({ ...PARENT_COMMIT, parents: ['older'] });
    renderStateTab();
    const index = await screen.findByRole('region', { name: 'Overview' });
    await waitFor(() => expect(index).toHaveTextContent(PRD_COMMIT.committed_at));
    expect(index).not.toHaveTextContent(PARENT_COMMIT.committed_at);
    expect(hookMocks.loadCommit).toHaveBeenCalledExactlyOnceWith(PARENT_COMMIT.hash, 'proj_test');
  });

  it('opens a directory at its field without using search and keeps the exact version on return', async () => {
    const head = { ...PRD_COMMIT, address_number: '45' };
    hookMocks.loadCommits.mockResolvedValue([head]);
    navigationMocks.search = 'view=overview';
    const view = renderStateTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Open summary in Structure' }));
    expect(screen.queryByRole('region', { name: 'State structure' })).toBeNull();
    const [destination] = navigationMocks.router.push.mock.calls.at(-1)!;
    const params = new URL(destination, 'http://localhost').searchParams;
    expect(params.get('field')).toBe('prd/summary');
    expect(params.get('view')).toBe('structure');
    view.updateSearch(params.toString());
    const tree = within(await screen.findByRole('region', { name: 'State structure' }));
    expect(tree.getByRole('textbox', { name: 'Find a field or value' })).toHaveValue('');
    expect(within(tree.getByRole('table')).getByTitle('prd/summary').closest('tr')).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(tree.getByTitle('prd/title')).toBeVisible();
    const trace = within(tree.getByRole('complementary', { name: 'Field trace' }));
    const links = [/View selected commit/, /^View Schema at /].map(
      (name) => new URL(trace.getByRole('link', { name }).getAttribute('href')!, 'http://localhost')
    );
    expect(links[0].pathname).toBe('/t3x-dev/test-project/history/45');
    expect(links[1].searchParams.get('schemaCommit')).toBe('45');
    expect(links[1].searchParams.get('schemaField')).toBe('prd/summary');
    for (const destination of links) {
      expect(destination.searchParams.get('returnTo')).toBe(
        '/t3x-dev/test-project/commits/45?view=structure&field=prd%2Fsummary'
      );
    }
    fireEvent.click(tree.getByTitle('prd/summary/problem').closest('tr')!);
    expect(trace.getByRole('region', { name: 'Value at this Commit' })).toHaveTextContent(
      'You: i need food and drink'
    );
    expect(new URLSearchParams(navigationMocks.search).get('field')).toBe('prd/summary/problem');
  });

  it('restores tree search, selection, scroll and code controls only on the same State', async () => {
    const view = renderStateTab();
    const find = () => screen.getByRole('textbox', { name: 'Find a field or value' });
    await screen.findByRole('region', { name: 'State structure' });
    fireEvent.change(find(), { target: { value: 'audience' } });
    fireEvent.click(screen.getByTitle('prd/summary/audience').closest('tr')!);
    const viewport = screen.getByTestId('state-page-scroll');
    fireEvent.scroll(viewport, { target: { scrollTop: 235 } });
    fireEvent.click(screen.getByRole('button', { name: 'Code', exact: true }));
    expect(viewport.scrollTop).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'JSON', exact: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Wrap lines' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back to field prd/summary/audience' }));
    expect(find()).toHaveValue('audience');
    expect(viewport.scrollTop).toBe(235);
    fireEvent.mouseDown(screen.getByRole('tab', { name: /Overview/ }), { button: 0 });
    fireEvent.mouseDown(screen.getByRole('tab', { name: /Structure/ }), { button: 0 });
    expect(find()).toHaveValue('audience');
    expect(screen.getByRole('complementary', { name: 'Field trace' })).toHaveTextContent(
      'prd/summary/audience'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Code', exact: true }));
    expect(screen.getByRole('button', { name: 'JSON', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(screen.getByRole('button', { name: 'Wrap lines' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    view.updateSearch(
      new URLSearchParams({ view: 'structure', commit: PARENT_COMMIT.hash }).toString()
    );
    await screen.findByRole('region', { name: 'State structure' });
    expect(find()).toHaveValue('');
    expect(screen.queryByRole('complementary', { name: 'Field trace' })).toBeNull();
    expect(screen.getByTestId('state-page-scroll').scrollTop).toBe(0);
  });

  it('uses history state for re-entry and reports unknown field links without guessing', async () => {
    const view = renderStateTab();
    await screen.findByRole('region', { name: 'State structure' });
    fireEvent.click(screen.getByTitle('prd/summary/outcome').closest('tr')!);
    fireEvent.change(screen.getByRole('textbox', { name: 'Find a field or value' }), {
      target: { value: 'outcome' },
    });
    expect(
      screen.getByRole('link', { name: /^View Schema at / }).getAttribute('href')
    ).not.toContain('query=');
    view.unmount();
    const reopened = renderStateTab();
    expect(await screen.findByRole('complementary', { name: 'Field trace' })).toHaveTextContent(
      'prd/summary/outcome'
    );
    expect(screen.getByRole('textbox', { name: 'Find a field or value' })).toHaveValue('outcome');
    reopened.updateSearch('view=structure&field=unknown');
    expect(screen.getByText(/requested field is unavailable/)).toBeVisible();
    expect(screen.getByRole('table').querySelector('tr[aria-selected=true]')).toBeNull();
    expect(screen.queryByRole('complementary', { name: 'Field trace' })).toBeNull();
  });

  it('shares Structure details across formats without changing the pinned revision or selected field', async () => {
    hookMocks.loadCommit.mockImplementation(async (hash) =>
      hash === PRD_COMMIT.hash ? PRD_COMMIT : PARENT_COMMIT
    );
    navigationMocks.search = new URLSearchParams({
      view: 'data',
      branch: 'main',
      commit: PRD_COMMIT.hash,
    }).toString();
    renderStateTab();
    const data = await screen.findByRole('region', { name: 'State structure' });
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Snapshot',
      'Canvas',
      'Overview',
      'Structure',
    ]);
    const row = within(within(data).getByRole('table')).getByText('problem').closest('tr')!;
    fireEvent.click(row);
    expect(screen.getByRole('checkbox', { name: 'Details', exact: true })).toBeChecked();
    const loads = hookMocks.loadCommits.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Code', exact: true }));
    expect(screen.getByRole('button', { name: 'Version actions' })).toBeVisible();
    expect(screen.getByRole('complementary', { name: 'Source information' })).toBeVisible();
    expect(screen.queryByRole('complementary', { name: 'Field trace' })).toBeNull();
    expect(new URLSearchParams(navigationMocks.search).get('commit')).toBe(PRD_COMMIT.hash);
    expect(screen.getAllByRole('link', { name: 'Propose change' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Tree', exact: true }));
    expect(screen.getByRole('complementary', { name: 'Field trace' })).toHaveTextContent('problem');
    expect(screen.queryByRole('complementary', { name: 'Source information' })).toBeNull();
    expect(hookMocks.loadCommits).toHaveBeenCalledTimes(loads);
  });

  it('uses branch metadata without loading snapshot commits in Canvas mode', () => {
    navigationMocks.search = 'view=canvas&branch=main';
    hookMocks.branchHeads = { main: PRD_COMMIT.hash };

    renderStateTab();

    expect(screen.getByTestId('state-canvas-workspace')).toHaveAttribute(
      'data-focused-branch',
      'main'
    );
    expect(screen.queryByText('main has no HEAD commit.')).not.toBeInTheDocument();
    expect(hookMocks.loadCommits).not.toHaveBeenCalled();
    expect(hookMocks.loadCommit).not.toHaveBeenCalled();
    expect(hookMocks.loadOperations).not.toHaveBeenCalled();
  });

  it('keeps key and value adjacent and collapses parent-managed state rows', async () => {
    hookMocks.loadCommits.mockResolvedValue([MUST_CONDITIONS_COMMIT]);
    renderStateTab();

    await screen.findByText('PRD must conditions committed');
    const structureView = screen.getByRole('region', { name: 'State structure' });
    expect(within(structureView).getAllByRole('columnheader')).toHaveLength(3);

    const mustToggle = within(structureView).getByRole('button', {
      name: 'Expand Must conditions',
    });
    expect(mustToggle).toHaveAttribute('aria-expanded', 'false');
    for (const key of MUST_CONDITION_KEYS) {
      expect(within(structureView).queryByText(key)).not.toBeInTheDocument();
    }

    fireEvent.change(screen.getByPlaceholderText('Find a field or value...'), {
      target: { value: 'degradation_path' },
    });
    expect(
      within(within(structureView).getByRole('table')).getByText(
        'for_every_relevant_case_must_define_degradation_path'
      )
    ).toBeInTheDocument();
    expect(
      within(structureView).getByRole('button', { name: 'Collapse Must conditions' })
    ).toHaveAttribute('aria-expanded', 'true');

    fireEvent.change(screen.getByPlaceholderText('Find a field or value...'), {
      target: { value: '' },
    });
    const collapsedMustToggle = within(structureView).getByRole('button', {
      name: 'Expand Must conditions',
    });
    fireEvent.click(collapsedMustToggle);
    expect(
      within(structureView).getByRole('button', { name: 'Collapse Must conditions' })
    ).toHaveAttribute('aria-expanded', 'true');
    for (const key of MUST_CONDITION_KEYS) {
      expect(within(within(structureView).getByRole('table')).getByText(key)).toBeInTheDocument();
    }

    const problemToggle = within(structureView).getByRole('button', {
      name: 'Collapse summary',
    });
    fireEvent.click(problemToggle);
    expect(
      within(within(structureView).getByRole('table')).queryByText('problem')
    ).not.toBeInTheDocument();

    const rootToggle = within(structureView).getByRole('button', { name: 'Collapse prd' });
    fireEvent.click(rootToggle);
    expect(
      within(structureView).queryByRole('button', { name: 'Collapse Must conditions' })
    ).not.toBeInTheDocument();
    expect(
      within(within(structureView).getByRole('table')).queryByText('title')
    ).not.toBeInTheDocument();

    fireEvent.click(within(structureView).getByRole('button', { name: 'Expand prd' }));
    expect(
      within(structureView).getByRole('button', { name: 'Collapse Must conditions' })
    ).toBeInTheDocument();
  });

  it('summarizes and collapses dense boolean rule groups by default', async () => {
    hookMocks.loadCommits.mockResolvedValue([DENSE_RULES_COMMIT]);
    renderStateTab();

    await screen.findByText('Dense rule groups committed');
    const structureView = screen.getByRole('region', { name: 'State structure' });
    const constraintsToggle = within(structureView).getByRole('button', {
      name: 'Expand constraints',
    });
    const retryToggle = within(structureView).getByRole('button', {
      name: 'Expand retry_eligibility',
    });

    expect(constraintsToggle).toHaveAttribute('aria-expanded', 'false');
    expect(retryToggle).toHaveAttribute('aria-expanded', 'false');
    expect(within(structureView).getByText('4 rules · all enabled')).toBeInTheDocument();
    expect(within(structureView).getByText('5 fields · 4/4 rules enabled')).toBeInTheDocument();
    for (const key of DENSE_RULE_KEYS) {
      expect(within(structureView).queryByText(key)).not.toBeInTheDocument();
    }

    fireEvent.change(screen.getByPlaceholderText('Find a field or value...'), {
      target: { value: 'delivery_must_be_incremental' },
    });
    const longKey = within(within(structureView).getByRole('table')).getByText(
      'delivery_must_be_incremental'
    );
    expect(longKey).toBeInTheDocument();
    expect(longKey).not.toHaveClass('line-clamp-2', '[overflow-wrap:anywhere]');
    expect(longKey).toHaveAttribute(
      'title',
      expect.stringContaining('delivery_must_be_incremental')
    );
    expect(
      within(structureView).getByRole('button', { name: 'Collapse constraints' })
    ).toHaveAttribute('aria-expanded', 'true');
  });

  it('does not request branches again on a mount timer', async () => {
    vi.useFakeTimers();
    try {
      renderStateTab();
      await act(async () => vi.advanceTimersByTimeAsync(1500));
      expect(hookMocks.refreshBranches).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('checks branch freshness on focus without exposing a manual Refresh action', async () => {
    renderStateTab();

    await screen.findByRole('link', { name: 'PRD audience handoff committed' });
    expect(screen.queryByRole('button', { name: 'Refresh' })).not.toBeInTheDocument();
    fireEvent.focus(window);

    await waitFor(() => expect(hookMocks.refreshBranches).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Just now')).toBeInTheDocument();
    expect(hookMocks.refreshWorkspaces).not.toHaveBeenCalled();
  });

  it('keeps Structure when View latest is clicked before its tab navigation settles', async () => {
    const repositoryPath = '/t3x-dev/test-project';
    const returnTo = `${repositoryPath}/reviews/17`;
    navigationMocks.pathname = `${repositoryPath}/commits/42`;
    navigationMocks.search = new URLSearchParams({ view: 'overview', returnTo }).toString();
    navigationMocks.router.replace.mockImplementationOnce(() => {});
    hookMocks.branchHeads = { main: PRD_COMMIT.hash };
    hookMocks.loadCommit.mockImplementation(async (hash) =>
      hash === PRD_COMMIT.hash ? PRD_COMMIT : PARENT_COMMIT
    );
    const props = { projectId: 'proj_test', projectName: 'Test Project', repositoryPath };
    const view = render(
      <ProjectStateTab {...props} commitAddress={{ id: PARENT_COMMIT.hash, number: '42' }} />
    );
    await within(screen.getByRole('tabpanel', { name: 'Overview' })).findByText(
      PARENT_COMMIT.message!
    );
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Structure', exact: true }), { button: 0 });
    expect(screen.getByRole('region', { name: 'State structure rows' })).toHaveTextContent(
      'Find a meal'
    );
    expect(new URLSearchParams(navigationMocks.search).get('view')).toBe('overview');
    fireEvent.click(screen.getByRole('button', { name: 'View latest' }));
    expect(navigationMocks.router.replace).toHaveBeenLastCalledWith(
      `${repositoryPath}?${new URLSearchParams({ view: 'structure', returnTo })}`,
      { scroll: false }
    );
    view.rerender(<ProjectStateTab {...props} />);
    await waitFor(() =>
      expect(screen.getByRole('region', { name: 'State structure rows' })).toHaveTextContent(
        'Office workers'
      )
    );
  });

  it('announces a newer branch HEAD while keeping the inspected commit pinned until View latest', async () => {
    const newerHead: ApiCommit = {
      ...PRD_COMMIT,
      committed_at: '2026-07-30T05:00:00.000Z',
      hash: 'sha256:9f31c42000000000000000000000000000000000000000000000000000000000',
      message: 'Confirm retry recovery validation evidence',
      parents: [PRD_COMMIT.hash],
    };
    hookMocks.loadCommit.mockImplementation(async (hash: string) => {
      if (hash === newerHead.hash) return newerHead;
      if (hash === PRD_COMMIT.hash) return PRD_COMMIT;
      return PARENT_COMMIT;
    });
    const view = renderStateTab();

    await screen.findByRole('link', { name: 'PRD audience handoff committed' });
    hookMocks.branchHeads = { main: newerHead.hash };
    hookMocks.loadCommits.mockResolvedValue([newerHead, PRD_COMMIT]);
    view.rerender(
      <ProjectStateTab
        initialView="structure"
        projectId="proj_test"
        projectName="Test Project"
        validation={VALIDATION}
      />
    );

    const update = await screen.findByRole('status');
    expect(update).toHaveTextContent('Newer commit available on main');
    expect(update).toHaveTextContent('9f31c42');
    expect(
      screen.getByRole('link', { name: 'PRD audience handoff committed' })
    ).toBeInTheDocument();
    expect(screen.getByText('main · pinned cb5813f')).toBeInTheDocument();

    fireEvent.click(within(update).getByRole('button', { name: 'View latest' }));

    expect(
      await screen.findByRole('link', { name: 'Confirm retry recovery validation evidence' })
    ).toBeInTheDocument();
    expect(screen.queryByText('Newer commit available on main')).not.toBeInTheDocument();
  });

  it('switches from restored Structure to the unchanged schema-selected Overview', async () => {
    renderStateTab();

    await screen.findByRole('region', { name: 'State structure' });
    fireEvent.mouseDown(screen.getByRole('tab', { name: /Overview/ }), { button: 0 });

    expect(screen.getByRole('heading', { name: 'PRD audience handoff' })).toBeInTheDocument();
    expect(screen.getByText('Executive summary')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Problem, audience, and intended outcome' })
    ).toBeInTheDocument();
    expect(screen.getByText('This field is required by the schema.')).toBeInTheDocument();
    expect(screen.getAllByText('Find food and drinks')).not.toHaveLength(0);
    expect(screen.getByRole('navigation', { name: 'PRD semantic nodes' })).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'Document outline' })).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'PRD inspector' })).toBeInTheDocument();
    expect(screen.getByText('Selected semantic node')).toBeInTheDocument();
    expect(screen.queryByText('AC-001-01')).not.toBeInTheDocument();
    expect(screen.queryByText('Seventh rollout field remains visible')).not.toBeInTheDocument();

    const schemaRender = screen.getByRole('region', { name: 'Schema render' });
    expect(schemaRender).toHaveClass('h-full', 'min-h-0', 'flex-1', 'overflow-hidden');

    const outlineSeparator = screen.getByRole('separator', {
      name: 'Resize document outline',
    });
    const inspectorSeparator = screen.getByRole('separator', {
      name: 'Resize PRD inspector',
    });
    expect(outlineSeparator).toHaveAttribute('aria-valuenow', '252');
    expect(inspectorSeparator).toHaveAttribute('aria-valuenow', '310');
    fireEvent.keyDown(outlineSeparator, { key: 'ArrowRight' });
    fireEvent.keyDown(inspectorSeparator, { key: 'ArrowLeft' });
    expect(outlineSeparator).toHaveAttribute('aria-valuenow', '268');
    expect(inspectorSeparator).toHaveAttribute('aria-valuenow', '326');
    fireEvent.doubleClick(outlineSeparator);
    fireEvent.doubleClick(inspectorSeparator);
    expect(outlineSeparator).toHaveAttribute('aria-valuenow', '252');
    expect(inspectorSeparator).toHaveAttribute('aria-valuenow', '310');

    vi.spyOn(
      outlineSeparator.parentElement as HTMLElement,
      'getBoundingClientRect'
    ).mockReturnValue({
      bottom: 760,
      height: 640,
      left: 0,
      right: 1900,
      top: 120,
      width: 1900,
      x: 0,
      y: 120,
      toJSON: () => ({}),
    });
    fireEvent.mouseDown(outlineSeparator, { clientX: 252 });
    fireEvent.mouseMove(document, { clientX: 270 });
    expect(outlineSeparator).toHaveAttribute('aria-valuenow', '270');
    fireEvent.mouseUp(document);
    fireEvent.doubleClick(outlineSeparator);

    fireEvent.mouseDown(inspectorSeparator, { clientX: 1590 });
    fireEvent.mouseMove(document, { clientX: 1540 });
    expect(inspectorSeparator).toHaveAttribute('aria-valuenow', '360');
    fireEvent.mouseUp(document);
    fireEvent.doubleClick(inspectorSeparator);

    const requirementButton = screen.getByRole('button', {
      name: 'Inspect requirement Find food and drinks',
    });
    expect(requirementButton).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(requirementButton);
    expect(requirementButton).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('AC-001-01')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Rollout Plan · rollout_plan' }));
    expect(screen.getByText('Seventh rollout field remains visible')).toBeInTheDocument();
    // State content renders before the asynchronous change evidence is ready.
    expect(await screen.findByRole('button', { name: /HEAD evidence 1/ })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /HEAD YOps 3/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Find food and drinks · 0' }));
    const inspector = screen.getByRole('complementary', { name: 'PRD inspector' });
    expect(
      within(inspector).getByRole('heading', { name: '0 · Find food and drinks' })
    ).toBeInTheDocument();
    expect(within(inspector).getByText('State → prd → requirements → 0')).toBeInTheDocument();
    expect(within(inspector).getByText('1 acceptance criterion')).toBeInTheDocument();
    expect(within(inspector).getByText('Present')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /HEAD YOps 3/ }));
    expect(screen.getByText('HEAD materialized YOps')).toBeInTheDocument();
    expect(screen.getByText('prd/summary/problem')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'raw' }));
    expect(screen.getByRole('region', { name: 'Raw materialized YAML' })).toHaveTextContent('prd:');
  });

  it('uses a current Workspace composition when the rendered HEAD has no committed composition', async () => {
    const rolloutArtifact = PRD_MODULE_ARTIFACTS.find(
      (artifact) => artifact.canonicalName === 't3x/prd-rollout-operations'
    )!;
    hookMocks.schemaArtifacts = [
      PRD_CORE_ARTIFACT,
      { ...rolloutArtifact, nodePaths: ['rollout_plan'] },
    ];
    hookMocks.projectWorkspaces = [
      {
        id: 'workspace_current_prd',
        projectId: 'proj_test',
        title: 'Current PRD workspace',
        summary: 'Draft composition based on the rendered HEAD',
        status: 'draft',
        updatedAt: '2026-07-09T08:00:00.000Z',
        baseCommitHash: PRD_COMMIT.hash,
        targetBranch: 'main',
        sourceBundle: [],
        schemaBindings: [],
        schemaComposition: {
          apiVersion: 't3x.dev/yschema-composition/v1',
          id: 'composition:workspace_current_prd',
          revision: 2,
          family: 'prd',
          status: 'draft',
          core: {
            canonicalName: PRD_CORE_ARTIFACT.canonicalName,
            version: PRD_CORE_ARTIFACT.version,
          },
          modules: [
            {
              canonicalName: rolloutArtifact.canonicalName,
              version: rolloutArtifact.version,
              order: 0,
              slot: 'operations',
            },
          ],
        },
        schemaCandidate: { summary: 'Current Workspace', fields: [] },
        schemaReview: { verdict: 'ready', summary: 'Ready', gaps: [] },
        yopsDraft: { id: 'draft_current_prd', operations: [] },
        outputTargets: [],
      },
    ];

    renderStateTab();
    await screen.findByRole('region', { name: 'State structure' });
    fireEvent.mouseDown(screen.getByRole('tab', { name: /Overview/ }), { button: 0 });

    const schemas = new URL(
      screen.getByRole('link', { name: 'View schemas' }).getAttribute('href')!,
      'http://localhost'
    );
    expect(schemas.pathname).toBe('/project/proj_test');
    expect(schemas.searchParams.get('tab')).toBe('schemas');
    expect(schemas.searchParams.get('branch')).toBe('main');
    const back = new URL(schemas.searchParams.get('returnTo')!, 'http://localhost');
    expect(back.pathname).toBe('/project/proj_test');
    expect(back.searchParams.get('commit')).toBe(PRD_COMMIT.hash);
    expect(back.searchParams.get('view')).toBe('overview');
    expect(screen.getByRole('tablist', { name: 'PRD navigation view' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'modules' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('1 Module used')).toBeInTheDocument();
    expect(screen.getByText('Workspace composition')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'PRD Module navigation' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Go to Rollout & Operations instance' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Open Rollout & Operations in YSchema' })
    ).toHaveAttribute(
      'href',
      '/project/proj_test?tab=schemas&branch=main&family=prd&mode=compose&module=t3x%2Fprd-rollout-operations&version=1.0.0#module-detail'
    );
    expect(
      screen.getByText('Mapped by Workspace composition t3x/prd-rollout-operations@1.0.0')
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'outline' }));
    expect(screen.getByRole('navigation', { name: 'PRD semantic nodes' })).toBeInTheDocument();
    expect(screen.getByText('Rollout Plan')).toBeInTheDocument();
  });

  it('uses Skill-specific state labels and the Skill reader for a Skill commit', async () => {
    const skillCommit: ApiCommit = {
      ...PRD_COMMIT,
      content: {
        relations: [],
        trees: [
          {
            children: [],
            key: 'manifest',
            slots: {
              default_freedom: 'medium',
              description: 'Review code when a user requests a review.',
              name: 'review-code',
            },
          },
          {
            children: [],
            key: 'activation',
            slots: {
              implicit: true,
              should_not_trigger: ['Implement this feature.'],
              should_trigger: ['Review this change.'],
            },
          },
          {
            children: [],
            key: 'contract',
            slots: {
              goal: 'Produce an evidence-backed review.',
              inputs: ['Repository changes'],
              non_goals: ['Implement fixes'],
              outputs: ['Actionable findings'],
              truth_policy: 'evidence_only',
            },
          },
          {
            children: [
              {
                children: [],
                key: 'inspect',
                slots: {
                  approval: 'none',
                  body: 'Read the diff and surrounding code.',
                  effect: 'read',
                  freedom: 'medium',
                  kind: 'procedure',
                  sequence: 1,
                  success_criteria: ['Changes are inspected.'],
                  title: 'Inspect changes',
                },
              },
            ],
            key: 'instructions',
            slots: {},
          },
        ],
      },
      hash: 'sha256:skill',
      message: 'Add review-code Skill',
      parents: [],
      provenance: { method: 'workspace', schema_ref: { name: 't3x/skill' } },
      yops_log_ids: [],
    };
    hookMocks.loadCommits.mockResolvedValue([skillCommit]);
    hookMocks.loadOperations.mockResolvedValue({ commit_hash: skillCommit.hash, operations: [] });

    renderStateTab(null);

    await screen.findByText('Add review-code Skill');
    expect(screen.getAllByText('t3x/skill').length).toBeGreaterThan(0);
    expect(screen.getAllByText('t3x/skill').length).toBeGreaterThan(0);
    expect(screen.queryByText('adapter skill.document')).not.toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole('tab', { name: /Overview/ }), { button: 0 });
    expect(screen.getByRole('region', { name: 'Skill schema render' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'review-code' })).toBeInTheDocument();
  });

  it('routes Prompt commits to the Prompt reader with validation and YOp context', async () => {
    hookMocks.loadCommits.mockResolvedValue([PROMPT_COMMIT]);
    hookMocks.loadOperations.mockResolvedValue({
      commit_hash: PROMPT_COMMIT.hash,
      operations: [
        {
          created_at: '2026-07-30T08:00:00.000Z',
          id: 'op_prompt',
          model: null,
          source: 'source_chat',
          turn_hash: 'turn_prompt',
          yops: [
            {
              set: {
                path: 'messages/system_policy/template',
                value: 'Use source evidence only.',
              },
            },
          ],
        },
      ],
    });

    renderStateTab(PROMPT_VALIDATION);

    await screen.findByText('Add extract requirements Prompt');
    expect(screen.getAllByText('t3x/prompt').length).toBeGreaterThan(0);
    fireEvent.mouseDown(screen.getByRole('tab', { name: /Overview/ }), { button: 0 });
    expect(screen.getByRole('region', { name: 'Prompt schema render' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Messages' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getAllByText('messages/system_policy/template')).not.toHaveLength(0);
    expect(screen.getByText('01 SET')).toBeInTheDocument();
    expect(screen.getByText('Source Chat')).toBeInTheDocument();
  });

  it('renders unregistered schemas as an inspectable document instead of a generic card', async () => {
    const genericCommit: ApiCommit = {
      ...PRD_COMMIT,
      content: {
        relations: [],
        trees: [
          {
            children: [{ children: [], key: 'hostname', slots: { value: 'sensor-node-1' } }],
            key: 'device',
            slots: { platform: 'esphome' },
          },
        ],
      },
      hash: 'sha256:generic-state',
      message: 'Add device state',
      parents: [],
      provenance: { method: 'workspace', schema_ref: { name: 'vendor/device', version: 'v1' } },
      sources: [],
      yops_log_ids: [],
    };
    hookMocks.loadCommits.mockResolvedValue([genericCommit]);
    hookMocks.loadOperations.mockResolvedValue({
      commit_hash: genericCommit.hash,
      operations: [],
    });

    renderStateTab(null);

    await screen.findByText('Add device state');
    fireEvent.mouseDown(screen.getByRole('tab', { name: /Overview/ }), { button: 0 });
    expect(screen.getByText('Structured reader')).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /^Render/ })).toBeNull();
  });

  it('uses the Overview navigation when the selected branch has no commit', async () => {
    hookMocks.branchHeads = { main: null };
    hookMocks.loadCommits.mockResolvedValue([]);
    renderStateTab();

    await screen.findByText('No committed structure');
    expect(screen.queryByRole('group', { name: 'Structure format' })).toBeNull();
    expect(screen.getByRole('tablist', { name: 'State views' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Propose change' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'New branch' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Overview' }));
    expect(await screen.findByText('No commits yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Workspace' })).toHaveAttribute(
      'href',
      '/project/proj_test?tab=workspace-shell'
    );
  });

  it('switches to canonical YAML Code without exposing internal trees', async () => {
    renderStateTab();

    await screen.findByRole('region', { name: 'State structure' });
    fireEvent.mouseDown(screen.getByRole('tab', { name: /Structure/ }), { button: 0 });
    fireEvent.click(await screen.findByRole('button', { name: 'Code', exact: true }));

    const codeView = screen.getByRole('region', { name: 'State structure' });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Details', exact: true }));
    expect(within(codeView).getByText('prd:')).toBeInTheDocument();
    expect(codeView).toHaveTextContent('summary:');
    expect(codeView).toHaveTextContent('problem: "You: i need food and drink"');
    expect(codeView).not.toHaveTextContent('trees:');
    expect(codeView).not.toHaveTextContent('slots:');
    expect(within(codeView).queryByRole('button', { name: 'Copy' })).not.toBeInTheDocument();
    expect(within(codeView).queryByRole('button', { name: 'Download' })).not.toBeInTheDocument();
    expect(
      within(codeView).getByRole('complementary', { name: 'Source information' })
    ).toHaveTextContent('Canonical YAML');
    const codeScroller = within(codeView).getByRole('region', {
      name: 'Canonical YAML content',
    });
    expect(codeScroller).toHaveAttribute('tabindex', '0');
    const codeScrollArea = codeScroller.closest('[data-slot="state-scroll-area"]');
    expect(codeScrollArea).toHaveClass('min-h-0', 'flex-1');
    expect(codeScrollArea).toHaveAttribute('data-scroll-axes', 'both');
    expect(codeView.querySelector('code')).toBeInTheDocument();
    expect(within(codeView).getByText('problem:').parentElement).toHaveClass('whitespace-pre');
    expect(within(codeView).getByRole('heading', { name: 'State tree projection' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Version actions' }));
    fireEvent.click(screen.getByRole('button', { name: 'Export full State' }));
    expect(screen.getByRole('dialog', { name: 'Export State' })).toHaveTextContent(PRD_COMMIT.hash);
  });

  it('opens Canvas as a separate State mode without leaving the repository route', async () => {
    navigationMocks.search = 'view=canvas';
    renderStateTab();

    await screen.findByTestId('state-canvas-workspace');
    expect(screen.queryByRole('region', { name: 'State overview' })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Multi-commit state canvas' })).toHaveClass(
      'h-full',
      'min-h-0',
      'flex-1',
      'overflow-hidden'
    );
    expect(screen.getByTestId('state-canvas-workspace')).toHaveAttribute(
      'data-focused-branch',
      'main'
    );
    expect(screen.queryByRole('tab', { name: /Structure/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Snapshot/ }));

    expect(navigationMocks.router.replace).toHaveBeenLastCalledWith(
      '/t3x-dev/test-project?view=structure',
      {
        scroll: false,
      }
    );
    expect(screen.getByRole('tab', { name: /Structure/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('clarifies that an empty focused branch does not own commits shown on the all-branch canvas', async () => {
    hookMocks.loadCommits.mockResolvedValue([]);
    navigationMocks.search = 'view=canvas';
    renderStateTab();

    expect(await screen.findByRole('status')).toHaveTextContent('main has no HEAD commit.');
    expect(screen.getByRole('status')).toHaveTextContent(
      'Canvas shows the evolution of all branches'
    );
    expect(screen.getByRole('status')).toHaveTextContent('cannot serve as the main PR base');
  });

  it('passes a deep-linked commit to Canvas for selection and centering', async () => {
    navigationMocks.search = `view=canvas&branch=main&commit=${encodeURIComponent(PRD_COMMIT.hash)}`;

    renderStateTab();

    const canvas = await screen.findByTestId('state-canvas-workspace');
    expect(canvas).toHaveAttribute('data-focused-branch', 'main');
    expect(canvas).toHaveAttribute('data-focused-commit', PRD_COMMIT.hash);
    expect(screen.getByRole('link', { name: 'Back to State' })).toHaveAttribute(
      'href',
      `/t3x-dev/test-project?view=structure&branch=main&commit=${encodeURIComponent(PRD_COMMIT.hash)}`
    );
  });

  it('uses committed workspace draft operations when the commit has no stored YOps log', async () => {
    hookMocks.loadCommits.mockResolvedValue([{ ...PRD_COMMIT, parents: [], yops_log_ids: [] }]);
    hookMocks.loadOperations.mockResolvedValue({ commit_hash: PRD_COMMIT.hash, operations: [] });
    hookMocks.projectWorkspaces = [
      {
        baseCommitHash: null,
        id: 'workspace_prd_handoff',
        lastCommitHash: PRD_COMMIT.hash,
        outputTargets: [],
        projectId: 'proj_test',
        schemaBindings: [],
        schemaCandidate: { fields: [], summary: '' },
        schemaReview: { gaps: ['summary.audience'], summary: '', verdict: 'needs_review' },
        sourceBundle: [],
        status: 'committed',
        summary: 'Reviewed PRD workspace',
        targetBranch: 'feature/prd-audience',
        title: 'PRD audience handoff',
        updatedAt: '2026-07-09T08:01:00.000Z',
        yopsDraft: {
          id: 'draft:workspace_prd_handoff',
          operations: [
            {
              afterValue: 'You: i need food and drink',
              id: 'op_backend_1',
              op: 'set',
              path: 'prd/summary/problem',
              summary: 'Set summary.problem',
            },
            {
              afterValue: 'Office workers',
              id: 'op_backend_2',
              op: 'set',
              path: 'prd/summary/outcome',
              summary: 'Set summary.outcome',
            },
            {
              afterValue: 'Find food and drinks',
              id: 'op_backend_3',
              op: 'set',
              path: 'prd/requirements/0/title',
              summary: 'Set requirements.0.title',
            },
          ],
        },
      },
    ];

    renderStateTab(null);

    expect(
      await screen.findByRole('link', { name: 'PRD audience handoff committed' })
    ).toBeInTheDocument();
    expect(screen.getAllByText('01 SET')[0]).toBeInTheDocument();
    expect(screen.getAllByText('02 SET')[0]).toBeInTheDocument();
    expect(screen.getAllByText('03 SET')[0]).toBeInTheDocument();
    expect(screen.getAllByText('Validation pending').length).toBeGreaterThan(0);
    expect(screen.queryByText('Validated at HEAD')).not.toBeInTheDocument();
    expect(screen.queryByText('INITIAL CREATE')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Parent diff' })).not.toBeInTheDocument();
  });

  it('keeps validation gaps distinct from stored values for a read-only viewer', async () => {
    render(
      <ProjectStateTab
        initialView="structure"
        projectId="proj_test"
        projectName="Read only"
        validation={VALIDATION}
        canEditRepository={false}
        onRunValidation={vi.fn()}
      />
    );
    const tree = within(await screen.findByRole('region', { name: 'State structure' }));
    const field = tree.getByTitle('prd/summary/audience').closest('tr')!;
    expect(within(field).getByText('missing')).toBeVisible();
    expect(field).toHaveTextContent('""');
    expect(screen.queryByRole('button', { name: 'Run validation' })).toBeNull();
  });

  it('runs validation against the visible HEAD and ignores a stale validation result', async () => {
    const onRunValidation = vi.fn();
    render(
      <ProjectStateTab
        initialView="structure"
        canEditRepository
        onRunValidation={onRunValidation}
        projectId="proj_test"
        projectName="Test Project"
        validation={{ ...VALIDATION, commitHash: 'sha256:stale-commit' }}
      />
    );

    await screen.findByRole('link', { name: 'PRD audience handoff committed' });
    expect(screen.getAllByText('Validation pending').length).toBeGreaterThan(0);
    expect(screen.queryByText('Validated at HEAD')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Run validation' }));
    expect(onRunValidation).toHaveBeenCalledWith(PRD_COMMIT.hash, 't3x/prd');
  });

  it('does not reuse stale workspace gaps after the visible HEAD validates cleanly', async () => {
    hookMocks.projectWorkspaces = [
      {
        lastCommitHash: PRD_COMMIT.hash,
        schemaReview: { gaps: ['prd.summary.audience'] },
        status: 'committed',
        yopsDraft: { operations: [] },
      } as unknown as WorkspaceCandidate,
    ];

    renderStateTab({
      ...VALIDATION,
      gapCount: 0,
      gaps: [],
      ready: true,
      status: 'verified',
    });

    await screen.findByRole('link', { name: 'PRD audience handoff committed' });
    expect(screen.getAllByText('Validated at HEAD').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Run validation' })).not.toBeInTheDocument();
    expect(screen.queryByText('missing')).not.toBeInTheDocument();
  });

  it('keeps rendering committed state when operations are unavailable', async () => {
    hookMocks.loadOperations.mockRejectedValueOnce(new Error('operations unavailable'));

    renderStateTab();

    expect(
      await screen.findByRole('link', { name: 'PRD audience handoff committed' })
    ).toBeInTheDocument();
    expect(await screen.findByText('YOps log unavailable.')).toBeVisible();
    expect(screen.getAllByText('problem').length).toBeGreaterThan(0);
  });

  it('selects the visible DAG tip instead of trusting commit timestamp order', async () => {
    const parent = {
      ...PRD_COMMIT,
      committed_at: '2099-01-01T00:00:00.000Z',
      hash: 'sha256:parent',
      message: 'Timestamp-newer parent',
      parents: [],
    };
    const tip = {
      ...PRD_COMMIT,
      committed_at: '2026-01-01T00:00:00.000Z',
      hash: 'sha256:tip',
      message: 'Actual branch tip',
      parents: [parent.hash],
    };
    hookMocks.loadCommits.mockResolvedValue([parent, tip]);

    renderStateTab(null);

    expect(await screen.findByRole('link', { name: 'Actual branch tip' })).toBeInTheDocument();
    expect(screen.queryByText('Timestamp-newer parent')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(hookMocks.loadOperations).toHaveBeenCalledWith(tip.hash, 'proj_test');
    });
  });

  it('rejects commit rows that do not belong to the selected project', async () => {
    hookMocks.loadCommits.mockResolvedValue([{ ...PRD_COMMIT, project_id: 'proj_other' }]);

    renderStateTab();

    expect(
      await screen.findByText('Commit response does not match the selected project.')
    ).toBeInTheDocument();
    expect(screen.queryByText('PRD audience handoff committed')).not.toBeInTheDocument();
  });

  it('accepts merged ancestors with their origin branch and selects the merge tip despite clock skew', async () => {
    const source = {
      ...PRD_COMMIT,
      hash: 'sha256:source',
      branch: 'dev',
      parents: [],
      committed_at: '2099-01-01T00:00:00.000Z',
    };
    const merged = {
      ...PRD_COMMIT,
      hash: 'sha256:merged',
      message: 'Merged branch HEAD',
      parents: [PRD_COMMIT.hash, source.hash],
    };
    hookMocks.loadCommits.mockResolvedValue([source, merged, PRD_COMMIT]);
    renderStateTab(null);
    expect(await screen.findByRole('link', { name: 'Merged branch HEAD' })).toBeInTheDocument();
    // Change details load in a separate effect after the committed state is visible.
    await waitFor(() => {
      expect(hookMocks.loadOperations).toHaveBeenCalledWith(merged.hash, 'proj_test');
    });
    expect(
      screen.queryByText('Commit response does not match the selected project and branch.')
    ).not.toBeInTheDocument();
  });

  it('still rejects an unrelated foreign-branch commit in a branch history response', async () => {
    hookMocks.loadCommits.mockResolvedValue([
      PRD_COMMIT,
      { ...PRD_COMMIT, hash: 'sha256:unrelated', branch: 'dev', parents: [] },
    ]);
    renderStateTab(null);
    expect(
      await screen.findByText('Commit response does not match the selected project and branch.')
    ).toBeInTheDocument();
  });

  it('ignores stale Canvas data from another project', async () => {
    hookMocks.loadCommits.mockResolvedValue([]);
    useCanvasStore.setState({
      edges: [{ id: 'stale-edge', source: 'stale-parent', target: 'stale-commit' }],
      nodes: [
        {
          data: {
            branchName: 'stale-canvas-branch',
            branchType: 'branch',
            commitHash: 'sha256:stale-canvas-commit',
            commitStatus: 'committed',
            kind: 'unit',
            timestamp: '2026-07-01T00:00:00.000Z',
          },
          id: 'stale-commit',
          position: { x: 0, y: 0 },
          type: 'unit',
        },
      ],
      projectId: 'another-project',
    } as never);

    renderStateTab();

    expect(await screen.findByText('No committed structure')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'History' })).toHaveTextContent('History');
    expect(screen.queryByText('stale-canvas-branch')).not.toBeInTheDocument();
    expect(screen.queryByText(/stale-canvas-commit/)).not.toBeInTheDocument();

    expect(screen.queryByRole('complementary', { name: 'Selected node' })).not.toBeInTheDocument();
  });

  it('keeps an empty main branch selected instead of redirecting to another branch', async () => {
    hookMocks.loadCommits.mockResolvedValue([]);

    renderStateTab();

    expect(await screen.findByText('No committed structure')).toBeInTheDocument();
    expect(navigationMocks.router.replace).not.toHaveBeenCalled();
    expect(hookMocks.loadCommits).toHaveBeenCalledWith('proj_test', 'main', 100);
  });

  it('loads State from the registered branch pointer even when the commit was created elsewhere', async () => {
    const inheritedHead = { ...PRD_COMMIT, branch: 'feature/prd-audience' };
    hookMocks.branchHeads = { main: inheritedHead.hash };
    hookMocks.loadCommits.mockResolvedValue([]);
    hookMocks.loadCommit.mockResolvedValue(inheritedHead);

    renderStateTab();

    expect(
      await screen.findByRole('link', { name: 'PRD audience handoff committed' })
    ).toBeInTheDocument();
    expect(hookMocks.loadCommit).toHaveBeenCalledWith(inheritedHead.hash, 'proj_test');
    expect(navigationMocks.router.replace).not.toHaveBeenCalled();
  });

  it('reads a canonical branch path and keeps fixed commit actions on the stored branch', async () => {
    navigationMocks.pathname = '/t3x-dev/test-project/commits/42';
    const committed = { ...PRD_COMMIT, branch: 'feature/prd-audience' };
    hookMocks.loadCommit.mockResolvedValue(committed);
    const view = render(
      <ProjectStateTab
        projectId="proj_test"
        projectName="Test Project"
        repositoryPath="/t3x-dev/test-project"
        commitAddress={{ id: committed.hash, number: '42' }}
        canEditRepository
        initialView="structure"
      />
    );
    expect(
      await screen.findByRole('button', { name: /current branch feature\/prd-audience/ })
    ).toBeVisible();
    expect(screen.getByRole('link', { name: 'Propose change' })).toHaveAttribute(
      'href',
      '/t3x-dev/test-project/branches/feature%2Fprd-audience/workspace-shell?tool=propose&fromCommit=' +
        encodeURIComponent(committed.hash) +
        '&fromView=structure'
    );
    view.unmount();
    navigationMocks.pathname = '/t3x-dev/test-project/branches/feature%2Fprd-audience';
    navigationMocks.search = 'view=structure';
    hookMocks.loadCommits.mockResolvedValue([committed]);
    render(
      <ProjectStateTab
        projectId="proj_test"
        projectName="Test Project"
        repositoryPath="/t3x-dev/test-project"
      />
    );
    await waitFor(() =>
      expect(hookMocks.loadCommits).toHaveBeenLastCalledWith(
        'proj_test',
        'feature/prd-audience',
        100
      )
    );
    expect(screen.getByRole('link', { name: 'History' }).getAttribute('href')).toContain(
      '/branches/feature%2Fprd-audience/history?'
    );
  });

  it('switches its local read-only branch focus', async () => {
    const view = renderStateTab();

    await screen.findByRole('region', { name: 'State structure' });
    hookMocks.loadCommits.mockResolvedValueOnce([
      { ...PRD_COMMIT, branch: 'feature/prd-audience' },
    ]);
    fireEvent.click(screen.getByRole('button', { name: /Switch branches\/tags/ }));
    const branchMenu = screen.getByRole('menu', { name: 'Switch branches/tags' });
    fireEvent.click(
      within(branchMenu).getByRole('menuitemradio', { name: /feature\/prd-audience/ })
    );

    expect(navigationMocks.router.replace).toHaveBeenCalledWith(
      '/project/proj_test?branch=feature%2Fprd-audience',
      { scroll: false }
    );
    view.rerender(
      <ProjectStateTab
        initialView="structure"
        projectId="proj_test"
        projectName="Test Project"
        validation={VALIDATION}
      />
    );

    await waitFor(() => {
      expect(hookMocks.loadCommits).toHaveBeenLastCalledWith(
        'proj_test',
        'feature/prd-audience',
        100
      );
    });
    expect(screen.getByRole('link', { name: 'History' })).toHaveAttribute(
      'href',
      '/project/proj_test/history?returnTo=%2Fproject%2Fproj_test%3Fbranch%3Dfeature%252Fprd-audience&branch=feature%2Fprd-audience'
    );
  });

  it('clears stale commit actions while a newly selected branch is loading', async () => {
    const view = renderStateTab();

    await screen.findByRole('link', { name: 'PRD audience handoff committed' });
    hookMocks.loadCommits.mockReturnValueOnce(new Promise<ApiCommit[]>(() => {}));
    fireEvent.click(screen.getByRole('button', { name: /Switch branches\/tags/ }));
    fireEvent.click(
      within(screen.getByRole('menu', { name: 'Switch branches/tags' })).getByRole(
        'menuitemradio',
        { name: /feature\/prd-audience/ }
      )
    );
    view.rerender(
      <ProjectStateTab
        initialView="structure"
        projectId="proj_test"
        projectName="Test Project"
        validation={VALIDATION}
      />
    );

    await waitFor(() => {
      expect(hookMocks.loadCommits).toHaveBeenLastCalledWith(
        'proj_test',
        'feature/prd-audience',
        100
      );
    });
    expect(screen.getByText('Loading state')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open commit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Parent diff' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'History' })).toHaveAttribute(
      'href',
      '/project/proj_test/history?returnTo=%2Fproject%2Fproj_test%3Fbranch%3Dfeature%252Fprd-audience&branch=feature%2Fprd-audience'
    );
  });

  it('shows branch load failure with retry instead of falling back to empty State', async () => {
    hookMocks.branchesError = 'Branch service offline';
    renderStateTab();
    expect(screen.getByText(/Branch list unavailable/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Retry branches' }));
    expect(hookMocks.refreshBranches).toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.getAllByText(/Branch service offline/).length).toBeGreaterThan(0)
    );
    expect(hookMocks.loadCommits).not.toHaveBeenCalled();
  });
});
