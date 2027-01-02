// @vitest-environment jsdom

import '@testing-library/jest-dom';
import type { WorkspaceAuthoringView } from '@t3x-dev/api-client';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DraftCommit } from '@/components/workspace-shell/live/DraftCommit';

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  save: vi.fn(),
  move: vi.fn(),
  read: vi.fn(),
  compare: vi.fn(),
  open: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => '/sam/interview/workspace-shell',
  useRouter: () => ({ push: mocks.push }),
}));
vi.mock('@/hooks/workspaces/useSaveDraft', () => ({
  useSaveDraft: ({ onSaved }: { onSaved: (hash: string) => void }) => {
    return {
      save: async (...args: unknown[]) => {
        await mocks.save(...args);
        onSaved('sha256:new');
      },
      saving: false,
      problem: undefined,
    };
  },
}));
vi.mock('@/hooks/projects/useProjectReviews', () => ({ announceReviewsChanged: vi.fn() }));
vi.mock('@/infrastructure/branches', () => ({
  listBranches: async () => ({ branches: [{ name: 'main' }, { name: 'update-audience' }] }),
}));
vi.mock('@/infrastructure/sharedApiClient', () => ({
  getSharedApiClient: () => ({
    workspaces: { authoring: { moveToBranch: mocks.move, read: mocks.read } },
  }),
}));
vi.mock('@/queries/projectPullRequests', () => ({
  fetchProjectPullRequestComparisons: mocks.compare,
  openProjectPullRequest: mocks.open,
}));

const view = (refName: string) =>
  ({
    workspaceRevision: 3,
    compositionRevision: 2,
    hasChanges: true,
    basis: { refName, refHead: 'sha256:head' },
  }) as WorkspaceAuthoringView;
const moved = vi.fn();
const saved = vi.fn();
const busy = vi.fn();
const show = (branch = 'main', blocked = false, needsPullRequest = false) =>
  render(
    <DraftCommit
      projectId="project"
      workspaceId="workspace"
      view={view(branch)}
      suggestedTitle="Update audience"
      blocked={blocked}
      needsPullRequest={needsPullRequest}
      onBusy={busy}
      onMoved={moved}
      onSaved={saved}
    />
  );
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const compared = (branch: string, number: number | null = null) =>
  mocks.compare.mockResolvedValue({
    compare_branches: [
      {
        branch,
        base_commit_id: 'sha256:base',
        head_commit_id: 'sha256:new',
        open_pull_request_number: number,
      },
    ],
  });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.move.mockResolvedValue({ branch: 'update-audience-2', workspaceId: 'other' });
  mocks.read.mockResolvedValue(view('update-audience-2'));
  mocks.open.mockResolvedValue({ number: 7 });
});
afterEach(cleanup);

it('commits the draft with one press and the suggested title', async () => {
  show();
  press('Commit to main');
  await waitFor(() => expect(saved).toHaveBeenCalledWith('sha256:new'));
  expect(mocks.save).toHaveBeenCalledWith(view('main'), 'Update audience');
  expect(mocks.move).not.toHaveBeenCalled();
});

it("says that the draft is the person's own while it goes to a new branch", async () => {
  compared('update-audience-2');
  const { unmount } = show();
  expect(busy).toHaveBeenLastCalledWith(false);
  press('Pull request');
  await screen.findByLabelText('New branch');
  press('Open pull request');
  await waitFor(() => expect(busy).toHaveBeenLastCalledWith(true));
  unmount();
  expect(busy).toHaveBeenLastCalledWith(false);
});

it('takes the draft to a new branch and opens its pull request', async () => {
  compared('update-audience-2');
  show();
  press('Pull request');
  // The suggested name is free: another branch has the first choice already.
  expect(await screen.findByLabelText('New branch')).toHaveValue('update-audience-2');
  press('Open pull request');
  await waitFor(() => expect(mocks.push).toHaveBeenCalledWith(expect.stringContaining('pr=7')));
  expect(mocks.move).toHaveBeenCalledTimes(1);
  expect(mocks.move.mock.calls[0][2]).toMatchObject({
    name: 'update-audience-2',
    expected_workspace_revision: 3,
    expected_revision: 2,
    expected_ref_head: 'sha256:head',
  });
  expect(moved).toHaveBeenCalledTimes(1);
  expect(saved).not.toHaveBeenCalled();
});

it('goes on from the step that failed and does not move the draft twice', async () => {
  compared('update-audience-2');
  mocks.open.mockRejectedValueOnce(new Error('No connection.'));
  show();
  press('Pull request');
  await screen.findByLabelText('New branch');
  press('Open pull request');
  expect(await screen.findByRole('alert')).toHaveTextContent('No connection.');
  press('Open pull request');
  await waitFor(() => expect(mocks.push).toHaveBeenCalledTimes(1));
  expect(mocks.move).toHaveBeenCalledTimes(1);
  expect(mocks.save).toHaveBeenCalledTimes(1);
});

it('opens the pull request when the commit was made but its answer got lost', async () => {
  compared('update-audience-2');
  mocks.save.mockRejectedValueOnce(new Error('Request timed out.'));
  show();
  press('Pull request');
  await screen.findByLabelText('New branch');
  press('Open pull request');
  expect(await screen.findByRole('alert')).toHaveTextContent('Request timed out.');
  mocks.read.mockResolvedValue({ ...view('update-audience-2'), hasChanges: false });
  press('Open pull request');
  await waitFor(() => expect(mocks.push).toHaveBeenCalledWith(expect.stringContaining('pr=7')));
  expect(mocks.save).toHaveBeenCalledTimes(1);
});

it('offers only a pull request where main asks for one', async () => {
  show('main', false, true);
  expect(await screen.findByText('main takes changes through a pull request.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Commit to main' })).toBeNull();
  press('Pull request');
  expect(await screen.findByLabelText('New branch')).toBeVisible();
  expect(mocks.save).not.toHaveBeenCalled();
});

it('returns to the pull request that a working branch already has', async () => {
  compared('ideas', 4);
  show('ideas');
  expect(screen.getByRole('button', { name: 'Commit to ideas' })).toBeEnabled();
  press('Pull request');
  await waitFor(() => expect(mocks.push).toHaveBeenCalledWith(expect.stringContaining('pr=4')));
  expect(mocks.open).not.toHaveBeenCalled();
  expect(mocks.move).not.toHaveBeenCalled();
});

it('offers nothing to press while the draft is blocked', () => {
  show('main', true);
  expect(screen.getByRole('button', { name: 'Commit to main' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Pull request' })).toBeDisabled();
});

it('offers only the commit while main is empty, because a pull request has nothing to compare with', async () => {
  const empty = view('main');
  render(
    <DraftCommit
      projectId="project"
      workspaceId="workspace"
      view={{ ...empty, basis: { ...empty.basis, refHead: null } }}
      suggestedTitle="First values"
      pullRequestOnly
      blocked={false}
      onBusy={busy}
      onMoved={moved}
      onSaved={saved}
    />
  );
  expect(screen.queryByRole('button', { name: 'Pull request' })).toBeNull();
  press('Commit to main');
  await waitFor(() => expect(saved).toHaveBeenCalledWith('sha256:new'));
});
