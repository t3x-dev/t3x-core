import { describe, expect, it } from 'vitest';
import type { TreeNode } from '../types';
import { findValueOrigin, valueAtPlace } from '../valueOrigin';

const commit = (hash: string, slots: Record<string, unknown>, ...parents: string[]) => ({
  hash,
  parents,
  trees: [{ key: 'hotel', slots, children: [] }] as unknown as TreeNode[],
});
type Commit = ReturnType<typeof commit>;

const find = (commits: Commit[], slot: string) =>
  findValueOrigin(
    commits[0],
    { node: 'hotel', steps: [slot] },
    {
      read: async (hash) => commits.find((entry) => entry.hash === hash)!,
      valueAt: ({ trees }, place) => valueAtPlace(trees, place),
    }
  );

describe('findValueOrigin', () => {
  it('goes past a merge to the commit that wrote the value, and names the merge', async () => {
    const origin = await find(
      [
        commit('head', { name: 'Hana', price: 1 }, 'merge'),
        commit('merge', { name: 'Hana' }, 'base', 'branch'),
        commit('branch', { name: 'Hana' }, 'base'),
        commit('base', { name: 'Hostel' }),
      ],
      'name'
    );
    expect(origin).toMatchObject({ commit: { hash: 'branch' }, value: 'Hana', merges: ['merge'] });
  });

  it('takes the same fields in another order as the same value', async () => {
    const origin = await find(
      [commit('head', { at: { a: 1, b: 2 } }, 'first'), commit('first', { at: { b: 2, a: 1 } })],
      'at'
    );
    expect(origin).toMatchObject({ commit: { hash: 'first' }, merges: [] });
  });

  it('says when it stopped looking', async () => {
    const commits = Array.from({ length: 60 }, (_, index) =>
      commit(`c${index}`, { name: 'Hana' }, ...(index < 59 ? [`c${index + 1}`] : []))
    );
    expect(await find(commits, 'name')).toEqual({ kind: 'older', value: 'Hana' });
  });
});
