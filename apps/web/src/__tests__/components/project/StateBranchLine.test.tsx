// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { StateBranchLine } from '@/components/project/StateBranchLine';
import { clearQueryCache } from '@/hooks/shared/useQuery';

const fetchProjectPullRequestComparisons = vi.hoisted(() => vi.fn());
vi.mock('@/queries/projectPullRequests', () => ({ fetchProjectPullRequestComparisons }));

const props = { projectId: 'p1', head: 'h2', repositoryPath: '/owner/trip' };
const answer = (more: object) =>
  fetchProjectPullRequestComparisons.mockResolvedValue({
    base_branches: ['main', 'more days'],
    compare_branches: [
      {
        branch: 'more days',
        head_commit_id: 'h2',
        ahead_by: 1,
        status: 'ready',
        open_pull_request_number: null,
        ...more,
      },
    ],
  });
beforeEach(() => {
  clearQueryCache();
  fetchProjectPullRequestComparisons.mockReset();
});

it('leads from the commits of a branch to a new pull request', async () => {
  answer({});
  render(<StateBranchLine {...props} branch="more days" />);
  expect(await screen.findByRole('link', { name: 'New pull request' })).toHaveAttribute(
    'href',
    '/owner/trip/pull-requests?new=1&from=more+days'
  );
  expect(screen.getByRole('region')).toHaveTextContent('1 commit on more days is not in main yet.');
});

it('opens the pull request that is already there', async () => {
  answer({ status: 'already_open', open_pull_request_number: 4, ahead_by: 2 });
  render(<StateBranchLine {...props} branch="more days" />);
  expect(await screen.findByRole('link', { name: 'Open pull request #4' })).toHaveAttribute(
    'href',
    '/owner/trip/pull-requests?pr=4'
  );
});

it('stays away without a new commit, and never asks on main', async () => {
  answer({ ahead_by: 0 });
  const { container, rerender } = render(<StateBranchLine {...props} branch="more days" />);
  await waitFor(() => expect(fetchProjectPullRequestComparisons).toHaveBeenCalledTimes(1));
  expect(container).toBeEmptyDOMElement();
  rerender(<StateBranchLine {...props} branch="main" />);
  expect(fetchProjectPullRequestComparisons).toHaveBeenCalledTimes(1);
  expect(container).toBeEmptyDOMElement();
});
