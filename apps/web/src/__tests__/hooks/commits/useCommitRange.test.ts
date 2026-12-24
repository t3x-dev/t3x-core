// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useCommitRange } from '@/hooks/commits/useCommitRange';
import type { ApiCommit } from '@/types/api';

const load = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/commits/useCommitByHash', () => ({
  useCommitByHash: () => ({ loadCommit: load }),
}));
function revision(n: number): ApiCommit {
  return {
    project_id: 'p',
    schema: 't3x/commit/v2',
    hash: String(n),
    parents: n ? [String(n - 1)] : [],
    branch: 'main',
    author: { type: 'human' },
    committed_at: '2026-01-01T12:00:00Z',
    message: String(n),
    sources: null,
    provenance: null,
    content: { trees: [], relations: [] },
  };
}
beforeEach(() => load.mockReset().mockImplementation(async (hash) => revision(Number(hash))));
it('reads only requested pages from fixed links, retaining all earlier reads', async () => {
  const base = revision(0),
    target = revision(24);
  const { result } = renderHook(() => useCommitRange(base, target));
  expect(result.current.range?.missing).toBe('23');
  expect(load).not.toHaveBeenCalled();
  act(() => result.current.loadMore());
  await waitFor(() => expect(result.current.range?.missing).toBe('3'));
  expect(load).toHaveBeenCalledTimes(20);
  act(() => result.current.loadMore());
  await waitFor(() => expect(result.current.range?.revisions).toHaveLength(24));
  expect(load).toHaveBeenCalledTimes(23);
  expect(load).toHaveBeenLastCalledWith('1', 'p');
});
it('rejects a foreign revision and retries the missing link instead of refetching known ancestors', async () => {
  const base = revision(0),
    target = revision(3);
  load
    .mockResolvedValueOnce(revision(2))
    .mockResolvedValueOnce({ ...revision(1), project_id: 'other' });
  const { result } = renderHook(() => useCommitRange(base, target));
  act(() => result.current.loadMore());
  await waitFor(() => expect(result.current.error).toMatch(/does not match/));
  expect(result.current.known.has('1')).toBe(false);
  act(() => result.current.retry());
  await waitFor(() => expect(result.current.range?.direction).toBe('forward'));
  expect(load.mock.calls.map((call) => call[0])).toEqual(['2', '1', '1']);
});
