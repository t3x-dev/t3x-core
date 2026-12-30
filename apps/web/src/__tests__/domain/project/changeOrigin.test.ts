import type { WorkspaceCommitChanges } from '@t3x-dev/api-client';
import type { TreeNode } from '@t3x-dev/core';
import { valueAtPlace } from '@t3x-dev/core/value-origin';
import { describe, expect, it } from 'vitest';
import {
  changePlace,
  findChangeOrigin,
  findStateOrigin,
  originAction,
} from '@/domain/project/changeOrigin';
import type { ApiCommit } from '@/types/api';

const commit = (hash: string, slots: Record<string, unknown> | null, ...parents: string[]) =>
  ({
    hash,
    parents,
    content: {
      trees: slots
        ? [{ key: 'trip', slots: {}, children: [{ key: 'hotel', slots, children: [] }] }]
        : [],
      relations: [],
    },
  }) as unknown as ApiCommit;
const reader = (...commits: ApiCommit[]) => {
  const known = new Map(commits.map((entry) => [entry.hash, entry]));
  return async (hash: string) => {
    const found = known.get(hash);
    if (!found) throw new Error(`Unexpected read of ${hash}`);
    return found;
  };
};
const id = (...parts: string[]) => JSON.stringify(parts);

describe('where a change comes from', () => {
  it('stops at the commit that gave the value and follows a merge to its branch', async () => {
    const first = commit('first', { name: 'Hostel' });
    const main = commit('main', { name: 'Hostel', price: 1 }, 'first');
    const branch = commit('branch', { name: 'Ryokan' }, 'first');
    const later = commit('later', { name: 'Ryokan', rooms: 2 }, 'branch');
    const merge = commit('merge', { name: 'Ryokan', price: 1, rooms: 2 }, 'main', 'later');
    const place = changePlace(id('trip/hotel', '/name'), merge);
    expect(await findChangeOrigin(merge, place, reader(first, main, branch, later))).toMatchObject({
      kind: 'commit',
      commit: { hash: 'branch' },
      value: 'Ryokan',
    });
  });

  it('names the merge that brought a value to the branch', async () => {
    const first = commit('first', { name: 'Hostel' });
    const branch = commit('branch', { name: 'Ryokan' }, 'first');
    const merge = commit('merge', { name: 'Ryokan' }, 'first', 'branch');
    const head = commit('head', { name: 'Ryokan', rooms: 2 }, 'merge');
    const read = reader(first, branch, merge);
    expect(await findStateOrigin(head, 'trip/hotel/name', read)).toMatchObject({
      commit: { hash: 'branch' },
      merges: ['merge'],
    });
    expect(await findStateOrigin(head, 'trip/hotel/rooms', read)).toMatchObject({
      commit: { hash: 'head' },
      merges: [],
    });
  });

  it('follows a value in State through a rename', async () => {
    const first = commit('first', { title: 'Ryokan' });
    const renamed = {
      ...commit('renamed', { name: 'Ryokan' }, 'first'),
      moves: [{ from: 'trip/hotel/title', to: 'trip/hotel/name' }],
    } as unknown as ApiCommit;
    expect(await findStateOrigin(renamed, 'trip/hotel/name', reader(first))).toMatchObject({
      commit: { hash: 'first' },
      place: { node: 'trip/hotel/title' },
    });
  });

  it('finds the commit that removed a value', async () => {
    const first = commit('first', { name: 'Hostel', price: 80 });
    const removed = commit('removed', { name: 'Hostel' }, 'first');
    const head = commit('head', { name: 'Ryokan' }, 'removed');
    const place = changePlace(id('trip/hotel', '/price'), first);
    expect(await findChangeOrigin(head, place, reader(first, removed))).toMatchObject({
      kind: 'commit',
      commit: { hash: 'removed' },
      value: undefined,
    });
  });

  it('follows one list item, by its key when the list order differs', async () => {
    const target = commit('target', {
      rooms: [
        { key: 'a', beds: 1 },
        { key: 'b', beds: 2 },
      ],
      bags: ['Map'],
    });
    const other = commit('other', { rooms: [{ key: 'b', beds: 3 }], bags: ['Jacket', 'Map'] });
    const nested = changePlace(id('trip/hotel', '/rooms/1/beds'), target);
    expect(nested.steps).toEqual(['rooms', { key: 'b' }, 'beds']);
    expect(valueAtPlace((other.content as { trees: TreeNode[] }).trees, nested)).toBe(3);
    const item = changePlace(id('trip/hotel', '/bags', '"Jacket"'), target);
    expect(valueAtPlace((other.content as { trees: TreeNode[] }).trees, item)).toBe('Jacket');
    expect(valueAtPlace((target.content as { trees: TreeNode[] }).trees, item)).toBeUndefined();
    const earlier = commit('earlier', { bags: ['Jacket'] });
    const now = commit('now', { bags: ['Map', 'Jacket'] }, 'earlier');
    expect(await findChangeOrigin(now, item, reader(earlier))).toMatchObject({
      commit: { hash: 'earlier' },
    });
  });

  it('says so when the search stops, and never treats missing content as a change', async () => {
    const chain = Array.from({ length: 60 }, (_, index) =>
      commit(`c${index}`, { name: 'Hostel' }, `c${index + 1}`)
    );
    const place = changePlace(id('trip/hotel', '/name'), chain[0]!);
    expect(await findChangeOrigin(chain[0]!, place, reader(...chain))).toEqual({
      kind: 'older',
      value: 'Hostel',
    });
    const gone = { ...chain[1]!, contentUnavailable: true } as ApiCommit;
    await expect(findChangeOrigin(chain[0]!, place, reader(gone))).rejects.toThrow('missing');
  });

  it('picks the last edit that touched the place, and for a list item the one that added it', () => {
    const at = (slot: string) => `content/trees/[key="trip"]/children/[key="hotel"]/slots/${slot}`;
    const edit = (sequence: number, path: string, before?: unknown, after?: unknown) => ({
      action: { actionId: `a${sequence}`, sequence },
      cards: [{ path, before, after }],
    });
    const data = {
      source: 'authoring',
      actions: [
        edit(1, at('name'), 'Hostel', 'Inn'),
        edit(2, at('name'), 'Inn', 'Ryokan'),
        edit(3, at('bags'), ['Map'], ['Map', 'Jacket']),
        edit(4, at('bags'), ['Map', 'Jacket'], ['Map', 'Jacket', 'Hat']),
      ],
    } as unknown as WorkspaceCommitChanges;
    const place = (slot: string, item?: string) => ({ node: 'trip/hotel', steps: [slot], item });
    expect(originAction(data, place('name'))?.actionId).toBe('a2');
    expect(originAction(data, place('bags', '"Jacket"'))?.actionId).toBe('a3');
    expect(originAction(data, place('price'))).toBeUndefined();
    expect(originAction({ ...data, source: 'commit_diff' }, place('name'))).toBeUndefined();
  });

  it('finds the edit when a project records the whole document for each one', () => {
    const plan = (end: string, days: string[]) => [
      {
        key: 'trip_plan',
        slots: {},
        children: [{ key: 'trip.yaml', slots: { end, days }, children: [] }],
      },
    ];
    const edit = (sequence: number, before: unknown, after: unknown, path = 'content/trees') => ({
      action: { actionId: `a${sequence}`, sequence },
      cards: [{ path, before, after }],
    });
    const data = {
      source: 'authoring',
      actions: [
        edit(1, undefined, { trees: plan('13 April', ['Gion']), relations: [] }, 'content'),
        edit(2, plan('13 April', ['Gion']), plan('14 April', ['Gion'])),
        edit(3, plan('14 April', ['Gion']), plan('14 April', ['Gion', 'Uji'])),
      ],
    } as unknown as WorkspaceCommitChanges;
    const node = 'trip_plan/trip.yaml';
    expect(originAction(data, { node, steps: ['end'] })?.actionId).toBe('a2');
    expect(originAction(data, { node: `${node}/end`, steps: [] })?.actionId).toBe('a2');
    expect(originAction(data, { node, steps: ['days'], item: '"Uji"' })?.actionId).toBe('a3');
    expect(originAction(data, { node, steps: ['days'], item: '"Gion"' })?.actionId).toBe('a1');
    expect(originAction(data, { node, steps: ['start'] })).toBeUndefined();
  });
});
