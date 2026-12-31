import { beforeEach, expect, it, vi } from 'vitest';
import { readCommitTitle } from '@/hooks/commits/useCommitTitle';
import type { ApiCommit } from '@/types/api';

const loadCommit = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/commits/useCommitByHash', () => ({ useCommitByHash: () => ({ loadCommit }) }));

const commit = (hash: string, parents: string[], slots: Record<string, unknown>, more = {}) =>
  ({
    hash,
    parents,
    project_id: 'proj',
    committed_at: '2026-12-30T00:00:00Z',
    message: null,
    operation_count: 2,
    content: { trees: [{ key: 'trip', slots, children: [] }], relations: [] },
    ...more,
  }) as unknown as ApiCommit;
const first = commit('one', [], { start: 'Monday' });
const second = commit('two', ['one'], { start: 'Tuesday' });

beforeEach(() => {
  loadCommit.mockReset().mockResolvedValue(first);
});

it('never names a commit by its whole content when the version before cannot be read', async () => {
  loadCommit.mockRejectedValue(new Error('Unavailable'));
  expect(await readCommitTitle(second, 'proj', loadCommit)).toBe('No message · 2 edits');
});
