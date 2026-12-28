// @vitest-environment jsdom
import { yvalueToTrees } from '@t3x-dev/core';
import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { movedStatePath } from '@/domain/project/stateNodeHistory';
import { useStateNodeHistory } from '@/hooks/commits/useStateNodeHistory';
import type { ApiCommit } from '@/types/api';

const OLD = 'cluster/prod/checkout.yaml';
const NEW = 'apps/checkout.yaml';

function history(states: Array<{ value: unknown; moves?: ApiCommit['moves'] }>) {
  const commits = states.map(
    ({ value, moves }, index) =>
      ({
        hash: `c${index}`,
        parents: index ? [`c${index - 1}`] : [],
        project_id: 'p',
        committed_at: '2026-12-28T00:00:00Z',
        content: { trees: yvalueToTrees(value as never), relations: [] },
        ...(moves ? { moves } : {}),
      }) as unknown as ApiCommit
  );
  const readParent = async (hash: string) => commits.find((commit) => commit.hash === hash)!;
  return { head: commits.at(-1)!, readParent };
}
const at = (folder: 'old' | 'new', replicas: number) => ({
  value:
    folder === 'old'
      ? { cluster: { prod: { 'checkout.yaml': { spec: { replicas } } } } }
      : { cluster: { prod: {} }, apps: { 'checkout.yaml': { spec: { replicas } } } },
});

async function read(states: Parameters<typeof history>[0], path: string) {
  const { head, readParent } = history(states);
  const { result } = renderHook(() => useStateNodeHistory(head, path, readParent));
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.error).toBeNull();
  return result.current.entries.map((entry) => [
    entry.commit.hash,
    entry.movedFrom ? 'moved' : entry.kind,
    entry.path,
  ]);
}

describe('history of a moved file', () => {
  it('continues at the earlier path', async () => {
    const states = [
      at('old', 2),
      at('old', 3),
      { ...at('new', 3), moves: [{ from: OLD, to: NEW }] },
      at('new', 4),
    ];
    expect(await read(states, 'apps/checkout/yaml/spec/replicas')).toEqual([
      ['c3', 'modified', 'apps/checkout/yaml/spec/replicas'],
      ['c2', 'moved', 'apps/checkout/yaml/spec/replicas'],
      ['c1', 'modified', 'cluster/prod/checkout/yaml/spec/replicas'],
      ['c0', 'added', 'cluster/prod/checkout/yaml/spec/replicas'],
    ]);
  });

  it('does not guess when no move was recorded', async () => {
    expect(await read([at('old', 2), at('new', 2)], 'apps/checkout/yaml')).toEqual([
      ['c1', 'added', 'apps/checkout/yaml'],
    ]);
  });

  it('follows a file moved twice in one commit', () => {
    const commit = {
      moves: [
        { from: OLD, to: 'tmp/checkout.yaml' },
        { from: 'tmp/checkout.yaml', to: NEW },
      ],
    } as ApiCommit;
    expect(movedStatePath(commit, 'apps/checkout/yaml/spec')).toEqual({
      path: 'cluster/prod/checkout/yaml/spec',
      written: OLD,
      to: NEW,
    });
    expect(movedStatePath(commit, 'apps/checkout')).toBeUndefined();
  });
});
