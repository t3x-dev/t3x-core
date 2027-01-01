// @vitest-environment jsdom

import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useStateFieldModifiedTimes } from '@/hooks/commits/useStateFieldModifiedTimes';
import type { ApiCommit } from '@/types/api';

const mocks = vi.hoisted(() => ({ loadCommit: vi.fn(), loadCommits: vi.fn() }));
vi.mock('@/hooks/commits/useCommitByHash', () => ({
  useCommitByHash: () => ({ loadCommit: mocks.loadCommit }),
}));
vi.mock('@/hooks/commits/useCommitsList', () => ({
  useCommitsList: () => ({ loadCommits: mocks.loadCommits }),
}));

const day = (n: number) => `2026-12-${String(n).padStart(2, '0')}T00:00:00.000Z`;
/** Version 10 is the newest. Only `count` changes, so `name` comes from version 1. */
const versions = Array.from({ length: 10 }, (_, i) => ({
  hash: `v${i + 1}`,
  parents: i ? [`v${i}`] : [],
  project_id: 'p',
  branch: 'main',
  committed_at: day(i + 1),
  content: {
    trees: [{ key: 'plan', slots: { name: 'Plan', count: i }, children: [] }],
    relations: [],
  },
})) as unknown as ApiCommit[];
const [head, parent] = [versions[9]!, versions[8]!];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.loadCommit.mockImplementation(async (hash: string) =>
    versions.find((version) => version.hash === hash)
  );
});

it('reads older versions in one request', async () => {
  mocks.loadCommits.mockResolvedValue([...versions].reverse());
  const { result } = renderHook(() => useStateFieldModifiedTimes(head, parent));
  await waitFor(() => expect(result.current.times.get('plan/name')).toBe(day(1)));
  expect(result.current.times.get('plan/count')).toBe(day(10));
  expect(mocks.loadCommits).toHaveBeenCalledOnce();
  expect(mocks.loadCommit).not.toHaveBeenCalled();
});

it('still finds a version that the list leaves out, or when there is no list', async () => {
  mocks.loadCommits.mockResolvedValueOnce(versions.filter(({ hash }) => hash !== 'v5'));
  const first = renderHook(() => useStateFieldModifiedTimes(head, parent));
  await waitFor(() => expect(first.result.current.times.get('plan/name')).toBe(day(1)));
  expect(mocks.loadCommit.mock.calls.map(([hash]) => hash)).toEqual(['v5']);
  first.unmount();

  mocks.loadCommits.mockRejectedValueOnce(new Error('offline'));
  const second = renderHook(() => useStateFieldModifiedTimes(head, parent));
  await waitFor(() => expect(second.result.current.times.get('plan/name')).toBe(day(1)));
});

it('keeps the date of a value through a move, and through a new place in a list', async () => {
  const version = (n: number, tree: object, moves?: ApiCommit['moves']) =>
    ({
      hash: `m${n}`,
      parents: n > 1 ? [`m${n - 1}`] : [],
      project_id: 'p',
      branch: 'main',
      committed_at: day(n),
      moves,
      content: { trees: [tree], relations: [] },
    }) as unknown as ApiCommit;
  const days = [{ key: 'kyoto', cost: 200 }];
  const first = version(1, { key: 'plan', slots: { name: 'Plan', days }, children: [] });
  const moved = version(2, { key: 'trip', slots: { name: 'Plan', days }, children: [] }, [
    { from: 'plan', to: 'trip' },
  ]);
  const last = version(3, {
    key: 'trip',
    slots: { name: 'Plan', days: [{ key: 'osaka', cost: 90 }, ...days] },
    children: [],
  });
  mocks.loadCommits.mockResolvedValue([last, moved, first]);
  const { result } = renderHook(() => useStateFieldModifiedTimes(last, moved));
  await waitFor(() => expect(result.current.times.get('trip/name')).toBe(day(1)));
  expect(result.current.times.get('trip/days/1/cost')).toBe(day(1));
  expect(result.current.times.get('trip/days/0/cost')).toBe(day(3));
});
