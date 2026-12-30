// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { readCommitTitle, useCommitTitle } from '@/hooks/commits/useCommitTitle';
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

it('names a commit without a message by what it changed', async () => {
  const { result } = renderHook(() => useCommitTitle(second, 'proj'));
  expect(result.current).toBe('No message · 2 edits');
  await waitFor(() => expect(result.current).toBe('Trip'));
  expect(loadCommit).toHaveBeenCalledWith('one', 'proj');
});

it('shows a recorded message as it is and reads nothing for it', () => {
  const { result } = renderHook(() =>
    useCommitTitle({ ...second, message: 'Move the start' }, 'proj')
  );
  expect(result.current).toBe('Move the start');
  expect(loadCommit).not.toHaveBeenCalled();
});

it('never names a commit by its whole content when the version before cannot be read', async () => {
  loadCommit.mockRejectedValue(new Error('Unavailable'));
  expect(await readCommitTitle(second, 'proj', loadCommit)).toBe('No message · 2 edits');
});
