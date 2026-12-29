// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkspaceSnapshotReview } from '@/components/workspaces/WorkspaceSnapshotReview';
import { useWorkspaceReviewSnapshot } from '@/hooks/workspaces/useWorkspaceReviewSnapshot';

const replace = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());
const route = vi.hoisted(() => ({ query: 'reviewPane=yaml', pathname: '/project/proj_1' }));
beforeEach(() => {
  localStorage.clear();
  route.query = 'reviewPane=yaml';
  route.pathname = '/project/proj_1';
  replace.mockClear();
});
vi.mock('next/navigation', () => ({
  usePathname: () => route.pathname,
  useRouter: () => ({ replace, push }),
  useSearchParams: () => new URLSearchParams(route.query),
}));

vi.mock('@/hooks/workspaces/useWorkspaceReviewSnapshot', () => ({
  useWorkspaceReviewSnapshot: vi.fn(),
}));

vi.mock('@/components/workspaces/ChangeReviewChanges', () => ({
  ChangeReviewChanges: () => <section aria-label="Changes" />,
}));

vi.mock('@/components/workspaces/ChangeDecisionPanel', () => ({
  ChangeDecisionPanel: ({
    onDecide,
    commitBlocker,
    renderLayout,
    busy,
    checksHref,
    outOfDate,
  }: {
    onDecide: (outcome: 'accepted' | 'overridden' | 'rejected', reason?: string) => void;
    commitBlocker?: string;
    renderLayout?: (parts: { facts: React.ReactNode; primary: React.ReactNode }) => React.ReactNode;
    busy?: boolean;
    checksHref?: string;
    outOfDate?: string;
  }) => {
    const facts = (
      <>
        <a href={checksHref}>View run</a>
        {outOfDate}
      </>
    );
    const button = (
      <button
        disabled={Boolean(commitBlocker) || busy}
        title={commitBlocker}
        onClick={() => onDecide('accepted')}
        type="button"
      >
        Approve and commit
      </button>
    );
    return renderLayout ? (
      renderLayout({ facts, primary: button })
    ) : (
      <>
        {facts}
        {button}
      </>
    );
  },
}));

function snapshotResponse() {
  return {
    can_request_accept: true,
    can_request_reject: true,
    can_request_override: false,
    snapshot_id: 'rvs_88888888888888888888888888888888',
    snapshot_digest: `sha256:${'8'.repeat(64)}`,
    project_id: 'proj_1',
    workspace_id: 'workspace_prd_handoff',
    transition_id: `trn_${'1'.repeat(32)}`,
    review_digest: `sha256:${'9'.repeat(64)}`,
    supersedes_snapshot_id: null,
    supersedes_snapshot_digest: null,
    snapshot: {
      schema: 't3x.application/review-snapshot/v1',
      version: 1,
      snapshotId: 'rvs_88888888888888888888888888888888',
      snapshotDigest: `sha256:${'8'.repeat(64)}`,
      createdAt: '2026-08-17T00:00:00.000Z',
      projectId: 'proj_1',
      workspaceId: 'workspace_prd_handoff',
      transitionId: `trn_${'1'.repeat(32)}`,
      review: { precondition: { refName: 'feature/release', workspaceRevision: 3 } },
      transition: {
        mode: 'transition',
        capabilities: {
          accept: { disposition: 'allowed', reasons: [] },
          override: { disposition: 'denied', reasons: [] },
          reject: { disposition: 'allowed', reasons: [] },
        },
        checks: {
          objectIntegrity: 'verified',
          replay: { observation: 'observed', outcomes: ['verified'] },
          validation: { runs: [] },
          runner: { observation: 'no_statement_observed', runs: [] },
          humanConfirmation: { observation: 'no_statement_observed', runs: [] },
        },
        change: {
          base: { digest: `sha256:${'a'.repeat(64)}` },
          result: { digest: `sha256:${'b'.repeat(64)}` },
          operations: [{ op: 'set' }, { op: 'set' }],
        },
        claims: {
          intent: { mode: 'authored', value: 'Cut log noise' },
          rationale: { mode: 'unspecified' },
        },
      },
    },
    change_projection: {
      schema: 't3x.application/change-projection/v1',
      version: 1,
      authoritative: false,
      source: {
        kind: 'review_snapshot',
        snapshotId: 'rvs_88888888888888888888888888888888',
        snapshotDigest: `sha256:${'8'.repeat(64)}`,
        snapshotCreatedAt: '2026-08-17T00:00:00.000Z',
      },
      projectId: 'proj_1',
      workspaceId: 'workspace_prd_handoff',
      transitionId: `trn_${'1'.repeat(32)}`,
      title: 'Reduce device log volume',
      status: 'reviewing',
    },
    created_at: '2026-08-17T00:00:00.000Z',
  };
}

describe('WorkspaceSnapshotReview', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps loading and unavailable snapshots out of the empty-change state', () => {
    const controller = {
      decide: vi.fn(),
      load: vi.fn(),
      overrideReason: '',
      setOverrideReason: vi.fn(),
      state: { data: null, deciding: false, error: null, loading: true },
    };
    vi.mocked(useWorkspaceReviewSnapshot).mockReturnValue(controller);
    const snapshot = (
      <WorkspaceSnapshotReview
        projectId="proj_1"
        snapshotId="rvs_88888888888888888888888888888888"
        workspaceId="workspace_prd_handoff"
      />
    );
    const { rerender } = render(snapshot);
    expect(screen.getByText('Loading change review…')).toBeVisible();
    expect(screen.getByRole('region', { name: 'Review checks and actions' })).toBeVisible();
    vi.mocked(useWorkspaceReviewSnapshot).mockReturnValue({
      ...controller,
      state: { ...controller.state, loading: false, error: 'Offline', latestUnavailable: true },
    });
    rerender(<div>{snapshot}</div>);
    expect(screen.getByRole('alert', { name: 'Fixed Review unavailable' })).toHaveTextContent(
      'Use Refresh to try loading this fixed snapshot again.'
    );
    expect(screen.queryByText('No Content or Schema changes available to review.')).toBeNull();
  });

  it('keeps a fixed chat reference read-only even if the account can decide a Review', () => {
    const onReturn = vi.fn();
    const decide = vi.fn();
    const data = snapshotResponse();
    vi.mocked(useWorkspaceReviewSnapshot).mockReturnValue({
      decide,
      load: vi.fn(),
      overrideReason: '',
      setOverrideReason: vi.fn(),
      state: { data: data as never, deciding: false, error: null, loading: false },
    });
    render(
      <WorkspaceSnapshotReview
        projectId={data.project_id}
        workspaceId={data.workspace_id}
        snapshotId={data.snapshot_id}
        tool={{ hidden: false, onReturn }}
      />
    );
    expect(useWorkspaceReviewSnapshot).toHaveBeenCalledWith(
      data.project_id,
      data.workspace_id,
      data.snapshot_id,
      'workspace'
    );
    expect(screen.queryByRole('button', { name: 'Approve and commit' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back to chat' }));
    expect(onReturn).toHaveBeenCalledOnce();
    expect(decide).not.toHaveBeenCalled();
  });

  it('loads a stored ReviewSnapshot into the Changes decision view', async () => {
    const decide = vi.fn();
    const load = vi.fn();
    vi.mocked(useWorkspaceReviewSnapshot).mockReturnValue({
      decide,
      load,
      overrideReason: '',
      setOverrideReason: vi.fn(),
      state: { data: snapshotResponse() as never, deciding: false, error: null, loading: false },
    });

    render(
      <WorkspaceSnapshotReview
        projectId="proj_1"
        snapshotId="rvs_88888888888888888888888888888888"
        workspaceId="workspace_prd_handoff"
      />
    );

    expect(await screen.findByRole('heading', { name: 'Review' })).toBeInTheDocument();
    const checks = new URL(
      screen.getByRole('link', { name: 'View run' }).getAttribute('href')!,
      'http://localhost'
    );
    const back = new URL(checks.searchParams.get('returnTo')!, 'http://localhost');
    expect(back.searchParams.get('reviewSnapshot')).toBe('rvs_88888888888888888888888888888888');
    expect(back.searchParams.get('reviewPane')).toBe('yaml');
    expect(screen.queryByRole('link', { name: 'View History' })).not.toBeInTheDocument();
    expect(decide).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'Edit in Classic workspace' })).toHaveAttribute(
      'href',
      '/project/proj_1?tab=workspaces&workspace=workspace_prd_handoff&workspaceMode=compose&branch=feature%2Frelease'
    );
    expect(screen.getByRole('main')).toHaveTextContent('Needs decision');
    expect(screen.getAllByText('Unavailable for this revision.')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Approve and commit' }));
    expect(decide).toHaveBeenCalledWith('accepted', undefined);
    expect(useWorkspaceReviewSnapshot).toHaveBeenCalledWith(
      'proj_1',
      'workspace_prd_handoff',
      'rvs_88888888888888888888888888888888',
      'link'
    );
  });

  it('keeps all saved changes, removals and their original evidence readable after the branch moves', () => {
    const data = snapshotResponse();
    Object.assign(data.snapshot.review.precondition, { refHead: 'H1' });
    const schema = { status: 'unbound', schemaHash: null, definition: null, bindings: [] };
    Object.assign(data, {
      schema_review: {
        base: schema,
        draft: schema,
        baseContent: { timeout: 10, obsolete: 'Retire me' },
        draftContent: { timeout: 30, offline: 'View offline' },
        changes: [],
        actionCount: 4,
      },
    });
    const decide = vi.fn();
    vi.mocked(useWorkspaceReviewSnapshot).mockReturnValue({
      decide,
      load: vi.fn(),
      overrideReason: '',
      setOverrideReason: vi.fn(),
      state: { data: data as never, deciding: false, loading: false, error: null },
    });
    const onEdit = vi.fn();
    const pane = (staleReason?: string) => (
      <WorkspaceSnapshotReview
        projectId="proj_1"
        workspaceId={data.workspace_id}
        snapshotId={data.snapshot_id}
        reviewNumber="17"
        tool={{
          hidden: false,
          onEdit,
          staleReason,
          target: {
            snapshotId: data.snapshot_id,
            refName: 'feature/release',
            refHead: 'H1',
            baseDigest: 'H1',
            workspaceRevision: 3,
            compositionRevision: 3,
          },
        }}
      />
    );
    const rendered = render(pane());
    const region = screen.getByRole('region', { name: 'Review · #17' });
    expect(region).toHaveTextContent('Review #17 · feature/release · 3 changes');
    for (const path of ['timeout', 'obsolete', 'offline'])
      expect(screen.getByRole('button', { name: 'Inspect ' + path })).toBeVisible();
    const inspect = screen.getByRole('button', { name: 'Inspect timeout' });
    const field = inspect.closest('li')!;
    // The values read without opening the row.
    expect(field).toHaveTextContent('~10→30');
    expect(inspect).toHaveAccessibleDescription(/10.*30/);
    expect(inspect).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(inspect);
    expect(inspect).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Approve and commit' })).toBeEnabled();
    rendered.rerender(pane('The target branch has moved.'));
    expect(screen.getByRole('alert')).toHaveTextContent('The target branch has moved.');
    expect(field).toHaveTextContent('~10→30');
    expect(screen.getByRole('button', { name: 'Approve and commit' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Edit draft' }));
    expect(onEdit).toHaveBeenCalledOnce();
    expect(decide).not.toHaveBeenCalled();
  });

  it('refreshes the same immutable snapshot explicitly', async () => {
    const load = vi.fn();
    vi.mocked(useWorkspaceReviewSnapshot).mockReturnValue({
      decide: vi.fn(),
      load,
      overrideReason: '',
      setOverrideReason: vi.fn(),
      state: { data: snapshotResponse() as never, deciding: false, error: null, loading: false },
    });

    render(
      <WorkspaceSnapshotReview
        projectId="proj_1"
        snapshotId="rvs_88888888888888888888888888888888"
        workspaceId="workspace_prd_handoff"
      />
    );

    await screen.findByRole('heading', { name: 'Review' });
    fireEvent.click(screen.getByRole('button', { name: /Refresh/ }));
    await waitFor(() => expect(load).toHaveBeenCalledOnce());
  });
});

it.each([
  { branch: 'main', workspace: 'workspace_branch:main' },
  { branch: 'feature/release', workspace: 'workspace_branch:feature%2Frelease' },
  { branch: 'main', workspace: 'workspace_branch:main:human:owner%231', owner: 'owner#1' },
])('returns from a fixed Review to the branch Shell for $workspace', ({
  branch,
  workspace,
  owner,
}) => {
  if (owner) localStorage.setItem('t3x-user', JSON.stringify({ id: owner }));
  route.pathname = '/owner/repo/reviews/1';
  const data = snapshotResponse();
  data.workspace_id = data.snapshot.workspaceId = workspace;
  data.snapshot.review.precondition.refName = branch;
  vi.mocked(useWorkspaceReviewSnapshot).mockReturnValue({
    decide: vi.fn(),
    load: vi.fn(),
    overrideReason: '',
    setOverrideReason: vi.fn(),
    state: { data: data as never, deciding: false, error: null, loading: false },
  });
  render(
    <WorkspaceSnapshotReview
      projectId="proj_1"
      reviewNumber="1"
      workspaceId={data.workspace_id}
      snapshotId={data.snapshot_id}
    />
  );
  const shell =
    branch === 'main'
      ? '/owner/repo/workspace-shell'
      : '/owner/repo/branches/feature%2Frelease/workspace-shell';
  expect(screen.getByRole('link', { name: 'Open Workspace' })).toHaveAttribute('href', shell);
});

it('keeps the original Review and links the committed result without offering State navigation', () => {
  route.pathname = '/owner/repo/workspaces';
  const data = snapshotResponse();
  data.snapshot.snapshotId = 'rvs_old';
  const later = snapshotResponse();
  later.snapshot.snapshotId = 'rvs_committed';
  Object.assign(later.snapshot, { objects: { commit: { digest: 'sha256:committed' } } });
  vi.mocked(useWorkspaceReviewSnapshot).mockReturnValue({
    decide: vi.fn(),
    load: vi.fn(),
    overrideReason: '',
    setOverrideReason: vi.fn(),
    state: {
      data: data as never,
      laterResult: later as never,
      deciding: false,
      error: null,
      loading: false,
    },
  });
  render(
    <WorkspaceSnapshotReview
      projectId="proj_1"
      workspaceId="workspace_prd_handoff"
      snapshotId="rvs_old"
    />
  );
  expect(screen.queryByRole('link', { name: /View State/i })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Approve and commit' })).not.toBeInTheDocument();
  const delivery = new URL(
    screen.getByRole('link', { name: 'Open Delivery' }).getAttribute('href')!,
    'http://localhost'
  );
  expect(delivery.searchParams.get('workspaceTool')).toBe('delivery');
  expect(delivery.searchParams.get('returnTo')).toContain('reviewSnapshot=rvs_old');
  const history = new URL(
    screen.getByRole('link', { name: 'View in History' }).getAttribute('href')!,
    'http://localhost'
  );
  expect(history.searchParams.get('commit')).toBe('sha256:committed');
  const run = new URL(
    screen.getByRole('link', { name: 'View run' }).getAttribute('href')!,
    'http://localhost'
  );
  expect(run.pathname).toBe('/owner/repo/checks/review%3Arvs_old');
  expect(run.searchParams.get('returnTo')).toContain('reviewSnapshot=rvs_old');
  expect(replace).not.toHaveBeenCalled();
});

it('keeps the complete frozen Schema and content visible without loading a newer Draft for comparison', () => {
  const data = snapshotResponse();
  Object.assign(data, {
    schema_review: {
      schema: 't3x.application/workspace-schema-review/v1',
      base: { status: 'unbound', schemaHash: null, definition: null, bindings: [] },
      draft: {
        status: 'bound',
        schemaHash: `sha256:${'a'.repeat(64)}`,
        definition: { nodes: { advantage: {} } },
        bindings: [],
      },
      actionCount: 2,
      changes: [{ kind: 'ADD', path: 'nodes.advantage', summary: 'Contract path added.' }],
      baseContent: {},
      draftContent: { title: 'Frozen complete Draft' },
    },
  });
  vi.mocked(useWorkspaceReviewSnapshot).mockReturnValue({
    decide: vi.fn(),
    load: vi.fn(),
    overrideReason: '',
    setOverrideReason: vi.fn(),
    state: { data: data as never, deciding: false, loading: false, error: null },
  });
  const rendered = render(
    <WorkspaceSnapshotReview
      projectId="proj_1"
      workspaceId="workspace_prd_handoff"
      snapshotId={data.snapshot_id}
    />
  );
  expect(screen.getByRole('button', { name: 'Approve and commit' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Approve and commit' })).toHaveAttribute(
    'title',
    expect.stringContaining('no conclusive validation result')
  );
  expect(screen.getByRole('region', { name: 'Reviewed Content' })).toHaveTextContent(
    'Frozen complete Draft'
  );
  fireEvent.click(screen.getByRole('button', { name: 'Schema', exact: true }));
  expect(screen.getByRole('region', { name: 'Reviewed Schema' })).toHaveTextContent('advantage');
  fireEvent.click(screen.getByRole('button', { name: 'Structure', exact: true }));
  route.query = 'reviewPane=changes';
  rendered.rerender(
    <WorkspaceSnapshotReview
      projectId="proj_1"
      workspaceId="workspace_prd_handoff"
      snapshotId={data.snapshot_id}
    />
  );
  expect(screen.getByRole('table', { name: 'Schema field changes' })).toHaveTextContent(
    'advantage'
  );
  expect(screen.getByRole('button', { name: 'Inspect nodes/advantage' })).toBeInTheDocument();
});

it.each([
  '//elsewhere.test',
  'https://elsewhere.test',
  '/owner/another/checks',
  '/owner/repo/../another',
  '/owner/repo/%2e%2e/another',
])('keeps a shared snapshot read-only and rejects an unrelated return path %s', (returnTo) => {
  route.pathname = '/owner/repo/reviews/23';
  route.query = new URLSearchParams({ returnTo }).toString();
  const data = snapshotResponse();
  vi.mocked(useWorkspaceReviewSnapshot).mockReturnValue({
    decide: vi.fn(),
    load: vi.fn(),
    overrideReason: '',
    setOverrideReason: vi.fn(),
    state: {
      data: data as never,
      deciding: false,
      error: null,
      loading: false,
      projectEvidenceOnly: true,
    },
  });
  render(
    <WorkspaceSnapshotReview
      projectId={data.project_id}
      workspaceId={data.workspace_id}
      snapshotId={data.snapshot_id}
      reviewNumber="23"
    />
  );
  expect(screen.getByRole('region', { name: 'Changes' })).toBeVisible();
  expect(screen.getByText(/shared Run includes the recorded operations/)).toBeVisible();
  expect(
    screen.queryByRole('link', {
      name: /Back to source|Compose|Current draft|Workspace check history/,
    })
  ).toBeNull();
  expect(screen.queryByRole('button', { name: /Approve and commit|Edit draft/ })).toBeNull();
  expect(screen.getByRole('link', { name: 'View run' })).toHaveAttribute(
    'href',
    expect.stringContaining('/owner/repo/checks/review-23')
  );
});

it('shows loading instead of a confirmed empty Review before the snapshot arrives', () => {
  vi.mocked(useWorkspaceReviewSnapshot).mockReturnValue({
    decide: vi.fn(),
    load: vi.fn(),
    overrideReason: '',
    setOverrideReason: vi.fn(),
    state: { data: null, deciding: false, loading: true, error: null },
  });
  render(
    <WorkspaceSnapshotReview
      projectId="proj_1"
      workspaceId="workspace_prd_handoff"
      snapshotId="rvs_1"
    />
  );
  expect(screen.getByText('Loading change review…')).toBeVisible();
  expect(screen.queryByText('No Content or Schema changes available to review.')).toBeNull();
  expect(screen.getByRole('region', { name: 'Review checks and actions' })).toBeVisible();
});

it('keeps recovery explicit on a stale decision and disables actions during refresh', () => {
  const data = snapshotResponse();
  vi.mocked(useWorkspaceReviewSnapshot).mockReturnValue({
    decide: vi.fn(),
    load: vi.fn(),
    overrideReason: '',
    setOverrideReason: vi.fn(),
    state: {
      data: data as never,
      deciding: false,
      loading: true,
      error: 'Workspace revision changed',
    },
  });
  render(
    <WorkspaceSnapshotReview
      projectId="proj_1"
      workspaceId="workspace_prd_handoff"
      snapshotId={data.snapshot_id}
    />
  );
  expect(screen.getByRole('alert')).toHaveTextContent('Workspace revision changed');
  expect(screen.getByText('Checking for a decision update…')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Approve and commit' })).toBeDisabled();
  const recovery = new URL(
    screen
      .getByRole('link', { name: 'open the current draft and prepare a new review' })
      .getAttribute('href')!,
    'http://localhost'
  );
  expect(recovery.searchParams.get('workspace')).toBe('workspace_prd_handoff');
  expect(recovery.searchParams.has('reviewSnapshot')).toBe(false);
});

it('keeps the fixed Review visible and offers refresh when its decision update fails', () => {
  const data = snapshotResponse();
  const load = vi.fn();
  vi.mocked(useWorkspaceReviewSnapshot).mockReturnValue({
    decide: vi.fn(),
    load,
    overrideReason: '',
    setOverrideReason: vi.fn(),
    state: {
      data: data as never,
      deciding: false,
      loading: false,
      latestUnavailable: true,
      error: 'Offline',
    },
  });
  render(
    <WorkspaceSnapshotReview
      projectId="proj_1"
      workspaceId="workspace_prd_handoff"
      snapshotId={data.snapshot_id}
    />
  );
  expect(screen.getByRole('heading', { name: 'Review' })).toBeVisible();
  expect(
    screen.getByRole('alert', { name: 'Could not refresh decision status' })
  ).toHaveTextContent('You can still read this snapshot and its recorded checks.');
  expect(screen.getByRole('button', { name: 'Approve and commit' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(load).toHaveBeenCalledOnce();
});

it('rechecks the branch without replacing edits and distinguishes acceptance from a failed commit', () => {
  const data = snapshotResponse();
  const refreshDraft = vi.fn().mockResolvedValue(undefined);
  vi.mocked(useWorkspaceReviewSnapshot).mockReturnValue({
    decide: vi.fn(),
    load: vi.fn(),
    overrideReason: '',
    setOverrideReason: vi.fn(),
    state: {
      data: {
        ...data,
        recorded_outcome: { outcome: 'accepted', decision_digest: 'sha256:' + 'a'.repeat(64) },
      } as never,
      staleReview: true,
      deciding: false,
      loading: false,
      error: null,
    },
  });
  const pane = (syncRequired: boolean) => (
    <WorkspaceSnapshotReview
      projectId={data.project_id}
      workspaceId={data.workspace_id}
      snapshotId={data.snapshot_id}
      tool={{
        hidden: false,
        onEdit: vi.fn(),
        refreshDraft,
        syncRequired,
        target: {
          snapshotId: data.snapshot_id,
          refName: 'main',
          refHead: 'H1',
          baseDigest: 'H1',
          workspaceRevision: 3,
          compositionRevision: 3,
        },
      }}
    />
  );
  const rendered = render(pane(false));
  expect(refreshDraft).toHaveBeenCalledWith(true);
  expect(screen.getByText(/This Review is out of date/)).toBeVisible();
  rendered.rerender(pane(true));
  expect(screen.getByText(/No commit was made. Your Draft is preserved/)).toBeVisible();
  expect(screen.queryByText(/Accepted. No commit/)).toBeNull();
  expect(screen.queryByRole('link', { name: 'View in History' })).toBeNull();
});

it('keeps the confirmed commit visible alongside a failed latest-status refresh', () => {
  const data = snapshotResponse();
  const commit = 'sha256:' + 'c'.repeat(64);
  vi.mocked(useWorkspaceReviewSnapshot).mockReturnValue({
    decide: vi.fn(),
    load: vi.fn(),
    overrideReason: '',
    setOverrideReason: vi.fn(),
    state: {
      data: {
        ...data,
        recorded_outcome: {
          outcome: 'accepted',
          decision_digest: 'sha256:' + 'a'.repeat(64),
          commit_digest: commit,
        },
      } as never,
      deciding: false,
      loading: false,
      latestUnavailable: true,
      error: 'Offline',
    },
  });
  render(
    <WorkspaceSnapshotReview
      projectId={data.project_id}
      workspaceId={data.workspace_id}
      snapshotId={data.snapshot_id}
    />
  );
  expect(screen.getByRole('alert', { name: 'Could not refresh decision status' })).toBeVisible();
  expect(screen.getByText(/^Committed/)).toBeVisible();
  expect(
    new URL(
      screen.getByRole('link', { name: 'View in History' }).getAttribute('href')!,
      'http://localhost'
    ).searchParams.get('commit')
  ).toBe(commit);
});

it('reviews Schema and content in one Workspace snapshot without changing its address', () => {
  const data = snapshotResponse();
  data.snapshot.snapshotId = 'rvs_schema_decided';
  Object.assign(data, {
    schema_review: {
      schema: 't3x.application/workspace-schema-review/v1',
      base: { status: 'unbound', schemaHash: null, definition: null, bindings: [] },
      draft: {
        status: 'bound',
        schemaHash: 'sha256:draft',
        definition: { nodes: { item: {} } },
        bindings: [],
      },
      changes: [{ kind: 'ADD', path: 'nodes.item', summary: 'Item added' }],
      actionCount: 2,
      contentValidation: 'not_applicable',
      baseContent: {},
      draftContent: { unrelated: 'Also in this decision' },
    },
  });
  const decide = vi.fn();
  vi.mocked(useWorkspaceReviewSnapshot).mockReturnValue({
    decide,
    load: vi.fn(),
    overrideReason: '',
    setOverrideReason: vi.fn(),
    state: { data: data as never, deciding: false, loading: false, error: null },
  });
  render(
    <WorkspaceSnapshotReview
      projectId="proj_1"
      workspaceId="workspace_prd_handoff"
      snapshotId="rvs_schema_decided"
    />
  );
  expect(screen.getByRole('region', { name: 'Workspace Review' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Schema', exact: true }));
  expect(screen.getByRole('region', { name: 'Schema review' })).toHaveTextContent('item:');
  fireEvent.click(screen.getByRole('button', { name: 'Content', exact: true }));
  expect(screen.getByText(/Also in this decision/)).toBeVisible();
  expect(replace).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Approve and commit' }));
  expect(decide).toHaveBeenCalledWith('accepted', undefined);
});

it('restores the same Workspace view preference in a snapshot and respects an explicit URL', () => {
  const data = snapshotResponse();
  const key = 't3x.workspace-view:proj_1:workspace_prd_handoff:review';
  localStorage.setItem(key, 'yaml');
  route.query = '';
  vi.mocked(useWorkspaceReviewSnapshot).mockReturnValue({
    decide: vi.fn(),
    load: vi.fn(),
    overrideReason: '',
    setOverrideReason: vi.fn(),
    state: { data: data as never, deciding: false, loading: false, error: null },
  });
  const ui = (
    <WorkspaceSnapshotReview
      projectId="proj_1"
      workspaceId="workspace_prd_handoff"
      snapshotId={data.snapshot_id}
    />
  );
  const rendered = render(ui);
  expect(screen.getByRole('button', { name: 'YAML', exact: true })).toHaveAttribute(
    'aria-current',
    'page'
  );
  route.query = 'reviewPane=changes';
  rendered.rerender(
    <WorkspaceSnapshotReview
      projectId="proj_1"
      workspaceId="workspace_prd_handoff"
      snapshotId={data.snapshot_id}
    />
  );
  expect(screen.getByRole('button', { name: 'Structure', exact: true })).toHaveAttribute(
    'aria-current',
    'page'
  );
  const replacePane = vi.spyOn(window.history, 'replaceState');
  fireEvent.click(screen.getByRole('button', { name: 'Preview', exact: true }));
  expect(localStorage.getItem(key)).toBe('rendered');
  const [, , url] = replacePane.mock.lastCall!;
  expect((url as URL).searchParams.get('reviewPane')).toBe('rendered');
  replacePane.mockRestore();
  rendered.unmount();
  route.query = '';
  render(ui);
  expect(screen.getByRole('button', { name: 'Preview', exact: true })).toHaveAttribute(
    'aria-current',
    'page'
  );
  expect(
    screen.getByText('The complete content is unavailable for this revision.')
  ).toBeInTheDocument();
});

it.each([
  ['draft', 'The draft has changed since this review was prepared.'],
  ['branch', 'The branch has moved since this review was prepared.'],
] as const)('replaces approval with the current draft once the %s moves on', (outdated, text) => {
  const data = { ...snapshotResponse(), outdated };
  vi.mocked(useWorkspaceReviewSnapshot).mockReturnValue({
    decide: vi.fn(),
    load: vi.fn(),
    overrideReason: '',
    setOverrideReason: vi.fn(),
    state: { data: data as never, deciding: false, error: null, loading: false },
  });
  render(
    <WorkspaceSnapshotReview
      projectId="proj_1"
      workspaceId="workspace_prd_handoff"
      snapshotId={data.snapshot_id}
    />
  );
  expect(screen.getByText(new RegExp(text))).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Approve and commit' })).not.toBeInTheDocument();
  expect(screen.queryByText('Ready to commit')).not.toBeInTheDocument();
  const link = screen.getByRole('link', { name: 'Open current draft' });
  expect(link.getAttribute('href')).not.toContain('reviewSnapshot');
});

it('lists the Schema changes below the content changes, closed until they are opened', () => {
  route.query = 'reviewPane=changes';
  const data = snapshotResponse();
  Object.assign(data, {
    schema_review: {
      base: { status: 'unbound', schemaHash: null, definition: null, bindings: [] },
      draft: { status: 'bound', schemaHash: 'sha256:draft', definition: {}, bindings: [] },
      changes: [{ kind: 'ADD', path: 'nodes.item', summary: 'Item added' }],
      actionCount: 1,
      contentValidation: 'not_applicable',
      baseContent: {},
      draftContent: { title: 'Kyoto' },
    },
  });
  vi.mocked(useWorkspaceReviewSnapshot).mockReturnValue({
    decide: vi.fn(),
    load: vi.fn(),
    overrideReason: '',
    setOverrideReason: vi.fn(),
    state: { data: data as never, deciding: false, error: null, loading: false },
  });
  render(
    <WorkspaceSnapshotReview
      projectId="proj_1"
      workspaceId="workspace_prd_handoff"
      snapshotId={data.snapshot_id}
    />
  );
  expect(screen.getByRole('button', { name: 'Inspect title' })).toBeVisible();
  const summary = screen.getByText('Schema · 1 change');
  expect(screen.getByText('nodes.item')).not.toBeVisible();
  fireEvent.click(summary);
  expect(screen.getByText('nodes.item')).toBeVisible();
});

it.each([
  ['Update Title in Trip', false],
  ['Edit Title in Trip', false],
  ['Add 9 fields in 4 places', false],
  ['Kyoto suits the children better', true],
])('shows the reason "%s" only when a person or agent wrote it', (value, shown) => {
  route.query = 'reviewPane=changes';
  const data = snapshotResponse();
  Object.assign(data.snapshot.transition.claims, { rationale: { mode: 'authored', value } });
  const schema = { status: 'unbound', schemaHash: null, definition: null, bindings: [] };
  Object.assign(data, {
    schema_review: {
      base: schema,
      draft: schema,
      changes: [],
      actionCount: 1,
      baseContent: { trip: { title: 'Osaka' } },
      draftContent: { trip: { title: 'Kyoto' } },
    },
  });
  vi.mocked(useWorkspaceReviewSnapshot).mockReturnValue({
    decide: vi.fn(),
    load: vi.fn(),
    overrideReason: '',
    setOverrideReason: vi.fn(),
    state: { data: data as never, deciding: false, error: null, loading: false },
  });
  render(
    <WorkspaceSnapshotReview
      projectId="proj_1"
      workspaceId="workspace_prd_handoff"
      snapshotId={data.snapshot_id}
    />
  );
  expect(screen.getByRole('heading', { level: 1, name: 'Trip' })).toBeVisible();
  expect(screen.queryAllByText(value)).toHaveLength(shown ? 1 : 0);
});

it.each([
  undefined,
  'draft',
] as const)("leads nowhere into someone else's draft (outdated: %s)", (outdated) => {
  route.pathname = '/owner/repo/reviews/23';
  route.query = '';
  vi.mocked(useWorkspaceReviewSnapshot).mockReturnValue({
    decide: vi.fn(),
    load: vi.fn(),
    overrideReason: '',
    setOverrideReason: vi.fn(),
    state: {
      data: { ...snapshotResponse(), shared: true, outdated } as never,
      deciding: false,
      error: null,
      loading: false,
    },
  });
  render(
    <WorkspaceSnapshotReview
      projectId="proj_1"
      workspaceId="workspace_prd_handoff"
      snapshotId="rvs_88888888888888888888888888888888"
      reviewNumber="23"
    />
  );
  expect(
    screen.queryByRole('link', {
      name: /Open Workspace|Classic workspace|current draft|check history|Delivery/,
    })
  ).toBeNull();
  const approve = screen.queryByRole('button', { name: 'Approve and commit' });
  if (outdated) {
    expect(approve).toBeNull();
    expect(screen.getByText(/Its author needs to send a new review/)).toBeVisible();
  } else expect(approve).toBeEnabled();
});
