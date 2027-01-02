// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
  configurable: true,
  value: vi.fn(),
});

import { clearQueryCache } from '@/hooks/shared/useQuery';

const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
const branchInventory = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/shared/useBranches', () => ({ useBranches: branchInventory }));

const pullRequestApi = vi.hoisted(() => ({
  closePullRequest: vi.fn(),
  createPullRequest: vi.fn(),
  editPullRequest: vi.fn(),
  fetchCompareCandidates: vi.fn(),
  fetchMergeReview: vi.fn(),
  fetchPullRequest: vi.fn(),
  mergePullRequest: vi.fn(),
  reopenPullRequest: vi.fn(),
  rerunReadiness: vi.fn(),
  saveMergeDecision: vi.fn(),
  updateBranch: vi.fn(),
}));

vi.mock('@/hooks/projects/useProjectPullRequestsApi', () => ({
  useProjectPullRequestsApi: () => pullRequestApi,
}));

// The story of a value has its own tests. Here it stays loading, so its error cannot arrive as a
// second alert on a slow machine.
vi.mock('@/queries/commitByHash', () => ({ fetchCommitByHash: () => new Promise(() => {}) }));

const pullRequestCommits = vi.hoisted(() =>
  vi.fn(async () => ({ commits: [] as unknown[], total: 0 }))
);
vi.mock('@/queries/pullRequestCommits', () => ({ fetchPullRequestCommits: pullRequestCommits }));

const changePreview = vi.hoisted(() =>
  vi.fn(() => ({ changes: undefined, error: null, loading: false }))
);
vi.mock('@/hooks/projects/usePullRequestChangePreview', () => ({
  usePullRequestChangePreview: changePreview,
}));

const originalApi = vi.hoisted(() => ({
  fetchProjectOriginal: vi.fn(async (): Promise<unknown> => null),
  sendToOriginal: vi.fn(),
}));
vi.mock('@/queries/projectOriginal', () => originalApi);

import { PullRequestPage as Page } from '@/components/project/PullRequestPage';
import { ApiError } from '@/infrastructure/core';
import { changeId, withChanges } from '../../fixtures/mergeReview';

const back = vi.fn();
/** The list of reviews is another page, so here only the way back to it counts. */
const PullRequestPage = (props: Omit<ComponentProps<typeof Page>, 'onBack'>) => (
  <Page onBack={back} {...props} />
);

const realCompareCandidate = {
  id: 'compare_real_feature',
  branch: 'real/feature',
  base_branch: 'main',
  title: 'Real feature',
  description: 'A comparison loaded from the project API.',
  head_commit_id: 'sha256:source-preview',
  base_commit_id: 'sha256:target-preview',
  updated_at: '2026-07-22T00:00:00.000Z',
  ahead_by: 1,
  behind_by: 0,
  yops_changes: 1,
  changed_nodes: 1,
  output_impacts: 0,
  source_refs: 0,
  schema: 't3x/commit/v2',
  status: 'ready' as const,
  status_label: 'Available',
  open_pull_request_number: null,
};

const behindCompareCandidate = {
  ...realCompareCandidate,
  id: 'compare_behind_feature',
  branch: 'feature/behind',
  title: 'Behind feature',
  description: 'A committed branch that is behind the selected base.',
  head_commit_id: 'sha256:behind-preview',
  ahead_by: 0,
  behind_by: 2,
  status: 'no_changes' as const,
  status_label: 'Behind base',
};

const emptyBaseCompareCandidate = {
  ...realCompareCandidate,
  id: 'compare_first_feature_commit',
  branch: 'feature/first-commit',
  title: 'First feature commit',
  description: 'A committed source branch waiting for a base commit.',
  head_commit_id: 'sha256:first-feature-commit',
  base_commit_id: null,
  status: 'base_empty' as const,
  status_label: 'Base has no commit',
};

beforeEach(() => {
  clearQueryCache();
  localStorage.clear();
  sessionStorage.clear();
  vi.clearAllMocks();
  changePreview.mockReturnValue({ changes: undefined, error: null, loading: false });
  pullRequestApi.fetchCompareCandidates.mockResolvedValue({
    base_branches: ['main', 'release/2026-07'],
    compare_branches: [realCompareCandidate],
  });
  pullRequestApi.createPullRequest.mockReturnValue(new Promise(() => {}));
  // Old checks run again by themselves. Here they fail, so the page keeps what it had.
  pullRequestApi.rerunReadiness.mockRejectedValue(new Error('Checks could not start.'));
});

afterEach(() => vi.unstubAllGlobals());

// These are large screens, so one second is too short on a busy runner.
configure({ asyncUtilTimeout: 5000 });

describe('a copy of a public project', () => {
  const original = {
    name: 'mira/trip',
    changes: 1,
    pull_request: null as number | null,
    up_to_date: false,
    head: 'h1',
    base: 'h0',
    branch: 'fix/my-trip',
    branch_exists: false,
  };
  const open = async (answer = original, base_branches = ['main']) => {
    clearQueryCache();
    push.mockReset();
    originalApi.sendToOriginal.mockReset();
    originalApi.fetchProjectOriginal.mockResolvedValue(answer);
    pullRequestApi.fetchCompareCandidates.mockResolvedValue({
      base_branches,
      compare_branches: [],
    });
    render(<PullRequestPage projectId="p1" repositoryPath="/ben/my-trip" startIntoOriginal />);
    await screen.findByRole('heading', { name: 'New pull request' });
  };
  afterEach(() => {
    originalApi.fetchProjectOriginal.mockReset();
    originalApi.fetchProjectOriginal.mockResolvedValue(null);
  });

  it('sends its changes from here to there on the normal page', async () => {
    originalApi.sendToOriginal.mockResolvedValue({ name: 'mira/trip', number: 7 });
    await open();
    originalApi.sendToOriginal
      .mockRejectedValueOnce(new Error('Connection lost'))
      .mockResolvedValue({ name: 'mira/trip', number: 7 });
    const from = await screen.findByRole('combobox', { name: 'From branch' });
    await waitFor(() => expect(from).toHaveTextContent('fix/my-trip'));
    expect(screen.getByRole('combobox', { name: 'Into branch' })).toHaveTextContent(/^main$/);
    expect(screen.queryByRole('button', { name: 'Merge inside my copy instead' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Branch name'), { target: { value: '' } });
    expect(screen.getByRole('combobox', { name: 'From branch' })).toHaveTextContent('New branch');
    fireEvent.change(screen.getByLabelText('Branch name'), {
      target: { value: 'fix/quieter hotel' },
    });
    expect(screen.getByRole('combobox', { name: 'From branch' })).toHaveTextContent(
      'fix/quieter-hotel'
    );
    expect(screen.getByText('Public')).toBeVisible();
    const create = screen.getByRole('button', { name: 'Create pull request' });
    expect(create).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'A quieter hotel' } });
    fireEvent.click(create);
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(screen.getByLabelText('Title')).toHaveValue('A quieter hotel');
    await waitFor(() => expect(create).toBeEnabled());
    fireEvent.click(create);
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    expect(push.mock.calls[0]![0]).toContain('/mira/trip/pull-requests?pr=7');
    expect(originalApi.sendToOriginal).toHaveBeenLastCalledWith('p1', {
      branch: 'main',
      new_branch: 'fix/quieter-hotel',
      expected_commit: 'h1',
      title: 'A quieter hotel',
      description: '',
    });
  });

  it('adds to the open pull request, and sends nothing twice', async () => {
    await open({ ...original, pull_request: 7, branch_exists: true });
    expect(await screen.findByRole('button', { name: 'Add to pull request #7' })).toBeDisabled();
    expect(screen.queryByLabelText('Branch name')).toBeNull();
    expect(screen.queryByLabelText('Description')).toBeNull();
  });

  it('opens the pull request that has everything', async () => {
    await open({ ...original, pull_request: 7, up_to_date: true });
    expect(screen.getByRole('button', { name: 'Create pull request' })).toBeDisabled();
    fireEvent.click(await screen.findByRole('button', { name: 'View PR #7' }));
    expect(push.mock.calls[0]![0]).toContain('/mira/trip/pull-requests?pr=7');
  });

  it('offers a branch of the copy by its own name, and never a second main', async () => {
    await open({ ...original, changes: 0 }, ['main', 'feature/food']);
    const from = await screen.findByRole('combobox', { name: 'From branch' });
    await waitFor(() => expect(from).toHaveTextContent('feature/food'));
    expect(originalApi.fetchProjectOriginal).toHaveBeenCalledWith(
      'p1',
      'feature/food',
      expect.anything()
    );
    expect(screen.queryByLabelText('Branch name')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Merge inside my copy instead' }));
    expect(await screen.findByRole('button', { name: 'Swap' })).toBeVisible();
  });
});

describe('first pull request', () => {
  const props = { projectId: 'fresh', repositoryPath: '/owner/fresh' };
  const createBranch = vi.fn();
  function inventory(branchHeads: Record<string, string | null>) {
    return {
      branches: Object.keys(branchHeads),
      branchHeads,
      hasFullList: true,
      loading: false,
      error: null,
      refresh: vi.fn(),
      create: createBranch,
    };
  }
  beforeEach(() => {
    branchInventory.mockReturnValue(inventory({ main: null }));
    pullRequestApi.fetchCompareCandidates.mockResolvedValue({
      base_branches: ['main'],
      compare_branches: [],
    });
  });

  it.each([
    [
      { main: null },
      'No commits yet',
      'Commit to main before comparing branches.',
      '/owner/fresh/workspace-shell',
    ],
    [
      { main: 'a', 'topic/one': null },
      'No changes to compare',
      'Commit changes on topic/one.',
      '/owner/fresh/branches/topic%2Fone/workspace-shell',
    ],
    [
      { main: 'a', 'topic/one': 'a' },
      'No changes to compare',
      'Commit changes on topic/one.',
      '/owner/fresh/branches/topic%2Fone/workspace-shell',
    ],
  ] as const)('guides an editor when comparison is not available for %j', async (heads, title, detail, href) => {
    branchInventory.mockReturnValue(inventory(heads));
    render(<PullRequestPage {...props} />);
    expect(screen.queryByRole('button', { name: 'Create pull request' })).toBeNull();
    expect(await screen.findByRole('heading', { name: title })).toBeVisible();
    expect(screen.getByText(detail)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Open Workspace' })).toHaveAttribute('href', href);
    expect(screen.queryByRole('button', { name: 'Create pull request' })).toBeNull();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    expect(pullRequestApi.createPullRequest).not.toHaveBeenCalled();
  });

  it('starts the second branch in place of a form that cannot be used', async () => {
    createBranch.mockResolvedValue({ name: 'new-prices' });
    branchInventory.mockReturnValue(inventory({ main: 'a' }));
    pullRequestApi.fetchCompareCandidates.mockResolvedValue({
      base_branches: ['main'],
      compare_branches: [],
    });
    render(<PullRequestPage {...props} />);
    expect(await screen.findByRole('heading', { name: 'Start with a branch' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Create pull request' })).toBeNull();
    const name = screen.getByLabelText('Name of the new branch');
    fireEvent.change(name, { target: { value: 'main' } });
    expect(screen.getByRole('alert')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Create branch' })).toBeDisabled();
    fireEvent.change(name, { target: { value: 'new-prices' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create branch' }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/owner/fresh/branches/new-prices'));
    expect(createBranch).toHaveBeenCalledWith('new-prices', 'main');
  });

  it('names a pull request by its changes, until a person writes a title', async () => {
    pullRequestApi.fetchCompareCandidates.mockResolvedValue({
      base_branches: ['main', 'real/feature'],
      compare_branches: [
        { ...realCompareCandidate, title: `Merge ${realCompareCandidate.branch}`, description: '' },
      ],
    });
    changePreview.mockReturnValue({
      changes: [
        {
          id: 'end',
          kind: 'modified',
          op: 'set',
          path: 'trip.yaml/end',
          beforeValue: '14',
          afterValue: '15',
          values: { before: '14', after: '15' },
          reason: '',
          summary: '',
        },
      ],
      error: null,
      loading: false,
    });
    render(<PullRequestPage {...props} startNew startFrom={realCompareCandidate.branch} />);
    const title = await screen.findByLabelText('Title');
    await waitFor(() => expect(title).toHaveValue('Update End in trip.yaml'));
    fireEvent.change(title, { target: { value: 'One more day' } });
    expect(title).toHaveValue('One more day');
  });

  it('compares when the branches already differ, and lets the server decide', async () => {
    branchInventory.mockReturnValue(inventory({ main: 'a', dev: 'b' }));
    render(<PullRequestPage {...props} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Create PR' }));
    await waitFor(() => expect(pullRequestApi.fetchCompareCandidates).toHaveBeenCalledTimes(2));
    expect(pullRequestApi.fetchCompareCandidates).toHaveBeenLastCalledWith('fresh', 'main');
    expect(pullRequestApi.createPullRequest).not.toHaveBeenCalled();
  });

  it('waits for verified branches and offers recovery on read failure', async () => {
    const known = inventory({ main: 'a' });
    branchInventory.mockReturnValue({ ...known, loading: true, hasFullList: false });
    const v = render(<PullRequestPage {...props} />);
    expect(await screen.findByText('Checking branches…')).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Open Workspace' })).not.toBeInTheDocument();
    branchInventory.mockReturnValue({ ...known, error: 'Offline' });
    v.rerender(<PullRequestPage {...props} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Branches unavailable');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(known.refresh).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'Create pull request' })).toBeNull();
  });
});

/** The one status beside the title. */
const prStatus = () =>
  screen.getByRole('heading', { level: 1 }).parentElement?.querySelector('[data-status]')
    ?.textContent ?? undefined;
/** The next step is something else, or the merge waits. */
const expectNoMerge = () => {
  const merge = screen.queryByRole('button', { name: 'Merge PR' });
  if (merge) expect(merge).toBeDisabled();
  else expect(screen.getByRole('region', { name: 'Next step' })).toBeVisible();
};
async function openChanges() {
  fireEvent.mouseDown(await screen.findByRole('tab', { name: 'Changes' }));
}

describe('PullRequestPage', () => {
  it('opens a linked PR number from Community against the real project API', async () => {
    const linkedRequest = {
      id: 'pr-7',
      number: 7,
      project_id: 'proj_real',
      title: 'Linked review',
      description: '',
      source_branch: 'feature',
      target_branch: 'main',
      source_commit_id: 'source',
      target_base_commit_id: 'base',
      merge_draft_id: null,
      merge_commit_id: null,
      status: 'open',
      author_id: 'user-1',
      steward_id: null,
      review_owner_id: null,
      workspace_id: null,
      release_lane_id: null,
      linked_work: null,
      created_at: '2026-09-01T00:00:00Z',
      updated_at: '2026-09-01T00:00:00Z',
      merged_at: null,
      closed_at: null,
    };
    pullRequestApi.fetchPullRequest.mockResolvedValue({
      ...linkedRequest,
      activity: [],
      checks: [],
      diff_summary: { changed_nodes: 0, yops_operations: 0, output_impacts: 0, source_refs: 0 },
    });
    render(<PullRequestPage projectId="proj_real" initialPullRequestNumber={7} />);

    await waitFor(() =>
      expect(pullRequestApi.fetchPullRequest).toHaveBeenCalledWith('proj_real', 7)
    );
    expect(await screen.findByText('Linked review')).toBeInTheDocument();
  });

  it('links a merged outcome to its recorded result, never its former source or base', async () => {
    const merged = {
      ...blockedPullRequestDetail,
      number: 7,
      status: 'merged',
      merge_commit_id: 'sha256:result',
    };
    pullRequestApi.fetchMergeReview.mockResolvedValue(conflictReview);
    pullRequestApi.fetchPullRequest.mockResolvedValue(merged);
    render(<PullRequestPage projectId="proj_real" initialPullRequestNumber={7} />);
    const link = await screen.findByRole('link', { name: /^Commit / });
    const href = new URL(link.getAttribute('href')!, location.href);
    expect(href.searchParams.get('commit')).toBe('sha256:result');
    expect(href.searchParams.get('branch')).toBe(merged.target_branch);
    expect(href.searchParams.get('returnTo')).toBe(
      '/project/proj_real?tab=pull-requests&pr=7&prTab=overview'
    );
  });
  it('says who opened and who merged a pull request, and when', async () => {
    pullRequestApi.fetchMergeReview.mockResolvedValue(conflictReview);
    const event = { ...blockedPullRequestDetail.activity?.[0], message: '', details: null };
    pullRequestApi.fetchPullRequest.mockResolvedValue({
      ...blockedPullRequestDetail,
      number: 7,
      status: 'merged',
      author_id: 'human:local-user',
      merge_commit_id: 'sha256:result',
      activity: [
        {
          ...event,
          id: 'a',
          type: 'created',
          actor_id: 'human:local-user',
          created_at: '2026-10-30T00:00:00Z',
        },
        {
          ...event,
          id: 'b',
          type: 'merged',
          actor_id: 'human:local-user',
          created_at: '2026-10-31T00:00:00Z',
        },
      ],
    });
    render(<PullRequestPage projectId="proj_real" initialPullRequestNumber={7} />);
    const merged = (await screen.findByText('Merged into main')).closest('p')!;
    expect(merged).toHaveTextContent('Merged into main by You');
    expect(merged.querySelector('time')).toHaveAttribute('datetime', '2026-10-31T00:00:00Z');
    const opened = screen.getByText(/^Opened by/);
    expect(opened).toHaveTextContent('Opened by You');
    expect(opened.querySelector('time')).toHaveAttribute('datetime', '2026-10-30T00:00:00Z');
  });
  it('shows exact actor and revision facts in the pull request audit trail', async () => {
    pullRequestApi.fetchMergeReview.mockReturnValue(new Promise(() => {}));
    pullRequestApi.fetchPullRequest.mockResolvedValue({
      id: 'pr-9',
      number: 9,
      project_id: 'proj_real',
      title: 'Audited review',
      description: '',
      source_branch: 'feature/audit',
      target_branch: 'main',
      source_commit_id: 'sha256:source',
      target_base_commit_id: 'sha256:target',
      merge_draft_id: 'draft-9',
      merge_commit_id: null,
      status: 'ready',
      author_id: 'user:test-a',
      steward_id: null,
      review_owner_id: null,
      workspace_id: null,
      release_lane_id: null,
      linked_work: null,
      created_at: '2026-10-30T00:00:00Z',
      updated_at: '2026-10-30T00:01:00Z',
      merged_at: null,
      closed_at: null,
      checks: [],
      diff_summary: { changed_nodes: 1, yops_operations: 2, output_impacts: 0, source_refs: 0 },
      activity: [
        {
          id: 'activity-1',
          pull_request_id: 'pr-9',
          actor_id: 'user:test-b',
          type: 'checks_reran',
          message: 'Readiness prepared from the reviewed heads.',
          created_at: '2026-10-30T00:01:00Z',
          details: {
            source_commit_id: 'sha256:source',
            target_commit_id: 'sha256:target',
            decision_revision: 2,
            outcome: 'ready',
          },
        },
      ],
    });
    render(<PullRequestPage projectId="proj_real" initialPullRequestNumber={9} />);

    expect(await screen.findByText('Audited review')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: /^All events/ }));
    expect(screen.getByText('Readiness prepared from the reviewed heads.')).toBeVisible();
    expect(screen.getByText(/user:test-b/)).toBeVisible();
    fireEvent.click(screen.getByTitle('View exact audit facts'));
    const audit = (await screen.findByText('"decision_revision"')).closest('pre');
    expect(audit).toBeVisible();
    expect(JSON.parse(audit!.textContent!)).toMatchObject({
      decision_revision: 2,
      outcome: 'ready',
    });
  });

  it('keeps the service order for tied times and only links the audit event’s recorded versions', async () => {
    const source = 'sha256:' + 'a'.repeat(64),
      target = 'sha256:' + 'b'.repeat(64);
    const result = 'sha256:' + 'c'.repeat(64);
    const at = { actor_id: 'reviewer', created_at: blockedPullRequest.updated_at };
    pullRequestApi.fetchPullRequest.mockResolvedValue({
      ...blockedPullRequestDetail,
      status: 'merged',
      merge_commit_id: result,
      merge_draft_id: null,
      activity: [
        {
          ...at,
          id: 'created',
          type: 'created',
          message: 'Opened',
          details: { source_commit_id: source, target_commit_id: target },
        },
        { ...at, id: 'reply', type: 'commented', message: 'Continue after lunch.' },
        { ...at, id: 'check', type: 'checks_reran', message: 'Checked again.' },
        {
          ...at,
          id: 'done',
          type: 'merged',
          message: 'Completed',
          details: {
            merge_commit_id: result,
            decisions: { conflictResolutions: { 'r/a': 'source' } },
          },
        },
      ],
    });
    render(
      <PullRequestPage
        projectId="proj_real"
        initialPullRequestNumber={1}
        initialDetailTab="activity"
        repositoryPath="/team/repo"
      />
    );
    const section = await screen.findByRole('list', { name: 'Events' });
    const events = within(section).getAllByRole('listitem');
    expect(events.map((e) => e.querySelector('h3')?.textContent)).toEqual(['Opened', 'Merged']);
    // The comment says its own words, and T3X checks without being asked.
    expect(screen.queryByText('Checked again.')).toBeNull();
    const links = within(section).getAllByRole('link');
    expect(
      links.map((link) =>
        new URL(link.getAttribute('href')!, location.origin).searchParams.get('commit')
      )
    ).toEqual([source, target, result]);
    const resultURL = new URL(links[2].getAttribute('href')!, location.origin);
    expect(resultURL.searchParams.get('returnTo')).toBe(
      '/team/repo/pull-requests?pr=1&prTab=overview#pr-event-done'
    );
    fireEvent.click(within(section).getByText('1 recorded choice'));
    expect(within(section).getByText('From source')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /^All events/ }));
    expect(screen.getByText('Checked again.')).toBeVisible();
  });
  it('does not fill missing activity with reconstructed events', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue({
      ...blockedPullRequestDetail,
      status: 'closed',
      merge_draft_id: null,
      activity: [],
    });
    render(
      <PullRequestPage
        projectId="proj_real"
        initialPullRequestNumber={1}
        initialDetailTab="activity"
      />
    );
    // An old link to Activity opens the Overview, which holds the conversation.
    expect(await screen.findByRole('tab', { name: 'Overview' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(screen.queryByRole('list', { name: 'Events' })).toBeNull();
  });

  describe('closing and editing', () => {
    const open = {
      ...blockedPullRequest,
      id: 'pr_17',
      number: 17,
      title: 'Release note cleanup',
      status: 'ready',
    };

    it('closes a pull request only after confirmation and never merges it', async () => {
      const ready = { ...blockedPullRequestDetail, ...open, readiness_current: true };
      pullRequestApi.fetchPullRequest.mockResolvedValue(ready);
      pullRequestApi.fetchMergeReview.mockResolvedValue({
        ...conflictReview,
        nodes: [],
        changes: [],
      });
      pullRequestApi.closePullRequest.mockResolvedValue({ ...ready, status: 'closed' });
      render(<PullRequestPage projectId="list" initialPullRequestNumber={17} />);
      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'Close pull request' })).toBeEnabled()
      );
      fireEvent.click(screen.getByRole('button', { name: 'Close pull request' }));
      expect(screen.getByText(/Close without merging/)).toBeVisible();
      expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(pullRequestApi.closePullRequest).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Close pull request' }));
      fireEvent.click(screen.getByRole('button', { name: 'Close pull request' }));
      await waitFor(() => expect(pullRequestApi.closePullRequest).toHaveBeenCalledTimes(1));
      expect(pullRequestApi.mergePullRequest).not.toHaveBeenCalled();
    });

    it('changes the title and the description in place, and keeps them when saving fails', async () => {
      const ready = { ...blockedPullRequestDetail, ...open, readiness_current: true };
      pullRequestApi.fetchPullRequest.mockResolvedValue(ready);
      pullRequestApi.fetchMergeReview.mockResolvedValue({ ...conflictReview, changes: [] });
      render(<PullRequestPage projectId="list" initialPullRequestNumber={17} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Edit title and description' }));
      const title = screen.getByRole('textbox', { name: 'Title' });
      expect(title).toHaveFocus();
      fireEvent.change(title, { target: { value: '  ' } });
      expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
      fireEvent.change(title, { target: { value: 'Clearer notes' } });
      fireEvent.change(screen.getByRole('textbox', { name: 'Description' }), {
        target: { value: 'Why it helps.' },
      });
      pullRequestApi.editPullRequest.mockRejectedValueOnce(new Error('offline'));
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByRole('alert')).toBeVisible();
      expect(title).toHaveValue('Clearer notes');
      pullRequestApi.editPullRequest.mockResolvedValue({
        ...ready,
        title: 'Clearer notes',
        description: 'Why it helps.',
      });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByRole('heading', { name: 'Clearer notes' })).toBeVisible();
      expect(screen.getByText('Why it helps.')).toBeVisible();
      expect(pullRequestApi.editPullRequest).toHaveBeenLastCalledWith('list', {
        number: ready.number,
        title: 'Clearer notes',
        description: 'Why it helps.',
      });
    });

    it('reopens a closed pull request on its own page', async () => {
      const ready = { ...blockedPullRequestDetail, ...open, readiness_current: true };
      pullRequestApi.fetchPullRequest.mockResolvedValue({ ...ready, status: 'closed' });
      pullRequestApi.fetchMergeReview.mockResolvedValue({ ...conflictReview, changes: [] });
      render(<PullRequestPage projectId="list" initialPullRequestNumber={17} />);
      const reopen = await screen.findByRole('button', { name: 'Reopen pull request' });
      expect(screen.queryByRole('button', { name: 'Close pull request' })).toBeNull();
      pullRequestApi.reopenPullRequest.mockRejectedValueOnce(new Error('offline'));
      fireEvent.click(reopen);
      expect(await screen.findByRole('alert')).toBeVisible();
      pullRequestApi.reopenPullRequest.mockResolvedValue(ready);
      fireEvent.click(screen.getByRole('button', { name: 'Reopen pull request' }));
      expect(await screen.findByRole('button', { name: 'Close pull request' })).toBeVisible();
      expect(screen.queryByRole('button', { name: 'Reopen pull request' })).toBeNull();
    });

    it('offers to restore a deleted branch, before anything can be reopened', async () => {
      pullRequestApi.fetchPullRequest.mockResolvedValue({
        ...blockedPullRequestDetail,
        ...open,
        status: 'closed',
        current_heads: { source_commit_id: null, target_commit_id: 'sha256:target' },
      });
      pullRequestApi.fetchMergeReview.mockResolvedValue({ ...conflictReview, changes: [] });
      render(<PullRequestPage projectId="list" initialPullRequestNumber={17} />);
      expect(await screen.findByRole('button', { name: 'Restore branch' })).toBeVisible();
      expect(screen.queryByRole('button', { name: 'Reopen pull request' })).toBeNull();
    });
  });

  it('swaps the direction', async () => {
    pullRequestApi.fetchCompareCandidates.mockImplementation((_projectId: string, base: string) =>
      Promise.resolve({
        base_branches: ['main', 'real/feature'],
        compare_branches: [
          base === 'main'
            ? realCompareCandidate
            : { ...realCompareCandidate, branch: 'main', base_branch: base },
        ],
      })
    );
    render(<PullRequestPage projectId="proj_real" />);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Create pull request' })).toBeEnabled()
    );
    fireEvent.click(screen.getByRole('button', { name: 'Swap' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Create pull request' })).toBeEnabled()
    );
    fireEvent.click(screen.getByRole('button', { name: 'Create pull request' }));
    expect(pullRequestApi.createPullRequest).toHaveBeenCalledWith(
      'proj_real',
      expect.objectContaining({ source_branch: 'main', target_branch: 'real/feature' })
    );
  });

  it('preserves edited fields across source and base changes while updating untouched defaults', async () => {
    pullRequestApi.fetchCompareCandidates.mockImplementation((_projectId: string, base: string) =>
      Promise.resolve({
        base_branches: ['main', 'release/2026-07'],
        compare_branches: [
          { ...realCompareCandidate, base_branch: base },
          { ...behindCompareCandidate, base_branch: base },
        ],
      })
    );
    render(<PullRequestPage projectId="proj_real" />);
    await screen.findByDisplayValue('Real feature');
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'My review title' } });
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'From branch' }), {
      key: 'ArrowDown',
    });
    fireEvent.click(await screen.findByRole('option', { name: /feature\/behind/i }));
    expect(screen.getByLabelText('Title')).toHaveValue('My review title');
    expect(screen.getByLabelText('Description')).toHaveValue(behindCompareCandidate.description);
    expect(screen.getByRole('combobox', { name: 'From branch' })).not.toHaveTextContent(
      'Behind base'
    );

    fireEvent.change(screen.getByLabelText('Description'), {
      target: { value: 'My review notes' },
    });
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Into branch' }), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: 'release/2026-07' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Create pull request' })).toBeEnabled()
    );
    expect(screen.getByRole('combobox', { name: 'From branch' })).toHaveTextContent('real/feature');
    expect(screen.getByLabelText('Title')).toHaveValue('My review title');
    expect(screen.getByLabelText('Description')).toHaveValue('My review notes');

    fireEvent.click(screen.getByRole('button', { name: 'Refresh branch comparisons' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Create pull request' })).toBeEnabled()
    );
    expect(screen.getByLabelText('Title')).toHaveValue('My review title');
    expect(screen.getByLabelText('Description')).toHaveValue('My review notes');
    fireEvent.click(screen.getByRole('button', { name: 'Create pull request' }));
    expect(pullRequestApi.createPullRequest).toHaveBeenCalledWith(
      'proj_real',
      expect.objectContaining({
        title: 'My review title',
        description: 'My review notes',
        source_branch: 'real/feature',
        target_branch: 'release/2026-07',
      })
    );
  });

  it('offers the existing PR without claiming the comparison is ready to create', async () => {
    pullRequestApi.fetchCompareCandidates.mockResolvedValue({
      base_branches: ['main'],
      compare_branches: [
        {
          ...realCompareCandidate,
          status: 'already_open',
          status_label: 'PR #7 already open',
          open_pull_request_number: 7,
        },
      ],
    });
    const navigate = vi.fn();
    render(<PullRequestPage projectId="proj_real" onPullRequestNumberChange={navigate} />);
    const existing = await screen.findByRole('button', { name: 'View PR #7' });
    expect(screen.getByRole('complementary', { name: 'Creation summary' })).toHaveTextContent(
      'PR #7 already open'
    );
    expect(screen.queryByText('Ready to create')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create pull request' })).toBeDisabled();
    expect(screen.queryByText('YOps (you)')).not.toBeInTheDocument();
    fireEvent.click(existing);
    expect(navigate).toHaveBeenCalledWith(7);
    expect(pullRequestApi.createPullRequest).not.toHaveBeenCalled();
  });

  it('distinguishes a failed comparison from empty branches and recovers without losing the form', async () => {
    pullRequestApi.fetchCompareCandidates
      .mockResolvedValueOnce({ base_branches: ['main'], compare_branches: [realCompareCandidate] })
      .mockRejectedValueOnce(new Error('Comparison request failed'))
      .mockResolvedValue({ base_branches: ['main'], compare_branches: [realCompareCandidate] });
    render(<PullRequestPage projectId="proj_real" />);
    await screen.findByDisplayValue('Real feature');
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Keep this title' } });
    fireEvent.click(screen.getByRole('button', { name: 'Refresh branch comparisons' }));
    expect(await screen.findByText('Comparison request failed')).toBeInTheDocument();
    expect(
      screen.queryByText('No other committed branches can be compared with this base.')
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create pull request' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Create pull request' })).toBeEnabled()
    );
    expect(screen.getByLabelText('Title')).toHaveValue('Keep this title');
  });

  it('loads an existing PR by number when it is absent from the list and no route callback is provided', async () => {
    pullRequestApi.fetchCompareCandidates.mockResolvedValue({
      base_branches: ['main'],
      compare_branches: [
        {
          ...realCompareCandidate,
          status: 'already_open',
          status_label: 'PR #1 already open',
          open_pull_request_number: 1,
        },
      ],
    });
    pullRequestApi.fetchPullRequest.mockResolvedValue(blockedPullRequestDetail);
    pullRequestApi.fetchMergeReview.mockResolvedValue(conflictReview);
    render(<PullRequestPage projectId="proj_real" />);
    fireEvent.click(await screen.findByRole('button', { name: 'View PR #1' }));
    expect(
      await screen.findByRole('heading', { name: blockedPullRequest.title })
    ).toBeInTheDocument();
    expect(pullRequestApi.fetchPullRequest).toHaveBeenCalledWith('proj_real', 1);
    expect(pullRequestApi.createPullRequest).not.toHaveBeenCalled();
  });

  it('locks the submitted form and preserves its content for retry after a failed create', async () => {
    let rejectCreate!: (error: Error) => void;
    pullRequestApi.createPullRequest.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectCreate = reject;
        })
    );
    render(<PullRequestPage projectId="proj_real" />);
    await screen.findByDisplayValue('Real feature');
    fireEvent.change(screen.getByLabelText('Description'), {
      target: { value: 'Keep these notes' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create pull request' }));
    expect(screen.getByRole('button', { name: 'Creating...' })).toBeDisabled();
    expect(screen.getByLabelText('Title')).toBeDisabled();
    expect(screen.getByLabelText('Description')).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'From branch' })).toBeDisabled();
    rejectCreate(new Error('The source branch changed. Refresh and try again.'));
    expect(await screen.findByRole('alert')).toHaveTextContent('The source branch changed.');
    expect(screen.getByLabelText('Description')).toHaveValue('Keep these notes');
    expect(screen.getByLabelText('Description')).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Create pull request' })).toBeEnabled();
  });

  it('rejects resubmission of moved tips until a new comparison is read', async () => {
    pullRequestApi.createPullRequest.mockRejectedValueOnce(
      new ApiError('PULL_REQUEST_BRANCH_HEAD_CHANGED', 'A branch moved.')
    );
    pullRequestApi.fetchCompareCandidates
      .mockResolvedValueOnce({ base_branches: ['main'], compare_branches: [realCompareCandidate] })
      .mockResolvedValue({
        base_branches: ['main'],
        compare_branches: [
          { ...realCompareCandidate, head_commit_id: 'sha256:refreshed', head_commit_number: '21' },
        ],
      });
    render(<PullRequestPage projectId="check-refresh" />);
    await screen.findByDisplayValue('Real feature');
    const create = screen.getByRole('button', { name: 'Create pull request' });
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Keep this draft' } });
    fireEvent.click(create);
    expect(await screen.findByRole('alert')).toHaveTextContent('A branch moved.');
    expect(create).toBeDisabled();
    expect(
      within(screen.getByRole('complementary', { name: 'Creation summary' })).getByRole('button', {
        name: 'Refresh branch comparisons',
      })
    ).toBeEnabled();
    fireEvent.click(create);
    expect(pullRequestApi.createPullRequest).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh branch comparisons' }));
    await waitFor(() => expect(create).toBeEnabled());
    expect(screen.getByLabelText('Title')).toHaveValue('Keep this draft');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(changePreview).toHaveBeenLastCalledWith(
      'check-refresh',
      'sha256:refreshed',
      realCompareCandidate.base_commit_id
    );
  });

  it('keeps uncomparable branches selectable without offering creation or a fictitious diff', async () => {
    const unsupported = {
      ...realCompareCandidate,
      status: 'unavailable',
      ahead_by: null,
      behind_by: null,
      changed_nodes: null,
      yops_changes: null,
      output_impacts: null,
      source_refs: null,
    };
    pullRequestApi.fetchCompareCandidates.mockResolvedValue({
      base_branches: ['main', 'release'],
      compare_branches: [unsupported],
    });
    render(<PullRequestPage projectId="unsupported-pr" />);
    await screen.findByText('State format not supported');
    expect(screen.getByRole('combobox', { name: 'Into branch' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Create pull request' })).toBeDisabled();
    expect(screen.queryByText(/0 changes|0 ahead|0 nodes/)).not.toBeInTheDocument();
    expect(changePreview).toHaveBeenLastCalledWith('unsupported-pr', undefined, undefined);
  });

  const previewCommit = (hash: string) => ({
    hash,
    project_id: 'proj_real',
    parents: [],
    content: { trees: [], relations: [] },
  });

  it('shows both sides of a field instead of a truncated one-line diff', async () => {
    changePreview.mockReturnValue({
      changes: [
        {
          afterValue: 'dev problem text that stays fully visible',
          beforeValue: 'main problem text that stays fully visible',
          id: 'modified:candidate/product/problem',
          kind: 'modified',
          op: 'SET',
          path: 'candidate/product/problem',
          reason: 'Updated problem statement',
          summary: 'Updated problem statement',
        },
        {
          afterValue: '个性化学习路径推荐',
          beforeValue: '',
          id: 'added:candidate/requirements/personalized_learning_path/title',
          kind: 'added',
          op: 'ADD',
          path: 'candidate/requirements/personalized_learning_path/title',
          reason: 'Added requirement title',
          summary: 'Added requirement title',
        },
      ],
      head: previewCommit('sha256:dev'),
      baseline: previewCommit('sha256:main'),
      error: null,
      loading: false,
    });
    render(<PullRequestPage projectId="proj_real" />);

    const row = (await screen.findByTitle('candidate/product/problem')).closest('li')!;
    expect(row).toHaveTextContent('main problem text that stays fully visible');
    expect(row).toHaveTextContent('dev problem text that stays fully visible');
    expect(screen.getByText('个性化学习路径推荐')).toBeVisible();
    expect(screen.getByText('1 updated')).toBeVisible();
    expect(screen.getByText('1 added')).toBeVisible();
  });

  it('previews a diverged branch from its merge base, not the moved target head', async () => {
    pullRequestApi.fetchCompareCandidates.mockResolvedValue({
      base_branches: ['main'],
      compare_branches: [
        {
          ...realCompareCandidate,
          merge_base_commit_id: 'sha256:fork-point',
          behind_by: 1,
        },
      ],
    });
    render(<PullRequestPage projectId="proj_real" />);

    expect(await screen.findByDisplayValue('Real feature')).toBeInTheDocument();
    expect(changePreview).toHaveBeenLastCalledWith(
      'proj_real',
      'sha256:source-preview',
      'sha256:fork-point'
    );
  });

  it('creates a project PR from the exact commit snapshot shown by compare', async () => {
    render(<PullRequestPage projectId="proj_real" />);

    expect(await screen.findByDisplayValue('Real feature')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Create pull request' })).toBeEnabled();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Create pull request' }));

    expect(pullRequestApi.createPullRequest).toHaveBeenCalledWith('proj_real', {
      description: expect.stringContaining('A comparison loaded from the project API.'),
      expected_source_commit_id: 'sha256:source-preview',
      expected_target_commit_id: 'sha256:target-preview',
      source_branch: 'real/feature',
      target_branch: 'main',
      title: 'Real feature',
    });
  });

  it('defaults the base to main while keeping every registered branch selectable', async () => {
    pullRequestApi.fetchCompareCandidates.mockResolvedValue({
      base_branches: ['main', 'release/2026-07', 'feature/prd-audience'],
      compare_branches: [realCompareCandidate],
    });
    render(<PullRequestPage projectId="proj_real" />);

    const baseSelect = await screen.findByRole('combobox', { name: 'Into branch' });
    await waitFor(() => {
      expect(baseSelect).toHaveTextContent('main');
    });

    fireEvent.keyDown(baseSelect, { key: 'ArrowDown' });
    expect(await screen.findByRole('option', { name: 'main' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'release/2026-07' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'feature/prd-audience' })).toBeInTheDocument();
  });

  it('refreshes branch comparisons when a workspace commit is created', async () => {
    pullRequestApi.fetchCompareCandidates
      .mockResolvedValueOnce({ base_branches: ['main', 'real/feature'], compare_branches: [] })
      .mockResolvedValue({
        base_branches: ['main'],
        compare_branches: [realCompareCandidate],
      });
    render(<PullRequestPage projectId="proj_real" />);

    expect((await screen.findAllByText('No comparable branches')).length).toBeGreaterThan(0);

    window.dispatchEvent(
      new CustomEvent('t3x:commit-created', {
        detail: {
          type: 'commit.created',
          projectId: 'proj_real',
          branch: 'real/feature',
          payload: { hash: 'sha256:source-preview', branch: 'real/feature' },
        },
      })
    );

    expect(await screen.findByDisplayValue('Real feature')).toBeInTheDocument();
    expect(pullRequestApi.fetchCompareCandidates).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: 'Refresh branch comparisons' })).toBeInTheDocument();
  });

  it('keeps committed but unavailable branches visible with their reason', async () => {
    pullRequestApi.fetchCompareCandidates.mockResolvedValue({
      base_branches: ['main'],
      compare_branches: [realCompareCandidate, behindCompareCandidate],
    });
    render(<PullRequestPage projectId="proj_real" />);

    await waitFor(() => {
      expect(screen.getByLabelText('Title')).toHaveValue('Real feature');
    });
    const sourceSelect = screen.getByRole('combobox', { name: 'From branch' });
    fireEvent.keyDown(sourceSelect, { key: 'ArrowDown' });
    const behindOption = await screen.findByRole('option', { name: /feature\/behind/i });
    expect(behindOption).toHaveTextContent('Behind base');

    fireEvent.click(behindOption);
    expect(screen.getByRole('button', { name: 'Create pull request' })).toBeDisabled();
    expect(screen.getAllByText('No new commits').length).toBeGreaterThan(0);
  });

  it('shows committed source branches even when the selected base has no commit', async () => {
    pullRequestApi.fetchCompareCandidates.mockResolvedValue({
      base_branches: ['main', 'feature/first-commit'],
      compare_branches: [emptyBaseCompareCandidate],
    });
    render(<PullRequestPage projectId="proj_real" />);

    const sourceSelect = await screen.findByRole('combobox', { name: 'From branch' });
    await waitFor(() => {
      expect(sourceSelect).toHaveTextContent('feature/first-commit');
    });
    fireEvent.keyDown(sourceSelect, { key: 'ArrowDown' });
    expect(await screen.findByRole('option', { name: /feature\/first-commit/i })).toHaveTextContent(
      'Base has no commit'
    );
    fireEvent.keyDown(sourceSelect, { key: 'Escape' });
    expect(screen.getByText('No commit')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create pull request' })).toBeDisabled();
  });

  it('disables creation while a newly selected base is being compared', async () => {
    pullRequestApi.fetchCompareCandidates.mockImplementation((_projectId: string, base: string) =>
      base === 'main'
        ? Promise.resolve({
            base_branches: ['main', 'release/2026-07'],
            compare_branches: [realCompareCandidate],
          })
        : new Promise(() => {})
    );
    render(<PullRequestPage projectId="proj_real" />);

    expect(await screen.findByDisplayValue('Real feature')).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Into branch' }), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: 'release/2026-07' }));

    await waitFor(() => {
      expect(pullRequestApi.fetchCompareCandidates).toHaveBeenLastCalledWith(
        'proj_real',
        'release/2026-07'
      );
    });
    expect(screen.getByRole('button', { name: 'Create pull request' })).toBeDisabled();
    expect(screen.getByText('Loading')).toBeInTheDocument();
  });

  it('aligns the form to the first committed base when the default main branch is empty', async () => {
    pullRequestApi.fetchCompareCandidates.mockImplementation((_projectId: string, base: string) =>
      base === 'main'
        ? Promise.resolve({
            base_branches: ['feature/prd-audience', 'feature/empty'],
            compare_branches: [],
          })
        : Promise.resolve({
            base_branches: ['feature/prd-audience', 'feature/empty'],
            compare_branches: [],
          })
    );
    render(<PullRequestPage projectId="proj_real" />);

    await waitFor(() => {
      expect(pullRequestApi.fetchCompareCandidates).toHaveBeenLastCalledWith(
        'proj_real',
        'feature/prd-audience'
      );
    });
    expect(screen.getByRole('combobox', { name: 'Into branch' })).toHaveTextContent(
      'feature/prd-audience'
    );
    expect((await screen.findAllByText('No comparable branches')).length).toBeGreaterThan(0);
  });

  it('checks access before offering operations and still lets a reader inspect changes', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue(blockedPullRequestDetail);
    pullRequestApi.fetchMergeReview.mockResolvedValue(conflictReview);
    render(<PullRequestPage canEdit={false} projectId="proj_real" initialPullRequestNumber={1} />);
    await screen.findByText('Read only');
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Changes' }));
    expect(
      await screen.findByRole('button', { name: 'Inspect candidate.product.problem' })
    ).toBeEnabled();
    for (const name of [
      'Merge PR',
      'Close pull request',
      'Rerun readiness',
      'Keep main',
      'Reset',
    ]) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    expect(pullRequestApi.saveMergeDecision).not.toHaveBeenCalled();
    expect(pullRequestApi.closePullRequest).not.toHaveBeenCalled();
  });
  it('tells the author that somebody else has to merge', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue({
      ...blockedPullRequestDetail,
      status: 'ready',
      readiness_current: true,
      needs_another_reviewer: true,
      checks: [],
    });
    pullRequestApi.fetchMergeReview.mockResolvedValue({
      ...conflictReview,
      nodes: [],
      changes: [],
    });
    render(<PullRequestPage projectId="proj_real" initialPullRequestNumber={1} />);
    expect(await screen.findByText('Review required')).toBeVisible();
    await waitFor(() => expect(pullRequestApi.fetchMergeReview).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: 'Merge PR' })).toBeDisabled();
    expect(screen.queryByText('Ready to merge')).toBeNull();
  });
  it('checks the current heads on confirmation, discards stale approval, and keeps access errors local', async () => {
    const current = {
      ...blockedPullRequestDetail,
      status: 'ready',
      readiness_current: true,
      checks: [
        {
          ...blockedPullRequestDetail.checks[0],
          kind: 'merge_simulation',
          status: 'passed',
          title: 'Simulation',
          message: 'No conflicts.',
        },
      ],
    };
    pullRequestApi.fetchPullRequest
      .mockResolvedValueOnce(current)
      .mockResolvedValueOnce({ ...current, readiness_current: false })
      .mockResolvedValue(current);
    pullRequestApi.fetchMergeReview.mockResolvedValue({
      ...conflictReview,
      nodes: [],
      changes: [],
    });
    pullRequestApi.mergePullRequest.mockRejectedValueOnce(
      new ApiError('FORBIDDEN', 'You cannot merge into main.')
    );
    render(<PullRequestPage projectId="proj_real" initialPullRequestNumber={1} />);
    const begin = async () => {
      const merge = await screen.findByRole('button', { name: 'Merge PR' });
      await waitFor(() => expect(merge).toBeEnabled());
      fireEvent.click(merge);
    };
    await begin();
    expect(await screen.findByText('Pull request version changed')).toBeVisible();
    expect(prStatus()).toBe('Blocked');
    expect(screen.queryByRole('button', { name: 'Confirm merge' })).toBeNull();
    expect(pullRequestApi.mergePullRequest).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh PR' }));
    await waitFor(() => expect(pullRequestApi.fetchMergeReview).toHaveBeenCalledTimes(2));
    await begin();
    const confirm = await screen.findByRole('button', { name: 'Confirm merge' });
    await waitFor(() => expect(confirm).toBeEnabled());
    fireEvent.click(confirm);
    expect(
      await screen.findByText(/You cannot merge into main.*Required: merge access/)
    ).toBeVisible();
    expect(prStatus()).toBe('Blocked');
    expect(screen.queryByRole('link', { name: /^Commit / })).toBeNull();
    expectNoMerge();
    expect(pullRequestApi.mergePullRequest).toHaveBeenCalledTimes(1);
  });

  it('resolves each conflicting field on its own before merging a project PR', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue(blockedPullRequestDetail);
    pullRequestApi.fetchMergeReview.mockResolvedValue(conflictReview);
    pullRequestApi.saveMergeDecision.mockResolvedValue(1);
    pullRequestApi.mergePullRequest.mockResolvedValue({
      ...blockedPullRequestDetail,
      merge_commit_id: 'sha256:merged',
      status: 'merged',
    });

    render(<PullRequestPage projectId="proj_real" initialPullRequestNumber={1} />);

    await openChanges();
    expect(await screen.findByRole('heading', { name: 'Resolve conflict' })).toBeInTheDocument();
    expect(await screen.findByText('Open decisions: 3')).toBeInTheDocument();
    expectNoMerge();

    fireEvent.click(screen.getByRole('button', { name: 'Keep main: candidate.product.problem' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Write my own value for candidate.product.title' })
    );
    fireEvent.change(
      screen.getByRole('textbox', { name: 'My own value for candidate.product.title' }),
      {
        target: { value: 'My own title' },
      }
    );
    expect(screen.getByText('Open decisions: 1')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Next conflict/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Use changes', exact: true }));
    expect(screen.getByText('Decisions saving')).toBeInTheDocument();
    expectNoMerge();

    const decisions = {
      choices: {
        [changeId('candidate/product', '/problem')]: 'target',
        [changeId('candidate/product', '/title')]: { value: 'My own title' },
        [changeId('candidate/requirements', '/priority')]: 'source',
      },
      keepRelationsFromSource: true,
      keepRelationsFromTarget: true,
    };
    await waitFor(
      () => {
        expect(pullRequestApi.saveMergeDecision).toHaveBeenLastCalledWith(
          expect.any(String),
          expect.any(Number),
          'mdraft_1',
          decisions,
          expect.any(Number)
        );
      },
      { timeout: 3000 }
    );

    await waitFor(() => expect(screen.getByRole('button', { name: 'Merge PR' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Merge PR' }));
    const confirm = await screen.findByRole('button', { name: 'Confirm merge' });
    await waitFor(() => expect(confirm).toBeEnabled());
    expect(pullRequestApi.mergePullRequest).not.toHaveBeenCalled();
    fireEvent.click(confirm);
    await waitFor(() => {
      expect(pullRequestApi.mergePullRequest).toHaveBeenCalledWith('proj_real', {
        expected_review: {
          draft_id: 'mdraft_1',
          decision_revision: 1,
          check_ids: ['chk_conflict'],
        },
        expected_source_commit_id: 'sha256:feature',
        expected_target_commit_id: 'sha256:main',
        number: 1,
        decisions,
      });
    });
  });

  it.each([
    'loading',
    'failed',
    'mismatched',
  ])('blocks a stored ready PR while comparison is %s', async (state) => {
    pullRequestApi.fetchPullRequest.mockResolvedValue({
      ...blockedPullRequestDetail,
      status: 'ready',
      readiness_current: false,
      checks: Array.from({ length: 6 }, (_, index) => ({
        id: `historical_${index}`,
        pull_request_id: blockedPullRequest.id,
        kind: 'review_requirement' as const,
        status: 'passed' as const,
        title: `Historical check ${index + 1}`,
        message: null,
        started_at: null,
        completed_at: null,
      })),
    });
    if (state === 'loading') pullRequestApi.fetchMergeReview.mockReturnValue(new Promise(() => {}));
    else if (state === 'failed')
      pullRequestApi.fetchMergeReview.mockRejectedValue(new Error('Explicit migration required'));
    else
      pullRequestApi.fetchMergeReview.mockResolvedValue({
        ...conflictReview,
        target_commit_id: 'sha256:other',
      });
    render(<PullRequestPage projectId="proj_real" initialPullRequestNumber={1} />);
    await screen.findByRole('heading', { name: blockedPullRequest.title });
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Overview' }));
    expect(screen.getByText('6 of 6 passed')).toBeVisible();
    await waitFor(() => expect(prStatus()).toBe('Blocked'));
    await waitFor(() => expectNoMerge());
    if (state !== 'loading') await screen.findAllByText('Checks outdated');
    expect(screen.getByRole('button', { name: 'Rerun readiness' })).toBeEnabled();
  });

  it('has the four tabs of GitHub and says the merge result beside Merge', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue({
      ...blockedPullRequestDetail,
      status: 'ready',
      checks: [{ ...blockedPullRequestDetail.checks[0], status: 'passed' }],
    });
    pullRequestApi.fetchMergeReview.mockResolvedValue({
      ...conflictReview,
      changes: conflictReview.changes.filter(({ conflict }) => !conflict),
      nodes: conflictReview.nodes.filter(({ conflict }) => !conflict),
    });
    pullRequestCommits.mockResolvedValue({
      total: 1,
      commits: [
        {
          hash: 'sha256:' + 'e'.repeat(64),
          project_id: 'proj_real',
          parents: [],
          message: 'One more night',
          committed_at: '2027-01-01T00:00:00Z',
          address_number: '13',
        },
      ],
    });
    render(
      <PullRequestPage
        projectId="proj_real"
        initialPullRequestNumber={1}
        repositoryPath="/owner/repo"
      />
    );
    await screen.findByRole('tab', { name: 'Overview' });
    expect(screen.getAllByRole('tab').map((tab) => tab.firstChild?.textContent)).toEqual([
      'Overview',
      'Commits',
      'Checks',
      'Changes',
    ]);
    const step = screen.getByRole('region', { name: 'Next step' });
    expect(await within(step).findByText(/Conflicts: 0/)).toBeVisible();

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Commits' }));
    const commit = await screen.findByRole('link', { name: /One more night/ });
    expect(commit.getAttribute('href')).toMatch(/^\/owner\/repo\/history\/13\?/);

    // Joining two branches is not a check of the content.
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Checks' }));
    expect(screen.getByText('Not set')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Schema' })).toHaveAttribute(
      'href',
      '/owner/repo/schemas'
    );
  });

  it('offers one next step: the conflict first, from any tab, and a rerun only in Checks', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue(withSchemaCheck);
    pullRequestApi.fetchMergeReview.mockResolvedValue(conflictReview);
    render(<PullRequestPage projectId="proj_real" initialPullRequestNumber={1} />);
    const step = await screen.findByRole('region', { name: 'Next step' });
    await within(step).findByRole('button', { name: 'Resolve conflicts' });
    expect(within(step).getAllByRole('button')).toHaveLength(1);
    expect(step).toHaveAttribute('data-tone', 'wait');
    expect(screen.queryByRole('button', { name: 'Rerun readiness' })).toBeNull();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Checks' }));
    expect(screen.getByRole('button', { name: 'Rerun readiness' })).toBeEnabled();
    fireEvent.click(
      within(screen.getByRole('region', { name: 'Next step' })).getByRole('button', {
        name: 'Resolve conflicts',
      })
    );
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => expect(document.activeElement).toHaveAttribute('data-side', 'source'));
  });

  it('links a blocked Schema migration to the affected branch Workspace', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue({
      ...blockedPullRequestDetail,
      source_branch: 'dev',
      status: 'blocked',
      merge_draft_id: null,
      readiness_current: true,
      required_action: { kind: 'schema_migration', branch: 'dev' },
      checks: [
        {
          ...blockedPullRequestDetail.checks[0],
          kind: 'schema_compatibility',
          title: 'Schema migration required',
          message: 'Missing branch contract requires an explicit migration.',
        },
      ],
    });
    render(<PullRequestPage projectId="proj_real" initialPullRequestNumber={1} />);
    await screen.findByRole('heading', { name: blockedPullRequest.title });
    expect(screen.getAllByText('Schema migration: dev')[0]).toBeVisible();
    expect(screen.getByRole('link', { name: /Open dev Workspace/ })).toHaveAttribute(
      'href',
      '/project/proj_real?tab=workspaces&branch=dev'
    );
    expectNoMerge();
  });

  it('links a current historical comparison to migration before checks are rerun', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue({
      ...blockedPullRequestDetail,
      status: 'ready',
      readiness_current: true,
      required_action: null,
    });
    pullRequestApi.fetchMergeReview.mockRejectedValue(
      new ApiError('SCHEMA_MIGRATION_REQUIRED', 'Explicit migration required.', { branch: 'dev' })
    );
    render(<PullRequestPage projectId="proj_real" initialPullRequestNumber={1} />);
    await screen.findByRole('heading', { name: blockedPullRequest.title });
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Changes' }));
    expect(await screen.findByRole('link', { name: 'Open dev Workspace' })).toHaveAttribute(
      'href',
      '/project/proj_real?tab=workspaces&branch=dev'
    );
    expectNoMerge();
  });

  it('runs old checks again by itself, once', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue({
      ...blockedPullRequestDetail,
      readiness_current: false,
    });
    pullRequestApi.fetchMergeReview.mockResolvedValue(conflictReview);
    render(<PullRequestPage projectId="proj_real" initialPullRequestNumber={1} />);
    expect(await screen.findByText('Checks could not start.')).toBeVisible();
    expect(pullRequestApi.rerunReadiness).toHaveBeenCalledExactlyOnceWith('proj_real', {
      number: 1,
    });
    expect(screen.getByRole('button', { name: 'Rerun readiness' })).toBeEnabled();
  });

  it('tries each new commit of main once, without being asked', async () => {
    const moved = (target: string) => ({
      ...blockedPullRequestDetail,
      readiness_current: false,
      current_heads: { source_commit_id: 'sha256:source', target_commit_id: target },
    });
    pullRequestApi.fetchPullRequest.mockResolvedValue(moved('sha256:main-2'));
    pullRequestApi.fetchMergeReview.mockResolvedValue(conflictReview);
    // While the page checked, main moved once more.
    pullRequestApi.rerunReadiness.mockResolvedValue(moved('sha256:main-3'));
    render(<PullRequestPage projectId="proj_real" initialPullRequestNumber={1} />);
    await waitFor(() => expect(pullRequestApi.rerunReadiness).toHaveBeenCalledTimes(2));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(pullRequestApi.rerunReadiness).toHaveBeenCalledTimes(2);
  });

  it('leaves old checks alone for someone who can only read', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue({
      ...blockedPullRequestDetail,
      readiness_current: false,
    });
    pullRequestApi.fetchMergeReview.mockResolvedValue(conflictReview);
    render(<PullRequestPage projectId="proj_real" initialPullRequestNumber={1} canEdit={false} />);
    await screen.findByText('Read only');
    expect(pullRequestApi.rerunReadiness).not.toHaveBeenCalled();
  });

  it('replaces the migration action with rerun guidance after the source branch moves', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue({
      ...blockedPullRequestDetail,
      status: 'blocked',
      readiness_current: false,
      required_action: { kind: 'schema_migration', branch: 'dev' },
    });
    render(<PullRequestPage projectId="proj_real" initialPullRequestNumber={1} />);
    await screen.findByRole('heading', { name: blockedPullRequest.title });
    await waitFor(() => expect(prStatus()).toBe('Blocked'));
    expect(screen.queryByRole('link', { name: /Open dev Workspace/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rerun readiness' })).toBeEnabled();
  });

  it('keeps the ready badge in sync when saved conflict decisions are reset and restored', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue({
      ...blockedPullRequestDetail,
      status: 'ready',
    });
    const savedReview = {
      ...conflictReview,
      decisions: {
        conflictResolutions: { 'candidate/product': 'source', 'candidate/requirements': 'source' },
        keepFromSource: ['candidate/extra'],
        keepFromTarget: [],
        keepRelationsFromSource: true,
        keepRelationsFromTarget: true,
      },
    };
    let finishComparison!: () => void;
    pullRequestApi.fetchMergeReview.mockReturnValue(
      new Promise((resolve) => {
        finishComparison = () => resolve(savedReview);
      })
    );
    pullRequestApi.saveMergeDecision.mockResolvedValue(1);

    await act(async () => {
      render(<PullRequestPage projectId="proj_real" initialPullRequestNumber={1} />);
    });
    const mergeButton = () => screen.getByRole('button', { name: 'Merge PR' });
    expect(prStatus()).toBeUndefined();
    expect(mergeButton()).toBeDisabled();

    await act(async () => finishComparison());
    expect(mergeButton()).toBeEnabled();
    expect(prStatus()).toBe('Ready');

    vi.useFakeTimers();
    try {
      fireEvent.mouseDown(screen.getByRole('tab', { name: 'Changes' }));
      fireEvent.click(screen.getByRole('button', { name: 'Reset', exact: true }));
      expectNoMerge();
      expect(prStatus()).toBe('Blocked');
      fireEvent.click(screen.getByRole('button', { name: 'Keep main', exact: true }));
      expect(prStatus()).toBeUndefined();
      expect(mergeButton()).toBeDisabled();

      await act(async () => vi.runOnlyPendingTimersAsync());
      expect(mergeButton()).toBeEnabled();
      expect(prStatus()).toBe('Ready');
      expect(pullRequestApi.saveMergeDecision).toHaveBeenCalledTimes(1);
      expect(pullRequestApi.mergePullRequest).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('uses the actual merge comparison for Overview and exposes each check status', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue({
      ...blockedPullRequestDetail,
      diff_summary: { changed_nodes: 99, yops_operations: 0, output_impacts: 0, source_refs: 0 },
      checks: [
        {
          ...schemaCheck,
          id: 'failed',
          title: 'Failed evidence',
          status: 'failed',
          message: 'Verification failed.',
        },
        {
          ...schemaCheck,
          id: 'running',
          title: 'Running evidence',
          status: 'running',
          message: 'Verification is running.',
        },
        {
          ...schemaCheck,
          id: 'provider',
          title: 'Constraints',
          status: 'passed',
          message: 'No CommitV2 Statement constraint provider configured.',
        },
        {
          ...schemaCheck,
          id: 'long',
          title: 'Long evidence',
          status: 'warning',
          message: 'Evidence detail. '.repeat(30),
        },
      ],
    });
    pullRequestApi.fetchMergeReview.mockResolvedValue({
      ...conflictReview,
      merge_base_commit_id: 'sha256:abcdef123456',
    });
    render(<PullRequestPage projectId="proj_real" initialPullRequestNumber={1} />);
    await openChanges();
    await screen.findByRole('heading', { name: 'Resolve conflict' });
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Overview' }));
    const overview = screen.getByRole('tabpanel', { name: 'Overview' });
    // The counts come from the comparison, not from the stored summary.
    expect(within(overview).getByText('2 unreviewed')).toBeVisible();
    expect(within(overview).getByText('3 to decide')).toBeVisible();
    expect(within(overview).getByText('0 of 3 passed')).toBeVisible();

    fireEvent.keyDown(screen.getByRole('tab', { name: 'Overview' }), { key: 'End' });
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Changes' })).toHaveFocus());
    expect(screen.getByRole('tab', { name: 'Changes' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Changes' }), { key: 'ArrowLeft' });
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Checks' })).toHaveFocus());
    expect(screen.getByRole('tab', { name: 'Checks' })).toHaveAttribute('aria-selected', 'true');
    // Older pull requests saved a line that never checked anything.
    expect(screen.queryByText('Constraints')).toBeNull();
    expect(screen.getByText('Failed')).toBeVisible();
    const evidence = screen.getByText('View full evidence');
    fireEvent.click(evidence);
    expect(evidence.closest('details')).toHaveAttribute('open');
  });

  it('returns to one PR check by ID and never transfers focus to a replacement', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue(withSchemaCheck);
    pullRequestApi.fetchMergeReview.mockResolvedValue(conflictReview);
    const detail = (id: string) => (
      <PullRequestPage
        projectId="proj_real"
        initialPullRequestNumber={1}
        initialDetailTab="checks"
        initialCheckId={id}
        repositoryPath="/owner/repo"
      />
    );
    const { rerender } = render(detail('chk_schema'));
    const row = await screen.findByRole('link', {
      name: 'Inspect Schema validation in Run',
    });
    await waitFor(() => expect(row).toHaveFocus());
    expect(row.closest('article')).toHaveAttribute('aria-current', 'location');
    rerender(detail('replaced'));
    expect(screen.getByText('Result not found')).toBeVisible();
    expect(row.closest('article')).not.toHaveAttribute('aria-current');
  });

  it('separates the saved versions from current heads and opens a specific check in Run', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue({
      ...withSchemaCheck,
      readiness_current: false,
      current_heads: { source_commit_id: 'sha256:feature', target_commit_id: 'sha256:deadbeef12' },
    });
    pullRequestApi.fetchMergeReview.mockRejectedValue(Error('Needs refresh'));
    render(
      <PullRequestPage
        projectId="proj_real"
        initialPullRequestNumber={1}
        repositoryPath="/owner/repo"
      />
    );
    await screen.findByRole('heading', { name: blockedPullRequest.title });
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Checks' }));
    expect(await screen.findByRole('heading', { name: 'Previous checks' })).toBeVisible();
    expect(screen.getByText('Unchanged')).toBeVisible();
    expect(screen.getByTitle('sha256:deadbeef12')).toHaveTextContent('deadbee');
    const link = screen.getByRole('link', { name: 'Inspect Schema validation in Run' });
    const to = new URL(link.getAttribute('href')!, 'https://t3x.local');
    expect(to.pathname).toBe('/owner/repo/checks/pr-1');
    expect(to.searchParams.get('check')).toBe('chk_schema');
    expect(to.searchParams.get('returnTo')).toBe(
      '/owner/repo/pull-requests?pr=1&prTab=checks&prCheck=chk_schema'
    );
    expectNoMerge();
    expect(screen.getByRole('button', { name: 'Rerun readiness' })).toBeEnabled();
  });

  it('locates the unresolved field from Checks and keeps a blocked rerun on the same tab', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue(withSchemaCheck);
    pullRequestApi.fetchMergeReview.mockResolvedValue(conflictReview);
    pullRequestApi.rerunReadiness.mockResolvedValue({
      ...blockedPullRequestDetail,
      checks: [
        {
          ...blockedPullRequestDetail.checks[0],
          id: 'latest',
          message: 'Both conflicts still need attention.',
        },
        { ...schemaCheck, message: 'Budget is still missing.' },
      ],
    });
    render(<PullRequestPage projectId="proj_real" initialPullRequestNumber={1} />);
    await openChanges();
    await screen.findByRole('heading', { name: 'Resolve conflict' });
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Checks' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rerun readiness' }));
    expect(await screen.findByText('Budget is still missing.')).toBeVisible();
    // A conflict is decided beside Merge. It is not a check.
    expect(screen.queryByText('Both conflicts still need attention.')).toBeNull();
    expect(screen.getByRole('tab', { name: 'Checks' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(await screen.findByRole('button', { name: 'Resolve conflicts' }));
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
    expect(pullRequestApi.saveMergeDecision).not.toHaveBeenCalled();
  });

  it('explains the first check before leaving draft and never links to an empty report', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue({
      ...blockedPullRequestDetail,
      status: 'draft',
      merge_draft_id: null,
      checks: [],
    });
    pullRequestApi.rerunReadiness.mockResolvedValue(withSchemaCheck);
    pullRequestApi.fetchMergeReview.mockResolvedValue(conflictReview);
    render(<PullRequestPage projectId="proj_real" initialPullRequestNumber={1} />);
    await screen.findByRole('heading', { name: blockedPullRequest.title });
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Checks' }));
    expect(screen.getByText('Draft')).toBeVisible();
    expect(screen.getAllByText('Checks not run')[0]).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Open in Run' })).not.toBeInTheDocument();
    expect(pullRequestApi.rerunReadiness).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Run checks & leave draft' }));
    expect(
      await screen.findByRole('link', { name: 'Inspect Schema validation in Run' })
    ).toBeVisible();
    expect(pullRequestApi.rerunReadiness).toHaveBeenCalledExactlyOnceWith('proj_real', {
      number: 1,
    });
  });

  it('continues at a field and keeps navigation out of conflict decisions', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue({
      ...blockedPullRequestDetail,
    });
    pullRequestApi.fetchMergeReview.mockResolvedValue(conflictReview);
    const Page = () => (
      <PullRequestPage
        projectId="continue-pr"
        initialPullRequestNumber={1}
        initialDetailTab="overview"
      />
    );
    const view = render(<Page />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Where candidate.product.owner comes from' })
    );
    const target = screen.getByRole('button', { name: 'Review candidate.product.owner' });
    fireEvent.click(target);
    const field = screen.getByRole('button', { name: 'Inspect candidate.product.owner' });
    expect(field).toHaveAttribute('aria-pressed', 'true');
    const detail = screen.getByRole('complementary', { name: 'Change inspector' });
    // Both values read together in the shared change view.
    expect(
      Array.from(detail.querySelectorAll('[data-kind]'), (line) => line.textContent).slice(0, 1)
    ).toEqual(['~base→dev']);
    expect(within(detail).queryByText('Dev problem')).not.toBeInTheDocument();
    const read = () =>
      screen.getByRole('checkbox', { name: 'Mark candidate.product.owner as read' });
    const addition = screen.getByRole('button', { name: 'Inspect candidate.extra.ready' });
    expect(addition.closest('tr')).toHaveTextContent('Absent');
    fireEvent.click(read());
    expect(screen.getByText('1 of 5 fields read')).toBeVisible();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Overview' }));
    view.unmount();
    render(<Page />);
    fireEvent.mouseDown(await screen.findByRole('tab', { name: 'Changes' }));
    // The saved reading position is restored just after the comparison appears.
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Inspect candidate.product.owner' })
      ).toHaveAttribute('aria-pressed', 'true')
    );
    expect(read()).toBeChecked();
    fireEvent.click(read());
    expect(screen.getByText('0 of 5 fields read')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Next unread' }));
    expect(
      screen.getByRole('button', { name: 'Inspect candidate.product.problem' })
    ).toHaveAttribute('aria-pressed', 'true');
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Overview' }));
    fireEvent.click(screen.getByRole('button', { name: 'Resolve conflicts' }));
    expect(screen.getAllByRole('button', { name: /^Use change: candidate/ })[0]).toHaveFocus();
    expect(pullRequestApi.saveMergeDecision).not.toHaveBeenCalled();
    expect(pullRequestApi.mergePullRequest).not.toHaveBeenCalled();
  });

  it('does not count an old line that never checked anything', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue({
      ...blockedPullRequestDetail,
      status: 'ready',
      readiness_current: true,
      checks: [
        {
          ...blockedPullRequestDetail.checks[0],
          status: 'passed',
          title: 'Validation',
          message: 'No CommitV2 Statement constraint provider configured.',
        },
      ],
    });
    pullRequestApi.fetchMergeReview.mockResolvedValue({
      ...conflictReview,
      ...withChanges({ nodes: [conflictReview.nodes[0]] }),
    });
    render(
      <PullRequestPage
        projectId="not-verified-pr"
        initialPullRequestNumber={1}
        initialDetailTab="overview"
      />
    );
    await waitFor(() => expect(prStatus()).toBe('Ready'));
    expect(await screen.findByText('Not run yet')).toBeVisible();
    // It does not count as a check that changed either.
    fireEvent.click(await screen.findByRole('button', { name: 'Merge PR' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Confirm merge' })).toBeEnabled()
    );
    fireEvent.click(screen.getByRole('button', { name: 'Confirm merge' }));
    await waitFor(() => expect(pullRequestApi.mergePullRequest).toHaveBeenCalled());
    // The server compares every recorded check, also the one that is not listed.
    expect(JSON.stringify(pullRequestApi.mergePullRequest.mock.calls)).toContain(
      `"check_ids":["${blockedPullRequestDetail.checks[0].id}"]`
    );
    expect(screen.queryByText('Passed')).not.toBeInTheDocument();
  });

  it('decides every change one by one in the Overview', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue(blockedPullRequestDetail);
    pullRequestApi.fetchMergeReview.mockResolvedValue(
      withChanges({
        ...conflictReview,
        nodes: [
          {
            path: 'plan/hotel',
            status: 'conflict',
            presence: { base: true, source: true, target: true },
            slots: [
              { key: 'name', base: 'A', target: 'B', source: 'C', conflict: true },
              { key: 'price', base: 1, target: 2, source: 3, conflict: true },
              { key: 'rooms', base: 2, target: 2, source: 1, merged: 1, conflict: false },
            ],
          },
          {
            path: 'plan/taxi',
            status: 'source_only',
            presence: { base: false, source: true, target: false },
            slots: [{ key: 'note', source: 'Book', merged: 'Book', conflict: false }],
          },
        ],
      })
    );
    pullRequestApi.saveMergeDecision.mockResolvedValue(1);
    render(<PullRequestPage projectId="proj_real" initialPullRequestNumber={1} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Use change: plan.hotel.name' }));
    expect(screen.queryByRole('button', { name: 'Merge PR' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Keep main: plan.hotel.price' }));
    // A change without a conflict goes in with the rest. It only has a tick, and no other answer.
    const rooms = screen.getByRole('group', { name: 'Review plan.hotel.rooms' });
    expect(within(rooms).getByRole('checkbox')).not.toBeChecked();
    expect(within(rooms).queryByRole('button')).toBeNull();
    const taxi = screen.getByRole('checkbox', { name: 'Reviewed: plan.taxi' });
    fireEvent.click(taxi);
    expect(taxi).toBeChecked();

    await screen.findByText('Decisions saved');
    // An answered change stays where it was.
    expect(screen.getByRole('button', { name: 'Keep main: plan.hotel.price' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(pullRequestApi.saveMergeDecision.mock.calls.at(-1)?.[3]).toMatchObject({
      choices: {
        [changeId('plan/hotel', '/name')]: 'source',
        [changeId('plan/hotel', '/price')]: 'target',
        [changeId('plan/taxi')]: 'source',
      },
    });
    expect(pullRequestApi.saveMergeDecision.mock.calls.at(-1)?.[3].choices).not.toHaveProperty([
      changeId('plan/hotel', '/rooms'),
    ]);
    expect(screen.getByRole('button', { name: 'Merge PR' })).toBeEnabled();
  });

  it('shows the changes without buttons to a person who cannot decide', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue(blockedPullRequestDetail);
    pullRequestApi.fetchMergeReview.mockResolvedValue(conflictReview);
    render(<PullRequestPage projectId="proj_real" initialPullRequestNumber={1} canEdit={false} />);
    expect((await screen.findAllByText('Needs decision')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /^Use change/ })).toBeNull();
  });

  it('preserves pending decisions across tabs and retries a failed save', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue(blockedPullRequestDetail);
    pullRequestApi.fetchMergeReview.mockResolvedValue(conflictReview);
    pullRequestApi.saveMergeDecision
      .mockRejectedValueOnce(new Error('Connection unavailable'))
      .mockResolvedValue(1);
    render(<PullRequestPage projectId="proj_real" initialPullRequestNumber={1} />);
    await openChanges();
    await screen.findByRole('heading', { name: 'Resolve conflict' });
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Overview' }));
    await within(screen.getByRole('tabpanel', { name: 'Overview' })).findByText('3 to decide');
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Changes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep main' }));
    expect(screen.getByText('Saving decisions…')).toBeVisible();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Overview' }));
    expect(await screen.findByText('Save failed')).toBeVisible();
    expect(prStatus()).toBe('Blocked');
    expectNoMerge();
    fireEvent.click(screen.getByRole('button', { name: 'Save error' }));
    expect(
      screen.getByRole('button', { name: 'Keep main: candidate.product.problem' })
    ).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Connection unavailable');
    fireEvent.click(screen.getByRole('button', { name: 'Retry saving' }));
    expect(await screen.findByText('Decisions saved')).toBeVisible();
    expect(pullRequestApi.saveMergeDecision).toHaveBeenCalledTimes(2);
    expect(prStatus()).toBe('Ready');
    expect(pullRequestApi.fetchMergeReview).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Merge PR' })).toBeEnabled();
  });

  it('does not mark newer choices saved when an earlier save finishes', async () => {
    let finishFirst!: (revision: number) => void;
    let finishSecond!: (revision: number) => void;
    pullRequestApi.fetchPullRequest.mockResolvedValue(blockedPullRequestDetail);
    pullRequestApi.fetchMergeReview.mockResolvedValue(conflictReview);
    pullRequestApi.saveMergeDecision
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishFirst = resolve;
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishSecond = resolve;
          })
      );
    render(<PullRequestPage projectId="proj_real" initialPullRequestNumber={1} />);
    await openChanges();
    await screen.findByRole('heading', { name: 'Resolve conflict' });
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Overview' }));
    await within(screen.getByRole('tabpanel', { name: 'Overview' })).findByText('3 to decide');
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Changes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep main' }));
    await waitFor(() => expect(pullRequestApi.saveMergeDecision).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'Use change: candidate.product.problem' }));
    await act(async () => finishFirst(1));
    expect(screen.getByText('Saving decisions…')).toBeVisible();
    expect(screen.queryByText('Decisions saved')).not.toBeInTheDocument();
    expectNoMerge();
    await waitFor(() => expect(pullRequestApi.saveMergeDecision).toHaveBeenCalledTimes(2));
    expect(pullRequestApi.saveMergeDecision).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.any(Number),
      'mdraft_1',
      expect.any(Object),
      1
    );
    await act(async () => finishSecond(2));
    expect(screen.getByText('Decisions saved')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Merge PR' })).toBeEnabled();
  });

  it.each([
    2, 3,
  ])('compares the recorded readiness revision with saved Schema revision %s', async (revision) => {
    const path = 'properties/title/maxLength';
    pullRequestApi.fetchPullRequest.mockResolvedValue({
      ...blockedPullRequestDetail,
      status: 'ready',
      readiness_current: true,
      activity: [
        {
          type: 'checks_reran',
          id: 'check',
          actor_id: 'me',
          created_at: blockedPullRequest.updated_at,
          message: 'Checked',
          details: {
            source_commit_id: conflictReview.source_commit_id,
            target_commit_id: conflictReview.target_commit_id,
            merge_draft_id: conflictReview.draft_id,
            decision_revision: 2,
          },
        },
      ],
      checks: [
        {
          ...blockedPullRequestDetail.checks[0],
          kind: 'schema_compatibility',
          title: 'Combined Schema',
          status: 'passed',
          message: 'Valid',
        },
      ],
    });
    pullRequestApi.fetchMergeReview.mockResolvedValue({
      ...conflictReview,
      decision_revision: revision,
      nodes: [],
      changes: [],
      decisions: {
        conflictResolutions: {},
        keepFromSource: [],
        keepFromTarget: [],
        keepRelationsFromSource: true,
        keepRelationsFromTarget: true,
        schemaResolution: { choices: { [path]: { value: 35 } }, commands: [] },
      },
      schema_merge: {
        schema_hash: 'hash',
        root_key: 'candidate',
        changes: [],
        conflicts: [{ path, base: 24, target: 32, source: 36 }],
        unresolved: [],
        issues: [],
      },
    });
    pullRequestApi.saveMergeDecision.mockResolvedValue(3);
    render(<PullRequestPage projectId="proj_real" initialPullRequestNumber={1} />);
    await screen.findByDisplayValue('35');
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Changes' }));
    const recheck = () =>
      screen.queryByRole('button', { name: 'Save & recheck Schema and content' });
    if (revision === 2) {
      expect(await screen.findByText(/Checks passed for this draft/)).toBeVisible();
      expect(screen.getByRole('button', { name: 'Merge PR' })).toBeEnabled();
      expect(recheck()).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Reset choice' }));
      expect(recheck()).toBeDisabled();
      expect(screen.getByText('Open Schema values: 1')).toBeVisible();
    } else {
      // It runs by itself. When it cannot start, the button is there.
      await waitFor(() => expect(pullRequestApi.rerunReadiness).toHaveBeenCalledOnce());
      await waitFor(() => expect(recheck()).toBeEnabled());
    }
    expectNoMerge();
    expect(screen.queryByText(/Checks passed for this draft/)).toBeNull();
    expect(pullRequestApi.mergePullRequest).not.toHaveBeenCalled();
  });

  it('saves each decision on its own and points to the next unresolved field', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue(blockedPullRequestDetail);
    pullRequestApi.fetchMergeReview.mockResolvedValue(conflictReview);
    pullRequestApi.saveMergeDecision.mockResolvedValue(1);
    render(<PullRequestPage projectId="proj_real" initialPullRequestNumber={1} />);
    await openChanges();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Keep main: candidate.product.problem' })
    );
    expect(await screen.findByText('Open decisions: 2')).toBeVisible();
    expect(await screen.findByText('Decisions saved')).toBeVisible();
    expectNoMerge();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Checks' }));
    fireEvent.click(screen.getByRole('button', { name: 'Resolve conflicts' }));
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => expect(document.activeElement).toHaveAttribute('data-side', 'source'));
  });

  it('compares a newer decision without overwriting it, then advances the new revision only after a fresh edit', async () => {
    const latest = {
      ...conflictReview,
      decision_revision: 2,
      decisions: {
        conflictResolutions: { 'candidate/product': 'source', 'candidate/requirements': 'target' },
        keepFromSource: ['candidate/extra'],
        keepFromTarget: [],
        keepRelationsFromSource: true,
        keepRelationsFromTarget: true,
      },
    };
    pullRequestApi.fetchPullRequest.mockResolvedValue(blockedPullRequestDetail);
    pullRequestApi.fetchMergeReview
      .mockResolvedValueOnce(conflictReview)
      .mockResolvedValueOnce(latest);
    pullRequestApi.saveMergeDecision
      .mockRejectedValueOnce(new ApiError('DECISION_REVISION_CONFLICT', 'Changed elsewhere'))
      .mockResolvedValue(3);
    render(<PullRequestPage projectId="proj_real" initialPullRequestNumber={1} />);
    await openChanges();
    fireEvent.click(await screen.findByRole('button', { name: 'Keep main' }));
    const compare = await screen.findByRole('button', { name: 'Compare saved decisions' });
    expect(screen.queryByRole('button', { name: 'Retry saving' })).toBeNull();
    expectNoMerge();
    expect(
      screen.getByRole('button', { name: 'Keep main: candidate.product.problem' })
    ).toBeDisabled();
    fireEvent.click(compare);
    const comparison = screen.getByRole('region', { name: 'Unsaved changes' });
    expect(await within(comparison).findByText('"Main problem"')).toBeVisible();
    expect(within(comparison).getByText('"Dev problem"')).toBeVisible();
    fireEvent.click(within(comparison).getByRole('button', { name: 'Load saved choices' }));
    fireEvent.click(screen.getByText('Previous local choices · reference only'));
    expect(screen.getByText('"Main problem"')).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Use change: candidate.product.problem' })
    ).toHaveAttribute('aria-pressed', 'true');
    expect(pullRequestApi.saveMergeDecision).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Keep main: candidate.product.problem' }));
    await screen.findByText('Decisions saved');
    expect(pullRequestApi.saveMergeDecision).toHaveBeenCalledTimes(2);
    expect(pullRequestApi.saveMergeDecision).toHaveBeenLastCalledWith(
      'proj_real',
      1,
      'mdraft_1',
      expect.any(Object),
      2
    );
    expect(pullRequestApi.mergePullRequest).not.toHaveBeenCalled();
  });

  it('keeps an unrelated blocking check in force after resolving content', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue({
      ...blockedPullRequestDetail,
      checks: [
        ...blockedPullRequestDetail.checks,
        {
          ...blockedPullRequestDetail.checks[0],
          id: 'perm',
          kind: 'permission',
          title: 'Permission',
          status: 'failed',
        },
      ],
    });
    pullRequestApi.fetchMergeReview.mockResolvedValue(conflictReview);
    pullRequestApi.saveMergeDecision.mockResolvedValue(1);
    render(<PullRequestPage projectId="proj_real" initialPullRequestNumber={1} />);
    await openChanges();
    fireEvent.click(await screen.findByRole('button', { name: 'Keep main' }));
    await screen.findByText('Decisions saved');
    expectNoMerge();
    expect(screen.queryByText('Ready to merge')).toBeNull();
  });

  it('keeps ended PR decisions read-only and shows the final outcome', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue({
      ...blockedPullRequestDetail,
      status: 'merged',
      merge_commit_id: 'sha256:merged',
    });
    pullRequestApi.fetchMergeReview.mockResolvedValue(conflictReview);
    render(<PullRequestPage projectId="proj_real" initialPullRequestNumber={1} />);
    await screen.findByText('Merged into main');
    expect(prStatus()).toBe('Done');
    expect(screen.queryByText('Needs decision')).toBeNull();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Changes' }));
    expect(screen.getByText('Merged into main')).toBeVisible();
    expect(await screen.findByRole('heading', { name: 'Recorded decision' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Keep main: candidate.product.problem' })
    ).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Keep main' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Merge PR' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Rerun readiness' })).not.toBeInTheDocument();
    expect(pullRequestApi.saveMergeDecision).not.toHaveBeenCalled();
  });

  it('retries an unavailable comparison without inventing zero changes', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue(blockedPullRequestDetail);
    pullRequestApi.fetchMergeReview
      .mockRejectedValueOnce(new Error('Comparison unavailable'))
      .mockResolvedValue(conflictReview);
    render(<PullRequestPage projectId="proj_real" initialPullRequestNumber={1} />);
    await openChanges();
    await screen.findByRole('button', { name: 'Retry comparison' });
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Overview' }));
    expect(screen.queryByText('No content changes')).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: /Not compared yet/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Retry comparison' }));
    expect(await screen.findByRole('heading', { name: 'Resolve conflict' })).toBeInTheDocument();
    expect(pullRequestApi.fetchMergeReview).toHaveBeenCalledTimes(2);
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Overview' }));
    expect(
      within(screen.getByRole('tabpanel', { name: 'Overview' })).getByText('3 to decide')
    ).toBeVisible();
  });

  it('brings the selected change into reach on a narrow screen and shows long values in full', async () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: true }))
    );
    const longValue = 'A long field value '.repeat(20);
    pullRequestApi.fetchPullRequest.mockResolvedValue(blockedPullRequestDetail);
    pullRequestApi.fetchMergeReview.mockResolvedValue(
      withChanges({
        ...conflictReview,
        nodes: [
          ...conflictReview.nodes,
          {
            path: 'candidate/long',
            status: 'auto',
            presence: { base: true, source: true, target: true },
            slots: [
              {
                key: 'description',
                base: 'Before',
                target: 'Before',
                source: longValue,
                merged: longValue,
                conflict: false,
              },
            ],
          },
        ],
      })
    );
    render(<PullRequestPage projectId="proj_real" initialPullRequestNumber={1} />);
    await openChanges();
    await screen.findByRole('heading', { name: 'Resolve conflict' });
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Overview' }));
    within(await screen.findByRole('tabpanel', { name: 'Overview' })).getByText('3 unreviewed');
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Changes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Inspect candidate.long' }));
    const inspector = screen.getByRole('complementary', { name: 'Change inspector' });
    await waitFor(() => expect(inspector).toHaveFocus());
    expect(within(inspector).getByText(longValue.trim())).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Back to changes' }));
    expect(screen.getByRole('button', { name: 'Inspect candidate.long' })).toHaveFocus();
    fireEvent.click(screen.getByRole('tab', { name: 'Conflicts' }));
    expect(within(inspector).getByText('candidate.product')).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Inspect candidate.long' })
    ).not.toBeInTheDocument();
  });

  it('opens the conflict page as soon as a new PR finds conflicts', async () => {
    pullRequestApi.createPullRequest.mockResolvedValue(blockedPullRequestDetail);
    pullRequestApi.fetchPullRequest.mockResolvedValue(blockedPullRequestDetail);
    pullRequestApi.fetchMergeReview.mockResolvedValue(conflictReview);
    render(<PullRequestPage projectId="proj_real" />);

    expect(await screen.findByDisplayValue('Real feature')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Create pull request' })).toBeEnabled();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create pull request' }));

    expect(await screen.findByRole('heading', { name: 'Resolve conflict' })).toBeInTheDocument();
    expect(pullRequestApi.fetchMergeReview).toHaveBeenCalledWith('proj_real', 1);
  });
});

const blockedPullRequest = {
  id: 'pr_blocked',
  number: 1,
  project_id: 'proj_real',
  title: 'Propose weekly product brief',
  description: 'Review the weekly brief.',
  source_branch: 'review/pr-demo',
  target_branch: 'main',
  source_commit_id: 'sha256:feature',
  target_base_commit_id: 'sha256:main',
  merge_draft_id: 'mdraft_1',
  merge_commit_id: null,
  status: 'blocked' as const,
  author_id: 'you',
  steward_id: null,
  review_owner_id: null,
  workspace_id: null,
  release_lane_id: null,
  linked_work: null,
  created_at: '2026-09-18T00:00:00.000Z',
  updated_at: '2026-09-18T00:00:00.000Z',
  merged_at: null,
  closed_at: null,
};

const blockedPullRequestDetail = {
  ...blockedPullRequest,
  diff_summary: { changed_nodes: 3, yops_operations: 0, output_impacts: 0, source_refs: 0 },
  checks: [
    {
      id: 'chk_conflict',
      pull_request_id: 'pr_blocked',
      kind: 'conflict_resolution',
      status: 'blocked',
      title: 'Conflict resolution',
      message: '2 structural conflict(s) require a decision.',
      started_at: null,
      completed_at: null,
    },
  ],
  activity: [],
};

const schemaCheck = {
  ...blockedPullRequestDetail.checks[0],
  id: 'chk_schema',
  kind: 'review_requirement',
  title: 'Merged content against merged Schema',
  message: 'Awaiting decisions.',
};
const withSchemaCheck = {
  ...blockedPullRequestDetail,
  checks: [...blockedPullRequestDetail.checks, schemaCheck],
};

const conflictReview = withChanges({
  draft_id: 'mdraft_1',
  decision_revision: 0,
  decisions: null,
  source_commit_id: 'sha256:feature',
  target_commit_id: 'sha256:main',
  merge_base_commit_id: 'sha256:base',
  nodes: [
    {
      path: 'candidate/extra',
      status: 'source_only',
      presence: { base: false, source: true, target: false },
      slots: [{ key: 'ready', source: true, merged: true, conflict: false }],
    },
    {
      path: 'candidate/product',
      status: 'conflict',
      presence: { base: true, source: true, target: true },
      slots: [
        {
          key: 'owner',
          base: 'base',
          source: 'dev',
          target: 'base',
          merged: 'dev',
          conflict: false,
        },
        {
          key: 'problem',
          base: 'Old problem',
          source: 'Dev problem',
          target: 'Main problem',
          conflict: true,
        },
        { key: 'title', base: 'Old', source: 'Dev title', target: 'Main title', conflict: true },
      ],
    },
    {
      path: 'candidate/requirements',
      status: 'conflict',
      presence: { base: true, source: true, target: true },
      slots: [{ key: 'priority', base: 'may', source: 'should', target: 'must', conflict: true }],
    },
  ],
});
