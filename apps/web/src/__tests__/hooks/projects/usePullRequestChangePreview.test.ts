// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { usePullRequestChangePreview } from '@/hooks/projects/usePullRequestChangePreview';

const read = vi.hoisted(() => vi.fn());
const readMoves = vi.hoisted(() => vi.fn());
vi.mock('@/infrastructure/commits', () => ({ getApiCommit: read, getCommitMoves: readMoves }));
const commit = (hash: string, title: string) => ({
  hash,
  project_id: 'project',
  content: { trees: [{ key: 'prd', slots: { title }, children: [] }], relations: [] },
});
beforeEach(() => {
  read.mockReset();
  readMoves.mockReset().mockResolvedValue([]);
});
it('compares pinned revisions and hides stale results when the branch selection changes', async () => {
  read.mockImplementation(async (hash: string) => commit(hash, hash));
  const view = renderHook(({ source }) => usePullRequestChangePreview('project', source, 'base'), {
    initialProps: { source: 'first' },
  });
  await waitFor(() => expect(view.result.current.changes?.[0]?.afterValue).toContain('first'));
  let resolve!: (value: unknown) => void;
  read.mockImplementation((hash: string) =>
    hash === 'second'
      ? new Promise((done) => {
          resolve = done;
        })
      : Promise.resolve(commit(hash, hash))
  );
  view.rerender({ source: 'second' });
  expect(view.result.current.loading).toBe(true);
  expect(view.result.current.changes).toBeUndefined();
  await act(async () => resolve(commit('second', 'Updated title')));
  await waitFor(() =>
    expect(view.result.current.changes?.[0]?.afterValue).toContain('Updated title')
  );
  expect(read).toHaveBeenCalledWith('second', 'project');
  expect(read).toHaveBeenCalledWith('base', 'project');
});
it('rejects revisions from another project instead of showing their fields', async () => {
  read.mockImplementation(async (hash: string) => ({ ...commit(hash, hash), project_id: 'other' }));
  const { result } = renderHook(() => usePullRequestChangePreview('project', 'source', 'base'));
  await waitFor(() => expect(result.current.error).toBeTruthy());
  expect(result.current.changes).toEqual([]);
});
it('keeps numbers as numbers, and gives both versions for the story of a change', async () => {
  const hotel = (hash: string, slots: Record<string, unknown>) => ({
    ...commit(hash, ''),
    content: { trees: [{ key: 'budget', slots, children: [] }], relations: [] },
  });
  read.mockImplementation(async (hash: string) =>
    hotel(hash, { food: hash === 'base' ? 560 : 500 })
  );
  const { result } = renderHook(() => usePullRequestChangePreview('project', 'source', 'base'));
  await waitFor(() => expect(result.current.changes).toHaveLength(1));
  expect(result.current.changes?.[0]?.values).toEqual({ before: 560, after: 500 });
  expect(result.current.baseline?.hash).toBe('base');
  expect(result.current.head?.hash).toBe('source');
});
it('shows a renamed section as a move, with only what was edited inside it', async () => {
  readMoves.mockResolvedValue([{ from: 'food', to: 'meals' }]);
  read.mockImplementation(async (hash: string) => ({
    ...commit(hash, ''),
    content: {
      trees: [
        hash === 'base'
          ? { key: 'food', slots: { lunch: 20, dinner: 30 }, children: [] }
          : { key: 'meals', slots: { lunch: 25, dinner: 30 }, children: [] },
      ],
      relations: [],
    },
  }));
  const { result } = renderHook(() => usePullRequestChangePreview('project', 'source', 'base'));
  await waitFor(() => expect(result.current.moves).toEqual([{ from: 'food', to: 'meals' }]));
  expect(result.current.changes?.map(({ path, values }) => [path, values])).toEqual([
    ['meals/lunch', { before: 20, after: 25 }],
  ]);
});
