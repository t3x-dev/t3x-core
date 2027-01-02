// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { ProjectReviewsPage } from '@/components/reviews/ProjectReviewsPage';
import type { ProjectReview } from '@/domain/project/reviews';

const state = vi.hoisted(() => ({ search: '', result: {} as Record<string, unknown> }));
const read = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  usePathname: () => '/team/repo/reviews',
  useRouter: () => ({ push }),
  useSearchParams: () => new URLSearchParams(state.search),
}));
const project = vi.hoisted(() => ({ canEdit: true }));
vi.mock('@/hooks/projects/useProjectDetail', () => ({
  useRepositoryProjectDetail: () => ({ project }),
}));
vi.mock('@/hooks/accounts/useActorLabel', () => ({
  usePerson: () => ({}),
  useActorLabel: () => (id: string) => (id.startsWith('agent:') ? 'Claude for @dana' : '@kim'),
  useActorName: () => () => '@kim',
  useAppNames: () => [],
}));
vi.mock('@/hooks/projects/useProjectReviews', () => ({
  useProjectReviews: (...args: unknown[]) => {
    read(...args);
    return { isLoading: false, refetch: vi.fn(), ...state.result };
  },
}));
const reads = vi.hoisted(() => ({ merge: vi.fn(), snapshot: vi.fn(), origins: vi.fn() }));
const rules = (hash: string, maximum: number) => ({
  status: 'bound',
  schemaHash: hash,
  definition: { nodes: { trip: { slots: { budget: { type: 'integer', maximum } } } } },
});
vi.mock('@/infrastructure/commits', () => ({
  getCommitChanges: async (_project: string, hash: string) => ({
    schemaReview: { draft: rules(hash, hash === 'sha256:base' ? 9000 : 12000) },
  }),
}));
vi.mock('@/queries/projectPullRequests', () => ({
  fetchProjectPullRequestMergeReview: reads.merge,
}));
vi.mock('@/hooks/projects/useRepositoryObjectAddress', () => ({
  useRepositoryObjectAddress: (_project: string, _kind: string, number?: string) => ({
    data: number ? { id: `snapshot:${number}` } : null,
  }),
}));
vi.mock('@/hooks/workspaces/useWorkspaceReviewSnapshot', () => ({
  useWorkspaceReviewSnapshot: (...args: unknown[]) => ({ state: reads.snapshot(...args) }),
}));
vi.mock('@/hooks/projects/useChangeOrigins', () => ({
  useBranchOrigin: () => ({ data: { kind: 'older', value: 'A$4,500' }, error: null }),
  useChangeOrigins: reads.origins,
  useApproval: () => undefined,
}));

const draft: ProjectReview = {
  id: 'draft:1',
  kind: 'draft',
  number: '12',
  title: null,
  operation: { name: 'set', path: 'plan/list/priority', total: 3 },
  status: 'waiting',
  blocked: false,
  change: {
    before: { budget: { title: 'Budget', total: 'A$4,500' } },
    after: { budget: { title: 'Budget', total: 'A$4,700' }, day_2: { body: 'Tea ceremony' } },
  },
  branch: 'main',
  source_branch: null,
  workspace_id: 'first',
  actor_id: 'agent:api-key:ak_1',
  delegator_id: 'user:dana',
  updated_at: '2026-12-28T01:00:00.000000Z',
};
const pullRequest: ProjectReview = {
  ...draft,
  id: 'pull-request:1',
  kind: 'pull-request',
  number: '4',
  title: 'Name the approver',
  operation: null,
  change: null,
  status: 'pr_ready',
  source_branch: 'pricing',
  workspace_id: null,
  actor_id: 'user:kim',
  delegator_id: null,
};

const counts = { needs_decision: 1, blocked: 0, ready: 1 };

beforeEach(() => {
  read.mockClear();
  reads.merge.mockReset().mockRejectedValue(new Error('Not compared'));
  reads.snapshot.mockReset().mockReturnValue({ data: null });
  reads.origins.mockReset().mockReturnValue({ data: null, error: null, refetch: vi.fn() });
  state.search = '';
  state.result = {
    data: {
      reviews: [draft, pullRequest],
      counts: { ...counts, open: 2, done: 5 },
      finished: [],
      next_cursor: null,
    },
  };
});

/** Only the reviews. An open one holds a list of its own. */
const reviewRows = () =>
  [...screen.getByRole('list', { name: 'Reviews' }).children] as HTMLElement[];

it('lists drafts and pull requests in one format and opens each review', () => {
  render(<ProjectReviewsPage projectId="p" />);
  const [first, second] = reviewRows();
  // Named by the places it touches, then the values they hold now.
  expect(first).toHaveTextContent('Budget and Day 2');
  expect(first).toHaveTextContent('A$4,700, Tea ceremony');
  expect(first).toHaveTextContent('Claude for @dana');
  expect(first).toHaveTextContent('Needs decision');
  // A review that waits is open from the start. A press on its row closes it.
  expect(within(first).getByRole('list', { name: 'Changes' })).toHaveTextContent('A$4,500');
  expect(within(first).getByRole('link', { name: 'Review and commit' })).toHaveAttribute(
    'href',
    '/team/repo/reviews/12?returnTo=%2Fteam%2Frepo%2Freviews'
  );
  expect(second).toHaveTextContent('Name the approver');
  expect(second).toHaveTextContent('pricing into main');
  expect(second).toHaveTextContent('Ready');
  expect(within(second).getByRole('link', { name: 'Review and merge' })).toHaveAttribute(
    'href',
    '/team/repo/pull-requests?pr=4&prTab=overview'
  );
  fireEvent.click(first.firstElementChild!);
  expect(within(first).queryByRole('list', { name: 'Changes' })).toBeNull();
});

it('offers a new pull request only to a person who can edit', () => {
  const { rerender } = render(<ProjectReviewsPage projectId="p" />);
  expect(screen.getByRole('link', { name: 'New pull request' })).toHaveAttribute(
    'href',
    '/team/repo/pull-requests?new=1'
  );
  project.canEdit = false;
  rerender(<ProjectReviewsPage projectId="p" />);
  expect(screen.queryByRole('link', { name: 'New pull request' })).toBeNull();
  project.canEdit = true;
});

it('keeps the chosen state while paging', () => {
  state.search = 'state=done&cursor=here';
  state.result = {
    data: {
      reviews: [draft],
      counts: { ...counts, open: 2, done: 5 },
      finished: [],
      next_cursor: 'next',
    },
  };
  render(<ProjectReviewsPage projectId="p" />);
  expect(read).toHaveBeenCalledWith(
    'p',
    expect.objectContaining({ state: 'done', cursor: 'here' })
  );
  expect(screen.getByRole('link', { name: 'Done 5' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('link', { name: 'Older reviews' })).toHaveAttribute(
    'href',
    '/team/repo/reviews?state=done&cursor=next'
  );
  expect(screen.getByRole('link', { name: 'Newest reviews' })).toHaveAttribute(
    'href',
    '/team/repo/reviews?state=done'
  );
});

it('keeps a filter from another page while paging, and clears it with one press', () => {
  state.search = 'need=blocked';
  state.result = {
    data: {
      reviews: [{ ...draft, blocked: true }],
      counts: { needs_decision: 21, blocked: 30, ready: 7, open: 58, done: 5 },
      finished: [],
      next_cursor: 'next',
    },
  };
  const { rerender } = render(<ProjectReviewsPage projectId="p" />);
  expect(read).toHaveBeenCalledWith(
    'p',
    expect.objectContaining({ state: 'open', need: 'blocked' })
  );
  expect(screen.getByRole('combobox', { name: 'Status' })).toHaveValue('blocked');
  expect(screen.getByRole('link', { name: 'Clear filters' })).toHaveAttribute(
    'href',
    '/team/repo/reviews'
  );
  expect(screen.getByRole('link', { name: 'Older reviews' })).toHaveAttribute(
    'href',
    '/team/repo/reviews?need=blocked&cursor=next'
  );
  state.search = 'need=anything';
  rerender(<ProjectReviewsPage projectId="p" />);
  expect(read).toHaveBeenLastCalledWith(
    'p',
    expect.objectContaining({ state: 'open', need: undefined })
  );
});

it('finds a review by its words, its kind and its status in one list', () => {
  state.search = 'kind=pull-request&q=approver';
  render(<ProjectReviewsPage projectId="p" />);
  expect(read).toHaveBeenCalledWith('p', {
    state: 'open',
    need: undefined,
    kind: 'pull-request',
    q: 'approver',
    cursor: undefined,
  });
  // A choice keeps the others, and starts at the newest review again.
  fireEvent.change(screen.getByRole('combobox', { name: 'Status' }), {
    target: { value: 'ready' },
  });
  expect(push).toHaveBeenLastCalledWith(
    '/team/repo/reviews?need=ready&kind=pull-request&q=approver',
    { scroll: false }
  );
  const search = screen.getByRole('searchbox', { name: 'Search reviews' });
  expect(search).toHaveValue('approver');
  fireEvent.change(search, { target: { value: ' #4 ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  expect(push).toHaveBeenLastCalledWith('/team/repo/reviews?kind=pull-request&q=%234', {
    scroll: false,
  });
  // The tabs keep the search, so a finished review is found too.
  expect(screen.getByRole('link', { name: /Done/ })).toHaveAttribute(
    'href',
    '/team/repo/reviews?state=done&kind=pull-request&q=approver'
  );
});

it('tells an empty list from a filter that finds nothing', () => {
  state.search = 'q=nothing';
  state.result = {
    data: { reviews: [], counts: { ...counts, open: 0, done: 0 }, finished: [], next_cursor: null },
  };
  render(<ProjectReviewsPage projectId="p" />);
  expect(screen.getByRole('heading', { name: 'No matching reviews' })).toBeVisible();
  expect(screen.getAllByRole('link', { name: 'Clear filters' })[0]).toHaveAttribute(
    'href',
    '/team/repo/reviews'
  );
});

it('says when nothing waits, and never shows an error as an empty list', () => {
  state.result = {
    data: { reviews: [], counts: { ...counts, open: 0, done: 0 }, finished: [], next_cursor: null },
  };
  const { rerender } = render(<ProjectReviewsPage projectId="p" />);
  expect(screen.getByRole('heading', { name: 'No open reviews' })).toBeVisible();
  state.result = { error: new Error('Network unavailable') };
  rerender(<ProjectReviewsPage projectId="p" />);
  expect(screen.getByRole('alert')).toHaveTextContent('Network unavailable');
  expect(screen.queryByText('No open reviews')).toBeNull();
});

it('says why a review is blocked, and opens only the first ones', () => {
  state.result = {
    data: {
      reviews: [
        { ...draft, blocked: true },
        { ...draft, id: 'draft:2', status: 'rejected' },
        { ...draft, id: 'draft:3', change: null },
        { ...draft, id: 'draft:4' },
      ],
      counts: { ...counts, open: 4, done: 1 },
      finished: [],
      next_cursor: null,
    },
  };
  render(<ProjectReviewsPage projectId="p" />);
  const [blocked, rejected, unknown, fourth] = reviewRows();
  expect(blocked).toHaveTextContent('Blocked');
  expect(within(blocked).getByRole('link', { name: 'Open review' })).toBeVisible();
  expect(within(fourth).queryByRole('link')).toBeNull();
  expect(screen.getByText('Check not passed')).toBeVisible();
  expect(rejected).toHaveTextContent('Not used');
  expect(unknown).toHaveTextContent('Set Priority in List +2 more');
});

it('opens a change of a draft to its words, as the review does', () => {
  reads.snapshot.mockReturnValue({
    data: {
      snapshot: { review: { precondition: { refName: 'main', refHead: 'sha256:head' } } },
      draft_actions: [
        {
          action_id: 'a',
          channel: 'mcp',
          reason: 'Set the total',
          actor: { kind: 'agent', id: 'agent:api-key:ak_1' },
          reported_source: { kind: 'conversation', title: 'Trip chat', quote: 'make it 4,700' },
          paths: ['budget/total'],
          published_at: '2026-12-28T00:00:00.000Z',
        },
      ],
    },
  });
  render(<ProjectReviewsPage projectId="p" />);
  const [first] = reviewRows();
  expect(reads.snapshot).toHaveBeenCalledWith('p', 'first', 'snapshot:12', 'link');
  const changes = within(first).getByRole('list', { name: 'Changes' });
  // The review opens the change whose source still needs a person. The list does the same.
  expect(changes).toHaveTextContent('make it 4,700');
  expect(within(changes).getByRole('region', { name: 'On main' })).toBeVisible();
});

it('shows the changes of a pull request and says so when they were never compared', async () => {
  const node = { path: 'budget', slots: [] };
  reads.merge.mockRejectedValue(new Error('Not compared')).mockResolvedValueOnce({
    schema_merge: {
      changes: [{ kind: 'CHANGE', path: 'nodes.trip', summary: 'Trip changed' }],
    },
    merge_base_commit_id: 'sha256:base',
    source_commit_id: 'sha256:s',
    target_commit_id: 'sha256:t',
    choices: null,
    nodes: [node],
    changes: Array.from({ length: 6 }, (_, index) => ({
      id: JSON.stringify(['budget', `/line_${index}`]),
      node: 'budget',
      path: `/line_${index}`,
      from: 'source',
      target: index,
      source: index + 10,
      conflict: false,
    })),
  });
  state.result = {
    data: {
      reviews: [pullRequest, { ...pullRequest, id: 'pull-request:2', number: '5' }],
      counts: { ...counts, open: 2, done: 0 },
      finished: [],
      next_cursor: null,
    },
  };
  render(<ProjectReviewsPage projectId="p" />);
  const rows = reviewRows();
  const changes = await within(rows[0]).findByRole('list', { name: 'Changes' });
  expect(within(changes).getAllByRole('listitem')).toHaveLength(5);
  expect(within(rows[0]).getByRole('link', { name: 'Show all 7 changes' })).toBeVisible();
  expect(within(rows[0]).getByRole('list', { name: 'Schema changes' })).toHaveTextContent('12000');
  fireEvent.click(within(changes).getAllByRole('button')[0]);
  expect(reads.origins).toHaveBeenCalledWith(
    'p',
    expect.objectContaining({ source_commit_id: 'sha256:s' }),
    expect.objectContaining({ crumbs: ['Budget', 'Line 0'] })
  );
  expect(await within(rows[1]).findByText('Comparison not loaded')).toBeVisible();
});
