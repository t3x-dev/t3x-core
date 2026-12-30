// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { ProjectReviewsPage } from '@/components/reviews/ProjectReviewsPage';
import type { ProjectReview } from '@/domain/project/reviews';

const state = vi.hoisted(() => ({ search: '', result: {} as Record<string, unknown> }));
const read = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  usePathname: () => '/team/repo/reviews',
  useSearchParams: () => new URLSearchParams(state.search),
}));
vi.mock('@/hooks/accounts/useActorLabel', () => ({
  useActorLabel: () => (id: string) => (id.startsWith('agent:') ? 'Claude for @dana' : '@kim'),
  useActorName: () => () => '@kim',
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

it('lists drafts and pull requests in one format and opens each review', () => {
  render(<ProjectReviewsPage projectId="p" />);
  const [first, second] = within(screen.getByRole('list', { name: 'Reviews' })).getAllByRole(
    'listitem'
  );
  // Named by the places it touches, then the values they hold now.
  expect(first).toHaveTextContent('Budget and Day 2');
  expect(first).toHaveTextContent('A$4,700, Tea ceremony');
  expect(first).toHaveTextContent('Claude for @dana');
  expect(first).toHaveTextContent('Needs decision');
  fireEvent.click(within(first).getByRole('button'));
  expect(within(first).getByRole('list', { name: 'Changes' })).toHaveTextContent('A$4,500');
  expect(within(first).getByRole('link', { name: 'Open review' })).toHaveAttribute(
    'href',
    '/team/repo/reviews/12?returnTo=%2Fteam%2Frepo%2Freviews'
  );
  expect(second).toHaveTextContent('Name the approver');
  expect(second).toHaveTextContent('pricing into main');
  expect(second).toHaveTextContent('Ready');
  fireEvent.click(within(second).getByRole('button'));
  expect(within(second).getByRole('link', { name: 'Open pull request' })).toHaveAttribute(
    'href',
    '/team/repo/pull-requests?pr=4&prTab=structured-diff'
  );
  expect(screen.getByRole('link', { name: 'Pull requests' })).toHaveAttribute(
    'href',
    '/team/repo/pull-requests'
  );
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
  expect(read).toHaveBeenCalledWith('p', 'done', 'here', undefined);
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

it('filters the list by a number above it, keeps that while paging and clears it again', () => {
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
  expect(read).toHaveBeenCalledWith('p', 'open', undefined, 'blocked');
  expect(screen.getByRole('link', { name: 'Needs decision' })).toHaveAttribute(
    'href',
    '/team/repo/reviews?need=needs_decision'
  );
  const chosen = screen.getByRole('link', { name: 'Blocked' });
  expect(chosen).toHaveAttribute('aria-current', 'true');
  expect(chosen).toHaveAttribute('href', '/team/repo/reviews');
  expect(screen.getByRole('link', { name: 'Older reviews' })).toHaveAttribute(
    'href',
    '/team/repo/reviews?need=blocked&cursor=next'
  );
  state.search = 'need=anything';
  rerender(<ProjectReviewsPage projectId="p" />);
  expect(read).toHaveBeenLastCalledWith('p', 'open', undefined, undefined);
});

it('says when nothing waits, and never shows an error as an empty list', () => {
  state.result = {
    data: { reviews: [], counts: { ...counts, open: 0, done: 0 }, finished: [], next_cursor: null },
  };
  const { rerender } = render(<ProjectReviewsPage projectId="p" />);
  expect(screen.getByRole('heading', { name: 'Nothing waits for a decision' })).toBeVisible();
  state.result = { error: new Error('Network unavailable') };
  rerender(<ProjectReviewsPage projectId="p" />);
  expect(screen.getByRole('alert')).toHaveTextContent('Network unavailable');
  expect(screen.queryByText('Nothing waits for a decision')).toBeNull();
});

it('says that a review is blocked, and why only when the row is open', () => {
  state.result = {
    data: {
      reviews: [
        { ...draft, blocked: true },
        { ...draft, id: 'draft:2', status: 'rejected' },
        { ...draft, id: 'draft:3', change: null },
      ],
      counts: { ...counts, open: 2, done: 1 },
      finished: [],
      next_cursor: null,
    },
  };
  render(<ProjectReviewsPage projectId="p" />);
  const [blocked, rejected, unknown] = screen.getAllByRole('listitem');
  expect(blocked).toHaveTextContent('Blocked');
  expect(screen.queryByText('A check does not allow this change yet.')).toBeNull();
  fireEvent.click(within(blocked).getByRole('button'));
  expect(screen.getByText('A check does not allow this change yet.')).toBeVisible();
  expect(rejected).toHaveTextContent('Rejected');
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
  const [first] = within(screen.getByRole('list', { name: 'Reviews' })).getAllByRole('listitem');
  fireEvent.click(within(first).getAllByRole('button')[0]);
  expect(reads.snapshot).toHaveBeenCalledWith('p', 'first', 'snapshot:12', 'link');
  const changes = within(first).getByRole('list', { name: 'Changes' });
  // The review opens the change whose source still needs a person. The list does the same.
  expect(changes).toHaveTextContent('make it 4,700');
  expect(within(changes).getByRole('region', { name: 'On main' })).toBeVisible();
});

it('shows the changes of a pull request and says so when they were never compared', async () => {
  const node = { path: 'budget', slots: [] };
  reads.merge.mockResolvedValue({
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
  const rows = within(screen.getByRole('list', { name: 'Reviews' })).getAllByRole('listitem');
  fireEvent.click(within(rows[0]).getByRole('button'));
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
  reads.merge.mockRejectedValue(new Error('Not compared'));
  fireEvent.click(within(rows[1]).getByRole('button'));
  expect(await within(rows[1]).findByText('The changes could not be compared.')).toBeVisible();
});
