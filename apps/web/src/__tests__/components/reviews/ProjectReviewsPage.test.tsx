// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';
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
}));
vi.mock('@/hooks/projects/useProjectReviews', () => ({
  useProjectReviews: (...args: unknown[]) => {
    read(...args);
    return { isLoading: false, refetch: vi.fn(), ...state.result };
  },
}));

const draft: ProjectReview = {
  id: 'draft:1',
  kind: 'draft',
  number: '12',
  title: null,
  operation: { name: 'set', path: 'plan/list/priority', total: 3 },
  status: 'waiting',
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
  status: 'pr_ready',
  source_branch: 'pricing',
  workspace_id: null,
  actor_id: 'user:kim',
  delegator_id: null,
};

beforeEach(() => {
  read.mockClear();
  state.search = '';
  state.result = {
    data: { reviews: [draft, pullRequest], counts: { open: 2, done: 5 }, next_cursor: null },
  };
});

it('lists drafts and pull requests in one format and opens each review', () => {
  render(<ProjectReviewsPage projectId="p" />);
  const [first, second] = within(screen.getByRole('list', { name: 'Reviews' })).getAllByRole(
    'listitem'
  );
  expect(first).toHaveTextContent('Review #12 · Claude for @dana · to main');
  expect(first).toHaveTextContent('Needs decision');
  expect(within(first).getByRole('link', { name: 'Set Priority in List +2 more' })).toHaveAttribute(
    'href',
    '/team/repo/reviews/12?returnTo=%2Fteam%2Frepo%2Freviews'
  );
  expect(second).toHaveTextContent('PR #4 · @kim · pricing to main');
  expect(second).toHaveTextContent('Ready to merge');
  expect(within(second).getByRole('link')).toHaveAttribute(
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
    data: { reviews: [draft], counts: { open: 2, done: 5 }, next_cursor: 'next' },
  };
  render(<ProjectReviewsPage projectId="p" />);
  expect(read).toHaveBeenCalledWith('p', 'done', 'here');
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

it('says when nothing waits, and never shows an error as an empty list', () => {
  state.result = { data: { reviews: [], counts: { open: 0, done: 0 }, next_cursor: null } };
  const { rerender } = render(<ProjectReviewsPage projectId="p" />);
  expect(screen.getByRole('heading', { name: 'Nothing waits for a decision' })).toBeVisible();
  state.result = { error: new Error('Network unavailable') };
  rerender(<ProjectReviewsPage projectId="p" />);
  expect(screen.getByRole('alert')).toHaveTextContent('Network unavailable');
  expect(screen.queryByText('Nothing waits for a decision')).toBeNull();
});
