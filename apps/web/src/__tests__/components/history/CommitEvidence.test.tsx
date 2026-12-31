// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { CommitEvidence } from '@/components/history/CommitEvidence';
import { commitActor } from '@/domain/format/formatters';
import { clearQueryCache } from '@/hooks/shared/useQuery';
import type { ApiCommit } from '@/types/api';

const resolveCollaborationUsers = vi.hoisted(() => vi.fn());
vi.mock('@/infrastructure/sharedApiClient', () => ({
  getSharedApiClient: () => ({ resolveCollaborationUsers }),
}));
vi.mock('@/components/history/CommitReviewLink', () => ({ CommitReviewLink: () => null }));

const commit = {
  hash: 'sha256:one',
  project_id: 'project',
  branch: 'main',
  parents: [],
  committed_at: '2026-12-31T00:00:00Z',
  message: 'Add a budget',
  committed_by: { kind: 'human', id: 'user:user_a1' },
  decided_by: { kind: 'human', id: 'user:user_b1' },
} as unknown as ApiCommit;

beforeEach(clearQueryCache);

it('names the people of a commit and keeps their exact accounts at hand', async () => {
  resolveCollaborationUsers.mockResolvedValue({
    users: [
      { user_id: 'user_a1', username: 'maya' },
      { user_id: 'user_b1', username: 'lin' },
    ],
  });
  render(
    <CommitEvidence
      commit={commit}
      archive={{ loading: false } as never}
      historyHref="/history"
      onParentSelect={() => {}}
    />
  );
  expect(await screen.findByText('@maya')).toHaveAttribute('title', 'user:user_a1');
  expect(screen.getByText('@lin')).toHaveAttribute('title', 'user:user_b1');
  expect(screen.queryByText(/user:user_/)).toBeNull();
});

it('does not show an account code while the name is on its way', () => {
  expect(commitActor(commit, () => undefined)).toBe('User a1');
  expect(commitActor(commit, () => '@maya')).toBe('@maya');
});
