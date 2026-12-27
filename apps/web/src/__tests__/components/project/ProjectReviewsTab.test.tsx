// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
  configurable: true,
  value: vi.fn(),
});

import { clearAllCache } from '@/hooks/shared/useQuery';
import { useSettingsStore } from '@/store/settingsStore';

const branchInventory = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/shared/useBranches', () => ({ useBranches: branchInventory }));

const pullRequestApi = vi.hoisted(() => ({
  closePullRequest: vi.fn(),
  createPullRequest: vi.fn(),
  fetchCompareCandidates: vi.fn(),
  fetchMergeReview: vi.fn(),
  fetchPullRequest: vi.fn(),
  fetchPullRequests: vi.fn(),
  mergePullRequest: vi.fn(),
  rerunReadiness: vi.fn(),
  saveMergeDecision: vi.fn(),
}));

vi.mock('@/hooks/projects/useProjectPullRequestsApi', () => ({
  useProjectPullRequestsApi: () => pullRequestApi,
}));

const changePreview = vi.hoisted(() =>
  vi.fn(() => ({ changes: undefined, error: null, loading: false }))
);
vi.mock('@/hooks/projects/usePullRequestChangePreview', () => ({
  usePullRequestChangePreview: changePreview,
}));

import { ProjectReviewsTab } from '@/components/project/ProjectReviewsTab';
import { ApiError } from '@/infrastructure/core';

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
  clearAllCache();
  localStorage.clear();
  sessionStorage.clear();
  vi.clearAllMocks();
  changePreview.mockReturnValue({ changes: undefined, error: null, loading: false });
  pullRequestApi.fetchPullRequests.mockResolvedValue({
    pull_requests: [],
    counts: { active: 0, merged: 0 },
  });
  pullRequestApi.fetchCompareCandidates.mockResolvedValue({
    base_branches: ['main', 'release/2026-07'],
    compare_branches: [realCompareCandidate],
  });
  pullRequestApi.createPullRequest.mockReturnValue(new Promise(() => {}));
});

afterEach(() => vi.unstubAllGlobals());

describe('first pull request', () => {
  const props = { projectId: 'fresh', repositoryPath: '/owner/fresh' };
  function inventory(branchHeads: Record<string, string | null>) {
    return {
      branches: Object.keys(branchHeads),
      branchHeads,
      hasFullList: true,
      loading: false,
      error: null,
      refresh: vi.fn(),
    };
  }
  const emptyPage = {
    pull_requests: [],
    counts: { active: 0, merged: 0 },
    page: { next_before: null, total: 0, state_counts: { open: 0, merged: 0, closed: 0 } },
  };
  beforeEach(() => {
    pullRequestApi.fetchPullRequests.mockResolvedValue(emptyPage);
    branchInventory.mockReturnValue(inventory({ main: null }));
  });

  it.each([
    [
      { main: null },
      'No commits yet',
      'Commit to main before comparing branches.',
      '/owner/fresh/workspace-shell',
    ],
    [
      { main: 'a' },
      'Create a second branch',
      'Open tools → Branches',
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
    render(<ProjectReviewsTab {...props} />);
    expect(screen.queryByRole('button', { name: 'Create PR' })).not.toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: title })).toBeVisible();
    expect(screen.getByText(detail)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Open Workspace' })).toHaveAttribute('href', href);
    expect(screen.queryByRole('button', { name: 'Create PR' })).not.toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    expect(pullRequestApi.fetchCompareCandidates).not.toHaveBeenCalled();
    expect(pullRequestApi.createPullRequest).not.toHaveBeenCalled();
  });

  it('keeps an empty read-only list free of write actions', async () => {
    render(<ProjectReviewsTab {...props} canEdit={false} />);
    expect(await screen.findByRole('heading', { name: 'No pull requests yet' })).toBeVisible();
    expect(branchInventory).toHaveBeenCalledWith('fresh', false);
    expect(screen.queryByRole('link', { name: 'Open Workspace' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create PR' })).not.toBeInTheDocument();
  });

  it('offers comparison for distinct heads and lets the server decide eligibility', async () => {
    branchInventory.mockReturnValue(inventory({ main: 'a', dev: 'b' }));
    render(<ProjectReviewsTab {...props} />);
    const open = await screen.findByRole('button', { name: 'Create PR' });
    expect(pullRequestApi.fetchCompareCandidates).not.toHaveBeenCalled();
    fireEvent.click(open);
    await waitFor(() =>
      expect(pullRequestApi.fetchCompareCandidates).toHaveBeenCalledWith('fresh', 'main')
    );
    expect(pullRequestApi.createPullRequest).not.toHaveBeenCalled();
  });

  it('keeps a selected base when returning to the first comparison', async () => {
    branchInventory.mockReturnValue(inventory({ main: 'a', 'release/2026-07': 'b' }));
    render(<ProjectReviewsTab {...props} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Create PR' }));
    await screen.findByDisplayValue('Real feature');
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Base branch' }), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: 'release/2026-07' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back to pull requests' }));
    pullRequestApi.fetchCompareCandidates.mockClear();
    fireEvent.click(await screen.findByRole('button', { name: 'Create PR' }));
    await waitFor(() =>
      expect(pullRequestApi.fetchCompareCandidates).toHaveBeenCalledWith('fresh', 'release/2026-07')
    );
  });

  it('waits for verified branches and offers recovery on read failure', async () => {
    const known = inventory({ main: 'a' });
    branchInventory.mockReturnValue({ ...known, loading: true, hasFullList: false });
    const v = render(<ProjectReviewsTab {...props} />);
    expect(await screen.findByText('Checking branches…')).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Open Workspace' })).not.toBeInTheDocument();
    branchInventory.mockReturnValue({ ...known, error: 'Offline' });
    v.rerender(<ProjectReviewsTab {...props} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Branches unavailable');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(known.refresh).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'Create PR' })).not.toBeInTheDocument();
  });

  it('keeps the tabs when only the current one is empty', async () => {
    pullRequestApi.fetchPullRequests.mockResolvedValue({
      ...emptyPage,
      page: { ...emptyPage.page, state_counts: { open: 0, merged: 1, closed: 0 } },
    });
    render(<ProjectReviewsTab {...props} />);
    expect(await screen.findByRole('heading', { name: 'No open pull requests' })).toBeVisible();
    expect(screen.getByRole('tab', { name: '1 Merged' })).toBeVisible();
    expect(branchInventory).not.toHaveBeenCalled();
  });
});

describe('ProjectReviewsTab', () => {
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
    pullRequestApi.fetchPullRequests.mockResolvedValue({
      pull_requests: [],
      counts: { active: 0, merged: 0 },
    });
    pullRequestApi.fetchPullRequest.mockResolvedValue({
      ...linkedRequest,
      activity: [],
      checks: [],
      diff_summary: { changed_nodes: 0, yops_operations: 0, output_impacts: 0, source_refs: 0 },
    });
    render(<ProjectReviewsTab projectId="proj_real" initialPullRequestNumber={7} />);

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
    render(<ProjectReviewsTab projectId="proj_real" initialPullRequestNumber={7} />);
    const link = await screen.findByRole('link', { name: /Result commit/ });
    const href = new URL(link.getAttribute('href')!, location.href);
    expect(href.searchParams.get('commit')).toBe('sha256:result');
    expect(href.searchParams.get('branch')).toBe(merged.target_branch);
    expect(href.searchParams.get('returnTo')).toBe(
      '/project/proj_real?tab=pull-requests&pr=7&prTab=overview'
    );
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
    render(<ProjectReviewsTab projectId="proj_real" initialPullRequestNumber={9} />);

    expect(await screen.findByText('Audited review')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Activity' }));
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
      <ProjectReviewsTab
        projectId="proj_real"
        initialPullRequestNumber={1}
        initialDetailTab="activity"
        repositoryPath="/team/repo"
      />
    );
    const section = await screen.findByRole('region', { name: 'Pull request audit trail' });
    const events = within(section).getAllByRole('listitem');
    expect(events.map((e) => e.querySelector('h3')?.textContent)).toEqual([
      'Created',
      'Commented',
      'Merged',
    ]);
    expect(within(events[1]).getByText('Continue after lunch.')).toBeVisible();
    expect(within(events[1]).queryByRole('link')).toBeNull();
    const links = within(section).getAllByRole('link');
    expect(
      links.map((link) =>
        new URL(link.getAttribute('href')!, location.origin).searchParams.get('commit')
      )
    ).toEqual([source, target, result]);
    const resultURL = new URL(links[2].getAttribute('href')!, location.origin);
    expect(resultURL.searchParams.get('returnTo')).toBe(
      '/team/repo/pull-requests?pr=1&prTab=activity#pr-event-done'
    );
    fireEvent.click(within(section).getByText('1 recorded choice'));
    expect(within(section).getByText('From source')).toBeVisible();
  });
  it('does not fill missing activity with reconstructed events', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue({
      ...blockedPullRequestDetail,
      status: 'closed',
      merge_draft_id: null,
      activity: [],
    });
    render(
      <ProjectReviewsTab
        projectId="proj_real"
        initialPullRequestNumber={1}
        initialDetailTab="activity"
      />
    );
    const section = await screen.findByRole('region', { name: 'Pull request audit trail' });
    expect(within(section).getByText('No pull request activity has been recorded.')).toBeVisible();
    expect(within(section).queryByRole('listitem')).toBeNull();
  });

  it('renders the pull request list with the State page visual constitution', () => {
    render(<ProjectReviewsTab />);

    expect(screen.getByRole('heading', { name: 'Pull requests' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create PR' })).toHaveTextContent('New pull request');
    expect(
      screen.getByPlaceholderText('Search #number, title, author, or branch')
    ).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '3 Open' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '1 Merged' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '0 Closed' })).toBeInTheDocument();
    expect(screen.getByText('Release note cleanup')).toBeInTheDocument();
    expect(screen.getByText('PRD Schema v3 rollout')).toBeInTheDocument();
    expect(screen.getByText('Audience handoff updates')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /View PR #17:/ })).toHaveTextContent(
      'Ready to merge'
    );
    expect(screen.getByRole('button', { name: /View PR #18:/ })).toHaveTextContent(
      'Needs decision'
    );
    expect(screen.queryByRole('button', { name: 'Dismiss' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Owners/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Release lane/ })).not.toBeInTheDocument();
  });

  it('remembers the PR group and its Open filter independently of the search and detail target', () => {
    const page = render(<ProjectReviewsTab />);
    fireEvent.change(screen.getByRole('combobox', { name: 'Pull request status' }), {
      target: { value: 'ready' },
    });
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '#14' } });
    fireEvent.click(screen.getByRole('tab', { name: '1 Merged' }));
    page.unmount();
    const returned = render(<ProjectReviewsTab />);
    expect(screen.getByRole('tab', { name: '1 Merged' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('searchbox')).toHaveValue('');
    fireEvent.click(screen.getByRole('tab', { name: '3 Open' }));
    expect(screen.getByRole('combobox', { name: 'Pull request status' })).toHaveValue('ready');
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear filters' })[0]);
    returned.unmount();
    render(<ProjectReviewsTab />);
    expect(screen.getByRole('combobox', { name: 'Pull request status' })).toHaveValue('all');
  });

  it('keeps a number search across groups and restores the Open status filter until cleared', () => {
    render(<ProjectReviewsTab />);
    const search = screen.getByRole('searchbox', { name: 'Search pull requests' });
    fireEvent.change(search, { target: { value: '#14' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Pull request status' }), {
      target: { value: 'ready' },
    });
    expect(
      screen.getByRole('heading', { name: 'No matching open pull requests' })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: '1 Merged' }));
    expect(search).toHaveValue('#14');
    expect(screen.queryByRole('combobox', { name: 'Pull request status' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /View PR #14:/ })).toBeInTheDocument();
    expect(screen.getByText('1 of 1')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: '3 Open' }));
    expect(screen.getByRole('combobox', { name: 'Pull request status' })).toHaveValue('ready');
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear filters' })[0]);
    expect(search).toHaveValue('');
    expect(search).toHaveFocus();
    expect(screen.getAllByRole('button', { name: /^View PR #/ })).toHaveLength(3);
    fireEvent.change(search, { target: { value: '17' } });
    expect(screen.getAllByRole('button', { name: /^View PR #/ })).toHaveLength(1);
    expect(screen.getByRole('button', { name: /View PR #17:/ })).toBeInTheDocument();
  });

  it('preserves the list context when returning from an existing PR', () => {
    render(<ProjectReviewsTab />);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search pull requests' }), {
      target: { value: '#17' },
    });
    fireEvent.change(screen.getByRole('combobox', { name: 'Pull request status' }), {
      target: { value: 'ready' },
    });
    fireEvent.click(screen.getByRole('button', { name: /View PR #17:/ }));
    fireEvent.click(screen.getByRole('button', { name: /Pull requests \/ #17/ }));
    expect(screen.getByRole('searchbox', { name: 'Search pull requests' })).toHaveValue('#17');
    expect(screen.getByRole('combobox', { name: 'Pull request status' })).toHaveValue('ready');
    expect(screen.getByRole('tab', { name: '3 Open' })).toHaveAttribute('aria-selected', 'true');
  });

  it('supports keyboard group navigation and distinguishes an empty group from a filtered list', () => {
    render(<ProjectReviewsTab />);
    fireEvent.keyDown(screen.getByRole('tab', { name: '3 Open' }), { key: 'End' });
    expect(screen.getByRole('tab', { name: '0 Closed' })).toHaveFocus();
    expect(screen.getByRole('heading', { name: 'No closed pull requests' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument();

    fireEvent.keyDown(screen.getByRole('tab', { name: '0 Closed' }), { key: 'ArrowRight' });
    fireEvent.change(screen.getByRole('combobox', { name: 'Pull request status' }), {
      target: { value: 'checking' },
    });
    expect(
      screen.getByRole('heading', { name: 'No matching open pull requests' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'No open pull requests' })
    ).not.toBeInTheDocument();
  });

  it('shows loading and failure separately from empty data and retries the list request', async () => {
    let rejectList!: (error: Error) => void;
    pullRequestApi.fetchPullRequests.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectList = reject;
        })
    );
    render(<ProjectReviewsTab projectId="proj_real" />);
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByText('Propose your first change')).not.toBeInTheDocument();
    expect(screen.getByRole('searchbox')).toBeDisabled();

    rejectList(new Error('Connection unavailable'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Connection unavailable');
    expect(screen.queryByText('Propose your first change')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(
      await screen.findByRole('heading', { name: 'Propose your first change' })
    ).toBeInTheDocument();
    expect(pullRequestApi.fetchPullRequests).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: 'Create PR' })).toBeEnabled();
    expect(screen.getAllByText('New pull request')).toHaveLength(1);
    expect(screen.getByRole('searchbox')).toBeEnabled();
  });

  it('sends only the final term when the PR search changes rapidly', async () => {
    render(<ProjectReviewsTab projectId="search-repo" />);
    const search = screen.getByRole('searchbox');
    await waitFor(() => expect(search).toBeEnabled());

    for (const value of ['re', 'rele', '  release  ']) {
      fireEvent.change(search, { target: { value } });
    }
    expect(pullRequestApi.fetchPullRequests).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(pullRequestApi.fetchPullRequests).toHaveBeenLastCalledWith(
        'search-repo',
        expect.objectContaining({ query: 'release' })
      )
    );
    expect(pullRequestApi.fetchPullRequests).toHaveBeenCalledTimes(2);
  });

  it('cancels an obsolete list page when switching filters', async () => {
    const page = {
      pull_requests: [],
      counts: { active: 51, merged: 2 },
      page: { next_before: 32, total: 51, state_counts: { open: 51, merged: 1, closed: 1 } },
    };
    pullRequestApi.fetchPullRequests
      .mockResolvedValueOnce(page)
      .mockImplementationOnce(() => new Promise(() => {}))
      .mockResolvedValueOnce({
        ...page,
        page: { ...page.page, next_before: null, total: 0 },
      });
    render(<ProjectReviewsTab projectId="large-private-repo" />);

    fireEvent.click(await screen.findByRole('button', { name: 'Next page' }));
    const [, older] = pullRequestApi.fetchPullRequests.mock.lastCall!;
    expect(older).toMatchObject({ limit: 20, before: 32, status: 'active' });
    expect(older.signal.aborted).toBe(false);
    fireEvent.click(screen.getByRole('tab', { name: /Merged/ }));
    expect(older.signal.aborted).toBe(true);
    expect(pullRequestApi.fetchPullRequests).toHaveBeenLastCalledWith(
      'large-private-repo',
      expect.objectContaining({ limit: 20, before: undefined, state: 'merged' })
    );
    expect(await screen.findByRole('heading', { name: 'No merged pull requests' })).toBeVisible();
  });

  it('opens a compare-first create flow with available PR branches', () => {
    render(<ProjectReviewsTab />);

    fireEvent.click(screen.getByRole('button', { name: /Create PR/i }));

    expect(screen.getByRole('heading', { name: 'New pull request' })).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'Creation summary' })).toHaveTextContent(
      'Ready to create'
    );
    expect(screen.getByRole('combobox', { name: 'Source branch' })).toHaveTextContent(
      'outputs/bundle-refresh'
    );
    expect(screen.getByRole('combobox', { name: 'Base branch' })).toHaveTextContent('main');
    expect(screen.getByLabelText('Title')).toHaveValue('Output bundle refresh');
    expect(screen.getByText('YOps changes')).toBeInTheDocument();
    expect(screen.getByText('Source commit')).toBeInTheDocument();
    expect(screen.getByText('Base commit')).toBeInTheDocument();
    expect(screen.getByText(/differs between/i)).toBeInTheDocument();
    expect(screen.queryByText(/\+112/)).not.toBeInTheDocument();
    const create = screen.getByRole('button', { name: 'Create pull request' });
    expect(create).toHaveAttribute('data-variant', 'default');
    expect(create).toHaveClass('bg-[var(--action)]', 'text-[var(--on-accent)]');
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
    render(<ProjectReviewsTab projectId="proj_real" />);
    fireEvent.click(await screen.findByRole('button', { name: /Create PR/i }));
    await screen.findByDisplayValue('Real feature');
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'My review title' } });
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Source branch' }), {
      key: 'ArrowDown',
    });
    fireEvent.click(await screen.findByRole('option', { name: /feature\/behind/i }));
    expect(screen.getByLabelText('Title')).toHaveValue('My review title');
    expect(screen.getByLabelText('Description')).toHaveValue(behindCompareCandidate.description);
    expect(screen.getByRole('combobox', { name: 'Source branch' })).not.toHaveTextContent(
      'Behind base'
    );

    fireEvent.change(screen.getByLabelText('Description'), {
      target: { value: 'My review notes' },
    });
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Base branch' }), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: 'release/2026-07' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Create pull request' })).toBeEnabled()
    );
    expect(screen.getByRole('combobox', { name: 'Source branch' })).toHaveTextContent(
      'real/feature'
    );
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
    render(<ProjectReviewsTab projectId="proj_real" onPullRequestNumberChange={navigate} />);
    fireEvent.click(await screen.findByRole('button', { name: /Create PR/i }));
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
    render(<ProjectReviewsTab projectId="proj_real" />);
    fireEvent.click(await screen.findByRole('button', { name: /Create PR/i }));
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
    render(<ProjectReviewsTab projectId="proj_real" />);
    fireEvent.click(await screen.findByRole('button', { name: /Create PR/i }));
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
    render(<ProjectReviewsTab projectId="proj_real" />);
    fireEvent.click(await screen.findByRole('button', { name: /Create PR/i }));
    await screen.findByDisplayValue('Real feature');
    fireEvent.change(screen.getByLabelText('Description'), {
      target: { value: 'Keep these notes' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create pull request' }));
    expect(screen.getByRole('button', { name: 'Creating...' })).toBeDisabled();
    expect(screen.getByLabelText('Title')).toBeDisabled();
    expect(screen.getByLabelText('Description')).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Source branch' })).toBeDisabled();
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
    render(<ProjectReviewsTab projectId="check-refresh" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Create PR' }));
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
    render(<ProjectReviewsTab projectId="unsupported-pr" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Create PR' }));
    await screen.findByText(/State format that pull requests cannot read/);
    expect(screen.getByRole('combobox', { name: 'Base branch' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Create pull request' })).toBeDisabled();
    expect(screen.queryByText(/0 changes|0 ahead|0 nodes/)).not.toBeInTheDocument();
    expect(changePreview).toHaveBeenLastCalledWith('unsupported-pr', undefined, undefined);
  });

  it('shows both sides of a field instead of a truncated one-line diff', () => {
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
          beforeValue: 'No value recorded',
          id: 'added:candidate/requirements/personalized_learning_path/title',
          kind: 'added',
          op: 'ADD',
          path: 'candidate/requirements/personalized_learning_path/title',
          reason: 'Added requirement title',
          summary: 'Added requirement title',
        },
      ],
      error: null,
      loading: false,
    });
    render(<ProjectReviewsTab />);

    fireEvent.click(screen.getByRole('button', { name: /Create PR/i }));

    expect(screen.getByText('candidate.product')).toBeInTheDocument();
    expect(document.body.textContent).toContain('main problem text that stays fully visible');
    expect(document.body.textContent).toContain('dev problem text that stays fully visible');
    expect(screen.getByText('Added in outputs/bundle-refresh')).toBeInTheDocument();
    expect(screen.getByText('个性化学习路径推荐')).toBeInTheDocument();
    expect(screen.queryByText('No value recorded')).not.toBeInTheDocument();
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
    render(<ProjectReviewsTab projectId="proj_real" />);

    fireEvent.click(await screen.findByRole('button', { name: /Create PR/i }));
    expect(await screen.findByDisplayValue('Real feature')).toBeInTheDocument();
    expect(changePreview).toHaveBeenLastCalledWith(
      'proj_real',
      'sha256:source-preview',
      'sha256:fork-point'
    );
  });

  it('creates a project PR from the exact commit snapshot shown by compare', async () => {
    render(<ProjectReviewsTab projectId="proj_real" />);

    fireEvent.click(await screen.findByRole('button', { name: /Create PR/i }));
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
    render(<ProjectReviewsTab projectId="proj_real" />);

    fireEvent.click(await screen.findByRole('button', { name: /Create PR/i }));

    const baseSelect = await screen.findByRole('combobox', { name: 'Base branch' });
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
      .mockResolvedValueOnce({ base_branches: ['main'], compare_branches: [] })
      .mockResolvedValue({
        base_branches: ['main'],
        compare_branches: [realCompareCandidate],
      });
    render(<ProjectReviewsTab projectId="proj_real" />);

    fireEvent.click(await screen.findByRole('button', { name: /Create PR/i }));
    expect(
      await screen.findByText('No other committed branches can be compared with this base.')
    ).toBeInTheDocument();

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
    render(<ProjectReviewsTab projectId="proj_real" />);

    fireEvent.click(await screen.findByRole('button', { name: /Create PR/i }));
    await waitFor(() => {
      expect(screen.getByLabelText('Title')).toHaveValue('Real feature');
    });
    const sourceSelect = screen.getByRole('combobox', { name: 'Source branch' });
    fireEvent.keyDown(sourceSelect, { key: 'ArrowDown' });
    const behindOption = await screen.findByRole('option', { name: /feature\/behind/i });
    expect(behindOption).toHaveTextContent('Behind base');

    fireEvent.click(behindOption);
    expect(screen.getByRole('button', { name: 'Create pull request' })).toBeDisabled();
    expect(screen.getAllByText(/Behind base/).length).toBeGreaterThan(0);
  });

  it('shows committed source branches even when the selected base has no commit', async () => {
    pullRequestApi.fetchCompareCandidates.mockResolvedValue({
      base_branches: ['main', 'feature/first-commit'],
      compare_branches: [emptyBaseCompareCandidate],
    });
    render(<ProjectReviewsTab projectId="proj_real" />);

    fireEvent.click(await screen.findByRole('button', { name: /Create PR/i }));

    const sourceSelect = await screen.findByRole('combobox', { name: 'Source branch' });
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
    render(<ProjectReviewsTab projectId="proj_real" />);

    fireEvent.click(await screen.findByRole('button', { name: /Create PR/i }));
    expect(await screen.findByDisplayValue('Real feature')).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Base branch' }), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: 'release/2026-07' }));

    await waitFor(() => {
      expect(pullRequestApi.fetchCompareCandidates).toHaveBeenLastCalledWith(
        'proj_real',
        'release/2026-07'
      );
    });
    expect(screen.getByRole('button', { name: 'Create pull request' })).toBeDisabled();
    expect(screen.getByText('Loading branch comparisons...')).toBeInTheDocument();
  });

  it('aligns the form to the first committed base when the default main branch is empty', async () => {
    pullRequestApi.fetchCompareCandidates.mockImplementation((_projectId: string, base: string) =>
      base === 'main'
        ? Promise.resolve({
            base_branches: ['feature/prd-audience'],
            compare_branches: [],
          })
        : Promise.resolve({
            base_branches: ['feature/prd-audience'],
            compare_branches: [],
          })
    );
    render(<ProjectReviewsTab projectId="proj_real" />);

    fireEvent.click(await screen.findByRole('button', { name: /Create PR/i }));

    await waitFor(() => {
      expect(pullRequestApi.fetchCompareCandidates).toHaveBeenLastCalledWith(
        'proj_real',
        'feature/prd-audience'
      );
    });
    expect(screen.getByRole('combobox', { name: 'Base branch' })).toHaveTextContent(
      'feature/prd-audience'
    );
    expect(
      await screen.findByText('No other committed branches can be compared with this base.')
    ).toBeInTheDocument();
  });

  it('returns to the open PR list after creation and highlights the new PR', () => {
    render(<ProjectReviewsTab />);

    fireEvent.click(screen.getByRole('button', { name: /Create PR/i }));
    expect(screen.getByRole('heading', { name: 'New pull request' })).toBeInTheDocument();
    expect(screen.getByLabelText('Title')).toHaveValue('Output bundle refresh');
    fireEvent.click(screen.getByRole('button', { name: 'Create pull request' }));

    expect(screen.getByRole('heading', { name: 'Pull requests' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '4 Open' })).toBeInTheDocument();
    expect(screen.getByText('Output bundle refresh')).toBeInTheDocument();
    expect(screen.getByText('New')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /View PR #20:/ })).toHaveTextContent('Checks queued');
    expect(screen.queryByText('Merge simulation')).not.toBeInTheDocument();
  });

  it('opens existing PRs into a structured PR detail skeleton', () => {
    render(<ProjectReviewsTab />);

    fireEvent.click(screen.getAllByRole('button', { name: /^View PR #/ })[0]);

    expect(screen.getByText('Overview')).toBeInTheDocument();
    expect(screen.getByText('Changes')).toBeInTheDocument();
    expect(screen.getByText('release_plan')).toBeInTheDocument();
    expect(screen.getByText('Merged result preview')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Overview'));
    expect(screen.getByText('Merge readiness')).toBeInTheDocument();
    expect(screen.getByText('Change summary')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /View all checks/i })).toBeInTheDocument();
    fireEvent.click(screen.getByText('Changes'));
    expect(screen.getByText('changedNodes')).toBeInTheDocument();
    expect(screen.getByText('Why / Source')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Checks'));
    expect(screen.getByText('Source commit')).toBeInTheDocument();
    expect(screen.getByText('Merge simulation')).toBeInTheDocument();
  });

  it('moves a newly opened PR to ready after rerunning readiness', () => {
    render(<ProjectReviewsTab />);

    fireEvent.click(screen.getByRole('button', { name: /Create PR/i }));
    expect(screen.getByRole('heading', { name: 'New pull request' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Create pull request' }));
    fireEvent.click(screen.getAllByRole('button', { name: /^View PR #/ })[0]);

    expect(screen.getByText('Checks queued')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Rerun readiness' }));

    expect(screen.getByText('Ready to merge')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Merge PR' })).toBeEnabled();
  });

  it('checks access before offering operations and still lets a reader inspect changes', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue(blockedPullRequestDetail);
    pullRequestApi.fetchMergeReview.mockResolvedValue(conflictReview);
    render(
      <ProjectReviewsTab canEdit={false} projectId="proj_real" initialPullRequestNumber={1} />
    );
    await screen.findByText(/Read-only access/);
    fireEvent.click(screen.getByRole('tab', { name: 'Changes' }));
    expect(
      await screen.findByRole('button', { name: 'Inspect candidate.product.problem' })
    ).toBeEnabled();
    for (const name of ['Merge PR', 'Close PR', 'Rerun readiness', 'Keep main', 'Reset']) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    expect(pullRequestApi.saveMergeDecision).not.toHaveBeenCalled();
    expect(pullRequestApi.closePullRequest).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Pull requests \/ #1/ }));
    expect(screen.queryByRole('button', { name: 'Create PR' })).toBeNull();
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
    pullRequestApi.fetchMergeReview.mockResolvedValue({ ...conflictReview, nodes: [] });
    pullRequestApi.mergePullRequest.mockRejectedValueOnce(
      new ApiError('FORBIDDEN', 'You cannot merge into main.')
    );
    render(<ProjectReviewsTab projectId="proj_real" initialPullRequestNumber={1} />);
    const begin = async () => {
      const merge = await screen.findByRole('button', { name: 'Merge PR' });
      await waitFor(() => expect(merge).toBeEnabled());
      fireEvent.click(merge);
    };
    await begin();
    expect(await screen.findByText(/The PR, branch versions or checks changed/)).toBeVisible();
    expect(screen.getByText('Refresh required')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Confirm merge' })).toBeNull();
    expect(pullRequestApi.mergePullRequest).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh PR' }));
    await waitFor(() => expect(pullRequestApi.fetchMergeReview).toHaveBeenCalledTimes(2));
    await begin();
    const confirm = await screen.findByRole('button', { name: 'Confirm merge' });
    await waitFor(() => expect(confirm).toBeEnabled());
    fireEvent.click(confirm);
    expect(
      await screen.findByText(/You cannot merge into main.*Ask someone with merge access/)
    ).toBeVisible();
    expect(screen.getByText('Merge permission required')).toBeVisible();
    expect(screen.queryByText('Ready to merge')).toBeNull();
    expect(screen.queryByRole('link', { name: /Result commit/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Merge PR' })).toBeDisabled();
    expect(pullRequestApi.mergePullRequest).toHaveBeenCalledTimes(1);
  });

  it('moves a merged PR into the merged list only after confirmation', () => {
    render(<ProjectReviewsTab />);

    fireEvent.click(screen.getAllByRole('button', { name: /^View PR #/ })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Merge PR' }));
    expect(screen.getByRole('button', { name: 'Confirm merge' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Close PR' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Merge PR' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm merge' }));
    expect(screen.queryByRole('link', { name: /Result commit/ })).toBeNull();

    expect(screen.getByRole('heading', { name: 'Pull requests' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '2 Open' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '2 Merged' })).toBeInTheDocument();
    expect(screen.getByText('Release note cleanup')).toBeInTheDocument();
    expect(screen.getByText('Just merged')).toBeInTheDocument();
    expect(screen.getAllByText(/^Merged$/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByText('Release note cleanup').closest('button')!);
    expect(screen.getByText('Merged')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Merge PR' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Rerun readiness' })).not.toBeInTheDocument();
  });

  it('closes an open PR without merging and moves it into the closed list', () => {
    render(<ProjectReviewsTab />);

    fireEvent.click(screen.getAllByRole('button', { name: /^View PR #/ })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Close PR' }));

    expect(screen.getByText(/Close without merging/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Merge PR' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('button', { name: 'Confirm close' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close PR' }));

    fireEvent.click(screen.getByRole('button', { name: 'Confirm close' }));

    expect(screen.getByRole('heading', { name: 'Pull requests' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '2 Open' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '1 Closed' })).toBeInTheDocument();
    expect(screen.getByText('Release note cleanup')).toBeInTheDocument();
    expect(screen.getByText('Just closed')).toBeInTheDocument();
    expect(screen.getAllByText(/^Closed$/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByText('Release note cleanup').closest('button')!);
    expect(screen.getByText('Closed')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Merge PR' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Rerun readiness' })).not.toBeInTheDocument();
  });

  it('applies a selected conflict side and enables merge on a blocked PR', () => {
    render(<ProjectReviewsTab />);

    fireEvent.click(screen.getAllByRole('button', { name: /^View PR #/ })[1]);
    fireEvent.click(screen.getByText('Changes'));

    expect(
      screen.getByText('Review the blocked checks and unresolved changes.')
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Merge PR' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Apply resolution' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Use feature' }));

    expect(screen.getByText('All conflicts decided. Merge is ready.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Merge PR' })).toBeEnabled();
    expect(screen.queryByRole('checkbox', { name: 'Use feature' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Edit merged value' }));
    expect(screen.getByRole('checkbox', { name: 'Use feature' })).toBeChecked();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Keep main' }));
    expect(screen.getByRole('button', { name: 'Merge PR' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Edit merged value' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Keep main' })).not.toBeInTheDocument();
  });

  it('resolves each conflicting field on its own before merging a project PR', async () => {
    pullRequestApi.fetchPullRequests.mockResolvedValue({
      pull_requests: [blockedPullRequest],
      counts: { active: 1, merged: 0 },
    });
    pullRequestApi.fetchPullRequest.mockResolvedValue(blockedPullRequestDetail);
    pullRequestApi.fetchMergeReview.mockResolvedValue(conflictReview);
    pullRequestApi.saveMergeDecision.mockResolvedValue(1);
    pullRequestApi.mergePullRequest.mockResolvedValue({
      ...blockedPullRequestDetail,
      merge_commit_id: 'sha256:merged',
      status: 'merged',
    });

    render(<ProjectReviewsTab projectId="proj_real" />);

    fireEvent.click(await screen.findByRole('button', { name: /^View PR #/ }));
    expect(await screen.findByRole('heading', { name: 'Resolve conflict' })).toBeInTheDocument();
    expect(await screen.findByText('2 of 2 conflicts still need a decision.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Merge PR' })).toBeDisabled();

    fireEvent.click(screen.getByRole('radio', { name: 'Keep main for problem' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Write a value for title' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Custom value for title' }), {
      target: { value: 'My own title' },
    });
    expect(screen.getByText('1 of 2 conflicts still need a decision.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Next conflict/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Use review/pr-demo' }));
    expect(screen.getByText('All conflicts decided. Saving decisions…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Merge PR' })).toBeDisabled();

    const decisions = {
      conflictResolutions: {
        'candidate/product': {
          edit: {
            key: 'product',
            slots: { owner: 'dev', problem: 'Main problem', title: 'My own title' },
            children: [],
          },
        },
        'candidate/requirements': {
          edit: { key: 'requirements', slots: { priority: 'should' }, children: [] },
        },
      },
      keepFromSource: ['candidate/extra'],
      keepFromTarget: [],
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
    render(<ProjectReviewsTab projectId="proj_real" initialPullRequestNumber={1} />);
    await screen.findByRole('heading', { name: blockedPullRequest.title });
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    expect(screen.getByText('6 of 6 passed')).toBeVisible();
    expect(screen.getByText('Checks outdated')).toBeVisible();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Merge PR' })).toBeDisabled());
    if (state !== 'loading')
      await screen.findAllByText(/Recorded checks apply to old branch versions/);
    expect(screen.queryByText('Ready to merge')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Merge PR' }));
    expect(pullRequestApi.mergePullRequest).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Rerun readiness' })).toBeEnabled();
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
    render(<ProjectReviewsTab projectId="proj_real" initialPullRequestNumber={1} />);
    await screen.findByRole('heading', { name: blockedPullRequest.title });
    expect(screen.getAllByText(/Schema migration required on dev/)[0]).toBeVisible();
    expect(screen.getByRole('link', { name: /Open dev Workspace/ })).toHaveAttribute(
      'href',
      '/project/proj_real?tab=workspaces&branch=dev'
    );
    expect(screen.getByRole('button', { name: 'Merge PR' })).toBeDisabled();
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
    render(<ProjectReviewsTab projectId="proj_real" initialPullRequestNumber={1} />);
    await screen.findByRole('heading', { name: blockedPullRequest.title });
    fireEvent.click(screen.getByRole('tab', { name: 'Changes' }));
    expect(await screen.findByRole('link', { name: 'Open dev Workspace' })).toHaveAttribute(
      'href',
      '/project/proj_real?tab=workspaces&branch=dev'
    );
    expect(screen.getByRole('button', { name: 'Merge PR' })).toBeDisabled();
  });

  it('previews another PR in the split browser without loading its full review', async () => {
    useSettingsStore.setState({ designVariant: 'design2' });
    pullRequestApi.fetchPullRequests.mockResolvedValue({
      pull_requests: [
        blockedPullRequest,
        { ...blockedPullRequest, id: 'pr_second', number: 2, title: 'Update event capacity' },
      ],
      counts: { active: 2, merged: 0 },
    });
    try {
      render(<ProjectReviewsTab projectId="proj_real" />);
      const index = await screen.findByRole('navigation', { name: 'Pull request index' });
      fireEvent.click(within(index).getByRole('button', { name: /Update event capacity/ }));
      const preview = screen.getByRole('article', { name: 'Pull request preview' });
      expect(within(preview).getByRole('heading', { name: 'Update event capacity' })).toBeVisible();
      expect(within(preview).getByRole('button', { name: 'Open PR #2' })).toBeEnabled();
      expect(pullRequestApi.fetchPullRequest).not.toHaveBeenCalled();
    } finally {
      useSettingsStore.setState({ designVariant: 'design1' });
    }
  });

  it('keeps an outdated ready result out of the ready lane', async () => {
    useSettingsStore.setState({ designVariant: 'design3' });
    pullRequestApi.fetchPullRequests.mockResolvedValue({
      pull_requests: [
        { ...blockedPullRequest, status: 'ready', readiness_current: false },
        {
          ...blockedPullRequest,
          id: 'pr_current',
          number: 2,
          status: 'ready',
          readiness_current: true,
        },
        { ...blockedPullRequest, id: 'pr_checking', number: 3, status: 'checking' },
      ],
      counts: { active: 3, merged: 0 },
    });
    try {
      render(<ProjectReviewsTab projectId="proj_real" />);
      for (const [lane, number] of [
        ['Needs attention', 1],
        ['Ready', 2],
        ['In progress', 3],
      ] as const) {
        const region = await screen.findByRole('region', { name: lane, exact: true });
        expect(
          within(region).getByRole('button', { name: new RegExp('^View PR #' + number + ':') })
        ).toBeVisible();
        expect(within(region).getAllByRole('listitem')).toHaveLength(1);
      }
    } finally {
      useSettingsStore.setState({ designVariant: 'design1' });
    }
  });

  it('links directly from the review desk to the checks of a previously blocked PR', async () => {
    useSettingsStore.setState({ designVariant: 'design3' });
    pullRequestApi.fetchPullRequests.mockResolvedValue({
      pull_requests: [{ ...blockedPullRequest, readiness_current: false }],
      counts: { active: 1, merged: 0 },
    });
    try {
      render(<ProjectReviewsTab projectId="proj_real" repositoryPath="/team/spec" />);
      const checks = await screen.findByRole('link', { name: 'Checks for PR #1' });
      expect(checks).toHaveAttribute('href', '/team/spec/pull-requests?pr=1&prTab=checks');
      const row = screen.getByRole('button', { name: /View PR #1:/ });
      expect(row).toHaveAccessibleDescription(/Checks outdated.*Previously blocked/);
      expect(row).toHaveTextContent('Previously blocked');
      expect(row).toHaveTextContent('Checks outdated');
      expect(pullRequestApi.rerunReadiness).not.toHaveBeenCalled();
    } finally {
      useSettingsStore.setState({ designVariant: 'design1' });
    }
  });

  it('shows current check records independently from the PR decision, without loading details', async () => {
    const items = [
      {
        ...blockedPullRequest,
        check_states: [
          { kind: 'schema_compatibility', status: 'blocked' },
          { kind: 'permission', status: 'passed' },
        ],
      },
      {
        ...blockedPullRequest,
        number: 2,
        id: 'pr_2',
        status: 'ready',
        readiness_current: false,
        check_states: [{ kind: 'permission', status: 'passed' }],
      },
      { ...blockedPullRequest, number: 3, id: 'pr_3', status: 'open', check_states: [] },
      { ...blockedPullRequest, number: 4, id: 'pr_4', status: 'ready' },
    ];
    pullRequestApi.fetchPullRequests.mockResolvedValue({
      pull_requests: items,
      counts: { active: 4, merged: 0 },
      page: { next_before: null, total: 4, state_counts: { open: 4, merged: 0, closed: 0 } },
    });
    render(<ProjectReviewsTab projectId="repo-checks" repositoryPath="/team/checks" />);
    for (const [index, summary] of [
      '1 blocked · 2 total',
      '1 previous',
      'No results yet',
      'View checks',
    ].entries()) {
      const shortcut = await screen.findByRole('link', { name: `Checks for PR #${index + 1}` });
      expect(shortcut).toHaveTextContent(summary);
      expect(shortcut).toHaveAttribute(
        'href',
        `/team/checks/pull-requests?pr=${index + 1}&prTab=checks`
      );
    }
    expect(screen.getByRole('link', { name: 'Checks for PR #1' })).toHaveAttribute(
      'title',
      expect.stringContaining('schema compatibility · blocked')
    );
    expect(screen.getByRole('button', { name: /View PR #2:/ })).toHaveTextContent(
      'Checks outdated'
    );
    expect(pullRequestApi.fetchPullRequest).not.toHaveBeenCalled();
  });

  it('marks a stored ready PR outdated in the list when either branch moved', async () => {
    pullRequestApi.fetchPullRequests.mockResolvedValue({
      pull_requests: [{ ...blockedPullRequest, status: 'ready', readiness_current: false }],
      counts: { active: 1, merged: 0 },
    });
    render(<ProjectReviewsTab projectId="proj_real" />);
    const row = await screen.findByRole('button', { name: /View PR #1:/ });
    expect(row).toHaveTextContent('Checks outdated');
    expect(row).not.toHaveTextContent('Ready to merge');
  });

  it('replaces the migration action with rerun guidance after the source branch moves', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue({
      ...blockedPullRequestDetail,
      status: 'blocked',
      readiness_current: false,
      required_action: { kind: 'schema_migration', branch: 'dev' },
    });
    render(<ProjectReviewsTab projectId="proj_real" initialPullRequestNumber={1} />);
    await screen.findByRole('heading', { name: blockedPullRequest.title });
    expect(screen.getByText('Checks outdated')).toBeVisible();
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
      render(<ProjectReviewsTab projectId="proj_real" initialPullRequestNumber={1} />);
    });
    const mergeButton = () => screen.getByRole('button', { name: 'Merge PR' });
    const header = within(
      screen.getByRole('heading', { name: blockedPullRequest.title }).closest('header')!
    );
    expect(header.getByText('Loading comparison')).toBeVisible();
    expect(header.queryByText('Checks running')).toBeNull();
    expect(mergeButton()).toBeDisabled();

    await act(async () => finishComparison());
    expect(mergeButton()).toBeEnabled();
    expect(header.getByText('Ready to merge')).toBeVisible();

    vi.useFakeTimers();
    try {
      fireEvent.click(screen.getByRole('tab', { name: 'Changes' }));
      fireEvent.click(screen.getByRole('button', { name: 'Reset', exact: true }));
      expect(mergeButton()).toBeDisabled();
      expect(header.queryByText('Ready to merge')).not.toBeInTheDocument();
      expect(header.getByText('Needs decision')).toBeVisible();
      fireEvent.click(screen.getByRole('button', { name: 'Keep main', exact: true }));
      expect(header.getByText('Saving choices')).toBeVisible();
      expect(header.queryByText('Checks running')).toBeNull();
      expect(mergeButton()).toBeDisabled();

      await act(async () => vi.runOnlyPendingTimersAsync());
      expect(mergeButton()).toBeEnabled();
      expect(header.getByText('Ready to merge')).toBeVisible();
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
          ...blockedPullRequestDetail.checks[0],
          id: 'failed',
          title: 'Failed evidence',
          status: 'failed',
          message: 'Verification failed.',
        },
        {
          ...blockedPullRequestDetail.checks[0],
          id: 'running',
          title: 'Running evidence',
          status: 'running',
          message: 'Verification is running.',
        },
        {
          ...blockedPullRequestDetail.checks[0],
          id: 'provider',
          title: 'Constraints',
          status: 'passed',
          message: 'No CommitV2 Statement constraint provider configured.',
        },
        {
          ...blockedPullRequestDetail.checks[0],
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
    render(<ProjectReviewsTab projectId="proj_real" initialPullRequestNumber={1} />);
    await screen.findByRole('heading', { name: 'Resolve conflict' });
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    expect(await screen.findByText('3 changed nodes · 5 changed fields')).toBeInTheDocument();
    const overview = screen.getByRole('tabpanel', { name: 'Overview' });
    expect(within(overview).getByText('Conflicts').nextElementSibling).toHaveTextContent('2');
    expect(screen.getByText('abcdef1')).toBeInTheDocument();
    expect(screen.queryByText('rollout.stage')).not.toBeInTheDocument();
    expect(screen.queryByText('release_plan.rollout.branch')).not.toBeInTheDocument();
    expect(within(overview).getByText('Failed')).toBeInTheDocument();
    expect(within(overview).getByText('Running')).toBeInTheDocument();

    fireEvent.keyDown(screen.getByRole('tab', { name: 'Overview' }), { key: 'End' });
    expect(screen.getByRole('tab', { name: 'Activity' })).toHaveFocus();
    expect(screen.getByRole('tab', { name: 'Activity' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Activity' }), { key: 'ArrowLeft' });
    expect(screen.getByRole('tab', { name: 'Checks' })).toHaveFocus();
    expect(screen.getByRole('tab', { name: 'Checks' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('No CommitV2 Statement constraint provider configured.')).toBeVisible();
    expect(screen.getByText('Failed')).toBeVisible();
    const evidence = screen.getByText('View full evidence');
    fireEvent.click(evidence);
    expect(evidence.closest('details')).toHaveAttribute('open');
  });

  it('waits for a route-owned detail before offering actions on a list row', async () => {
    pullRequestApi.fetchPullRequests.mockResolvedValue({
      pull_requests: [blockedPullRequest],
      counts: { active: 1, merged: 0 },
    });
    const navigate = vi.fn();
    render(<ProjectReviewsTab projectId="proj_real" onPullRequestNumberChange={navigate} />);
    fireEvent.click(await screen.findByRole('button', { name: /View PR #1:/ }));
    expect(navigate).toHaveBeenCalledWith(1);
    expect(screen.queryByRole('button', { name: 'Close PR' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Merge PR' })).toBeNull();
    expect(pullRequestApi.fetchPullRequest).not.toHaveBeenCalled();
  });

  it('returns to one PR check by ID and never transfers focus to a replacement', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue(blockedPullRequestDetail);
    pullRequestApi.fetchMergeReview.mockResolvedValue(conflictReview);
    const detail = (id: string) => (
      <ProjectReviewsTab
        projectId="proj_real"
        initialPullRequestNumber={1}
        initialDetailTab="checks"
        initialCheckId={id}
        repositoryPath="/owner/repo"
      />
    );
    const { rerender } = render(detail('chk_conflict'));
    const row = await screen.findByRole('link', { name: 'Inspect Conflict resolution in Run' });
    await waitFor(() => expect(row).toHaveFocus());
    expect(row.closest('article')).toHaveAttribute('aria-current', 'location');
    rerender(detail('replaced'));
    expect(screen.getByText(/linked result is no longer in this PR summary/)).toBeVisible();
    expect(row.closest('article')).not.toHaveAttribute('aria-current');
  });

  it('separates the saved versions from current heads and opens a specific check in Run', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue({
      ...blockedPullRequestDetail,
      readiness_current: false,
      current_heads: { source_commit_id: 'sha256:feature', target_commit_id: 'sha256:deadbeef12' },
    });
    pullRequestApi.fetchMergeReview.mockRejectedValue(Error('Needs refresh'));
    render(
      <ProjectReviewsTab
        projectId="proj_real"
        initialPullRequestNumber={1}
        repositoryPath="/owner/repo"
      />
    );
    await screen.findByRole('heading', { name: blockedPullRequest.title });
    fireEvent.click(screen.getByRole('tab', { name: 'Checks' }));
    expect(await screen.findByRole('heading', { name: 'Previous checks' })).toBeVisible();
    expect(screen.getByText('Unchanged')).toBeVisible();
    expect(screen.getByTitle('sha256:deadbeef12')).toHaveTextContent('deadbee');
    expect(screen.queryByRole('button', { name: 'Review conflicts' })).not.toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Inspect Conflict resolution in Run' });
    const to = new URL(link.getAttribute('href')!, 'https://t3x.local');
    expect(to.pathname).toBe('/owner/repo/checks/pr-1');
    expect(to.searchParams.get('check')).toBe('chk_conflict');
    expect(to.searchParams.get('returnTo')).toBe(
      '/owner/repo/pull-requests?pr=1&prTab=checks&prCheck=chk_conflict'
    );
    expect(screen.getByRole('button', { name: 'Merge PR' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Rerun readiness' })).toBeEnabled();
  });

  it('locates the unresolved field from Checks and keeps a blocked rerun on the same tab', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue(blockedPullRequestDetail);
    pullRequestApi.fetchMergeReview.mockResolvedValue(conflictReview);
    pullRequestApi.rerunReadiness.mockResolvedValue({
      ...blockedPullRequestDetail,
      checks: [
        {
          ...blockedPullRequestDetail.checks[0],
          id: 'latest',
          message: 'Both conflicts still need attention.',
        },
      ],
    });
    render(<ProjectReviewsTab projectId="proj_real" initialPullRequestNumber={1} />);
    await screen.findByRole('heading', { name: 'Resolve conflict' });
    fireEvent.click(screen.getByRole('tab', { name: 'Checks' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rerun readiness' }));
    expect(await screen.findByText('Both conflicts still need attention.')).toBeVisible();
    expect(screen.getByRole('tab', { name: 'Checks' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(await screen.findByRole('button', { name: 'Review conflicts' }));
    expect(
      screen.getByRole('button', { name: 'Inspect candidate.product.problem' })
    ).toHaveAttribute('aria-pressed', 'true');
    expect(pullRequestApi.saveMergeDecision).not.toHaveBeenCalled();
  });

  it('explains the first check before leaving draft and never links to an empty report', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue({
      ...blockedPullRequestDetail,
      status: 'draft',
      merge_draft_id: null,
      checks: [],
    });
    pullRequestApi.rerunReadiness.mockResolvedValue(blockedPullRequestDetail);
    pullRequestApi.fetchMergeReview.mockResolvedValue(conflictReview);
    render(<ProjectReviewsTab projectId="proj_real" initialPullRequestNumber={1} />);
    await screen.findByRole('heading', { name: blockedPullRequest.title });
    fireEvent.click(screen.getByRole('tab', { name: 'Checks' }));
    expect(screen.getByText('Draft')).toBeVisible();
    expect(screen.getByText(/Running checks moves this PR out of draft/)).toBeVisible();
    expect(screen.queryByRole('link', { name: 'View details in Run' })).not.toBeInTheDocument();
    expect(pullRequestApi.rerunReadiness).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Run checks & leave draft' }));
    expect(
      await screen.findByRole('link', { name: 'Inspect Conflict resolution in Run' })
    ).toBeVisible();
    expect(pullRequestApi.rerunReadiness).toHaveBeenCalledExactlyOnceWith('proj_real', {
      number: 1,
    });
  });

  it('continues at a field and keeps navigation out of conflict decisions', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue({
      ...blockedPullRequestDetail,
      steward_id: 'Lin',
      review_owner_id: 'Kai',
      linked_work: 'Delivery',
    });
    pullRequestApi.fetchMergeReview.mockResolvedValue(conflictReview);
    const Page = () => (
      <ProjectReviewsTab
        projectId="continue-pr"
        initialPullRequestNumber={1}
        initialDetailTab="overview"
      />
    );
    const view = render(<Page />);
    expect(await screen.findByText('Lin')).toBeVisible();
    expect(screen.getByText('Kai')).toBeVisible();
    const target = await screen.findByRole('button', { name: 'Review candidate.product.owner' });
    fireEvent.click(target);
    const field = screen.getByRole('button', { name: 'Inspect candidate.product.owner' });
    expect(field).toHaveAttribute('aria-pressed', 'true');
    const detail = screen.getByRole('complementary', { name: 'Change inspector' });
    // Both values read together in the shared change view.
    const owner = detail.querySelector('[data-kind]')!;
    expect(owner).toHaveTextContent('dev');
    expect(owner.querySelector('del, ins')).not.toBeNull();
    expect(within(detail).queryByText('Dev problem')).not.toBeInTheDocument();
    const read = () =>
      screen.getByRole('checkbox', { name: 'Mark candidate.product.owner as read' });
    const addition = screen.getByRole('button', { name: 'Inspect candidate.extra.ready' });
    expect(addition.closest('tr')).toHaveTextContent('Absent');
    fireEvent.click(read());
    expect(screen.getByText('1 of 5 fields read')).toBeVisible();
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    expect(screen.getByText(/1 of 5 fields read · Only in this tab/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Continue review' })).toBeEnabled();
    view.unmount();
    render(<Page />);
    fireEvent.click(await screen.findByRole('button', { name: 'Continue review' }));
    expect(screen.getByRole('button', { name: 'Inspect candidate.product.owner' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(read()).toBeChecked();
    fireEvent.click(read());
    expect(screen.getByText('0 of 5 fields read')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Next unread' }));
    expect(
      screen.getByRole('button', { name: 'Inspect candidate.product.problem' })
    ).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    fireEvent.click(screen.getByRole('button', { name: 'Review conflicts' }));
    expect(
      screen.getByRole('button', { name: 'Inspect candidate.product.problem' })
    ).toHaveAttribute('aria-pressed', 'true');
    expect(pullRequestApi.saveMergeDecision).not.toHaveBeenCalled();
    expect(pullRequestApi.mergePullRequest).not.toHaveBeenCalled();
  });

  it('distinguishes missing observations from permission to merge and from checks in progress', async () => {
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
      nodes: [conflictReview.nodes[0]],
    });
    render(
      <ProjectReviewsTab
        projectId="not-verified-pr"
        initialPullRequestNumber={1}
        initialDetailTab="overview"
      />
    );
    expect(await screen.findByText(/No verification was recorded for Validation/)).toBeVisible();
    expect(screen.getByText('0 of 1 passed')).toBeVisible();
    expect(screen.getByText('Not verified')).toBeVisible();
    expect(screen.queryByText('Passed')).not.toBeInTheDocument();
  });

  it('preserves pending decisions across tabs and retries a failed save', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue(blockedPullRequestDetail);
    pullRequestApi.fetchMergeReview.mockResolvedValue(conflictReview);
    pullRequestApi.saveMergeDecision
      .mockRejectedValueOnce(new Error('Connection unavailable'))
      .mockResolvedValue(1);
    render(<ProjectReviewsTab projectId="proj_real" initialPullRequestNumber={1} />);
    await screen.findByRole('heading', { name: 'Resolve conflict' });
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    await screen.findByText('3 changed nodes · 5 changed fields');
    fireEvent.click(screen.getByRole('tab', { name: 'Changes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep main' }));
    expect(screen.getByText('Saving decisions…')).toBeVisible();
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    expect(await screen.findByText('Save failed')).toBeVisible();
    const header = within(
      screen.getByRole('heading', { name: blockedPullRequest.title }).closest('header')!
    );
    expect(header.getByText('Needs decision')).toBeVisible();
    expect(header.queryByText('Ready to merge')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Merge PR' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Review save error' }));
    expect(screen.getByRole('radio', { name: 'Keep main for problem' })).toBeChecked();
    expect(screen.getByRole('alert')).toHaveTextContent('Connection unavailable');
    fireEvent.click(screen.getByRole('button', { name: 'Retry saving' }));
    expect(await screen.findByText('Decisions saved')).toBeVisible();
    expect(pullRequestApi.saveMergeDecision).toHaveBeenCalledTimes(2);
    expect(header.getByText('Ready to merge')).toBeVisible();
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
    render(<ProjectReviewsTab projectId="proj_real" initialPullRequestNumber={1} />);
    await screen.findByRole('heading', { name: 'Resolve conflict' });
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    await screen.findByText('3 changed nodes · 5 changed fields');
    fireEvent.click(screen.getByRole('tab', { name: 'Changes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep main' }));
    await waitFor(() => expect(pullRequestApi.saveMergeDecision).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('radio', { name: 'Use review/pr-demo for problem' }));
    await act(async () => finishFirst(1));
    expect(screen.getByText('Saving decisions…')).toBeVisible();
    expect(screen.queryByText('Decisions saved')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Merge PR' })).toBeDisabled();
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
    render(<ProjectReviewsTab projectId="proj_real" initialPullRequestNumber={1} />);
    await screen.findByDisplayValue('35');
    fireEvent.click(screen.getByRole('tab', { name: 'Changes' }));
    const merge = screen.getByRole('button', { name: 'Merge PR' });
    const recheck = () =>
      screen.queryByRole('button', { name: 'Save & recheck Schema and content' });
    if (revision === 2) {
      expect(await screen.findByText(/Checks passed for this draft/)).toBeVisible();
      expect(merge).toBeEnabled();
      expect(recheck()).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Reset choice' }));
      expect(recheck()).toBeDisabled();
      expect(screen.getByText(/Choose 1 remaining Schema value/)).toBeVisible();
    } else {
      expect(recheck()).toBeEnabled();
    }
    expect(merge).toBeDisabled();
    expect(screen.queryByText(/Checks passed for this draft/)).toBeNull();
    expect(pullRequestApi.mergePullRequest).not.toHaveBeenCalled();
  });

  it('keeps partial object decisions local and points to the next unresolved field', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue(blockedPullRequestDetail);
    pullRequestApi.fetchMergeReview.mockResolvedValue(conflictReview);
    pullRequestApi.saveMergeDecision.mockResolvedValue(1);
    render(<ProjectReviewsTab projectId="proj_real" initialPullRequestNumber={1} />);
    fireEvent.click(await screen.findByRole('radio', { name: 'Keep main for problem' }));
    expect(
      await screen.findByText('Finish all conflicting fields in this object to save its choices.')
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'Rerun readiness' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Merge PR' })).toBeDisabled();
    fireEvent.click(screen.getByRole('tab', { name: 'Checks' }));
    fireEvent.click(screen.getByRole('button', { name: 'Review conflicts' }));
    expect(screen.getByRole('button', { name: 'Inspect candidate.product.title' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(screen.getByRole('radio', { name: 'Keep main for problem' })).toBeChecked();
    expect(screen.queryByText('Decisions saved')).not.toBeInTheDocument();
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
    render(<ProjectReviewsTab projectId="proj_real" initialPullRequestNumber={1} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Keep main' }));
    const compare = await screen.findByRole('button', { name: 'Compare saved decisions' });
    expect(screen.queryByRole('button', { name: 'Retry saving' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Merge PR' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Rerun readiness' })).toBeDisabled();
    expect(screen.getByRole('radio', { name: 'Keep main for problem' })).toBeDisabled();
    fireEvent.click(compare);
    const comparison = screen.getByRole('region', { name: 'Unsaved changes' });
    expect(await within(comparison).findByText('"Main problem"')).toBeVisible();
    expect(within(comparison).getByText('"Dev problem"')).toBeVisible();
    fireEvent.click(within(comparison).getByRole('button', { name: 'Load saved choices' }));
    fireEvent.click(screen.getByText('Previous local choices · reference only'));
    expect(screen.getByText('"Main problem"')).toBeVisible();
    expect(screen.getByRole('radio', { name: 'Use review/pr-demo for problem' })).toBeChecked();
    expect(pullRequestApi.saveMergeDecision).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('radio', { name: 'Keep main for problem' }));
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
    render(<ProjectReviewsTab projectId="proj_real" initialPullRequestNumber={1} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Keep main' }));
    await screen.findByText('Decisions saved');
    expect(screen.getByRole('button', { name: 'Merge PR' })).toBeDisabled();
    expect(screen.queryByText('All conflicts decided. Merge is ready.')).toBeNull();
  });

  it('keeps ended PR decisions read-only and shows the final outcome', async () => {
    pullRequestApi.fetchPullRequest.mockResolvedValue({
      ...blockedPullRequestDetail,
      status: 'merged',
      merge_commit_id: 'sha256:merged',
    });
    pullRequestApi.fetchMergeReview.mockResolvedValue(conflictReview);
    render(<ProjectReviewsTab projectId="proj_real" initialPullRequestNumber={1} />);
    await screen.findByText('3 changed nodes · 5 changed fields');
    expect(screen.getByRole('heading', { name: 'Outcome' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Checks before merge' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'View recorded changes' })).toBeVisible();
    expect(screen.queryByText('Conflicting edits')).toBeNull();
    expect(screen.getByText(/predates the final merge decision/)).toBeVisible();
    fireEvent.click(screen.getByRole('tab', { name: 'Changes' }));
    expect(screen.getByText('Merged into main.')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Recorded decision' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Keep main for problem' })).toBeDisabled();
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
    render(<ProjectReviewsTab projectId="proj_real" initialPullRequestNumber={1} />);
    await screen.findByRole('button', { name: 'Retry comparison' });
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    expect(await screen.findByText('Comparison unavailable: Comparison unavailable')).toBeVisible();
    expect(screen.queryByText('0 changed nodes')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'View changes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Retry comparison' }));
    expect(await screen.findByRole('heading', { name: 'Resolve conflict' })).toBeInTheDocument();
    expect(pullRequestApi.fetchMergeReview).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    expect(screen.getByText('3 changed nodes · 5 changed fields')).toBeVisible();
  });

  it('brings the selected change into reach on a narrow screen and expands long values', async () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: true }))
    );
    const longValue = 'A long field value '.repeat(20);
    pullRequestApi.fetchPullRequest.mockResolvedValue(blockedPullRequestDetail);
    pullRequestApi.fetchMergeReview.mockResolvedValue({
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
    });
    render(<ProjectReviewsTab projectId="proj_real" initialPullRequestNumber={1} />);
    await screen.findByRole('heading', { name: 'Resolve conflict' });
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    await screen.findByText('4 changed nodes · 6 changed fields');
    fireEvent.click(screen.getByRole('tab', { name: 'Changes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Inspect candidate.long' }));
    const inspector = screen.getByRole('complementary', { name: 'Change inspector' });
    await waitFor(() => expect(inspector).toHaveFocus());
    const expand = within(inspector).getByRole('button', { name: 'Show full value' });
    fireEvent.click(expand);
    expect(expand).toHaveAttribute('aria-expanded', 'true');
    expect(within(inspector).getByText(longValue.trim())).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Back to changes' }));
    expect(screen.getByRole('button', { name: 'Inspect candidate.long' })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Conflicts' }));
    expect(within(inspector).getByText('candidate.product')).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Inspect candidate.long' })
    ).not.toBeInTheDocument();
  });

  it('opens the conflict page as soon as a new PR finds conflicts', async () => {
    pullRequestApi.createPullRequest.mockResolvedValue(blockedPullRequestDetail);
    pullRequestApi.fetchPullRequest.mockResolvedValue(blockedPullRequestDetail);
    pullRequestApi.fetchMergeReview.mockResolvedValue(conflictReview);
    render(<ProjectReviewsTab projectId="proj_real" />);

    fireEvent.click(await screen.findByRole('button', { name: /Create PR/i }));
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

const conflictReview = {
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
};
