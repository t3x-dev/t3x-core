import { describe, expect, it } from 'vitest';
import { executeMerge, prepareMerge } from '../merge';
import { chooseMerge, decisionFromChoices, type MergeChoices } from '../merge-choices';
import type { SemanticContent, SlotValue, TreeNode } from '../types';

const node = (
  key: string,
  slots: Record<string, SlotValue> = {},
  children: TreeNode[] = []
): TreeNode => ({ key, slots, children });
const content = (...trees: TreeNode[]): SemanticContent => ({ trees, relations: [] });

/** Merges the way the server does: choices become a stored decision, and the driver applies it. */
function merge(
  base: SemanticContent,
  source: SemanticContent,
  target: SemanticContent,
  choices: MergeChoices = {}
) {
  const prepared = prepareMerge(base, source, target);
  const decision = decisionFromChoices(base, source, target, prepared, choices);
  return {
    decision,
    trees: executeMerge(base, source, target, prepared, decision).trees,
    ...{ changes: chooseMerge(base, source, target, choices).changes },
  };
}
const trip = (slots: Record<string, SlotValue>, children: TreeNode[] = []) =>
  content(node('trip', slots, children));

describe('merge choices', () => {
  it('asks about the exact value and keeps edits next to it', () => {
    const base = trip({ pricing: { a: 1, b: 1 } });
    const ours = trip({ pricing: { a: 2, b: 2 } });
    const theirs = trip({ pricing: { a: 3, b: 1 } });
    const { changes } = chooseMerge(base, ours, theirs);
    expect(changes).toMatchObject([
      { node: 'trip', path: '/pricing/a', kind: 'updated', from: 'both', conflict: true },
      { node: 'trip', path: '/pricing/b', kind: 'updated', from: 'source', conflict: false },
    ]);
    const [clash, clean] = changes;
    expect(merge(base, ours, theirs, { [clash.id]: 'target' }).trees).toEqual(
      trip({ pricing: { a: 3, b: 2 } }).trees
    );
    expect(
      merge(base, ours, theirs, { [clash.id]: { value: 9 }, [clean.id]: 'target' }).trees
    ).toEqual(trip({ pricing: { a: 9, b: 1 } }).trees);
  });

  it('leaves out a clean change, an added section and a removed section', () => {
    const base = trip({ price: 120 }, [node('food', { place: 'ramen' }, [node('note', { a: 1 })])]);
    const ours = trip({ price: 95 }, [node('train', { seat: 'window' }, [node('car', { n: 2 })])]);
    const { changes } = chooseMerge(base, ours, base);
    expect(changes.map(({ node, path, kind }) => [node, path, kind])).toEqual([
      ['trip', '/price', 'updated'],
      ['trip/train', '', 'added'],
      ['trip/food', '', 'removed'],
    ]);
    expect(merge(base, ours, base).trees).toEqual(ours.trees);
    const keepAll = Object.fromEntries(changes.map(({ id }) => [id, 'target' as const]));
    expect(merge(base, ours, base, keepAll).trees).toEqual(base.trees);
    expect(merge(base, ours, base, { [changes[2].id]: 'target' }).trees).toEqual(
      trip({ price: 95 }, [...ours.trees[0].children, ...base.trees[0].children]).trees
    );
  });

  it('takes list items one by one', () => {
    const base = trip({ packing: ['socks', 'map'] });
    const ours = trip({ packing: ['socks', 'rain jacket', 'second suitcase', 'map'] });
    const theirs = trip({ packing: ['socks', 'map', 'camera'] });
    const { changes } = chooseMerge(base, ours, theirs);
    expect(
      changes.map(({ path, kind, from, source, target }) => [path, kind, from, source ?? target])
    ).toEqual([
      ['/packing', 'added', 'source', 'rain jacket'],
      ['/packing', 'added', 'source', 'second suitcase'],
      ['/packing', 'added', 'target', 'camera'],
    ]);
    expect(merge(base, ours, theirs, { [changes[1].id]: 'target' }).trees).toEqual(
      trip({ packing: ['socks', 'rain jacket', 'map', 'camera'] }).trees
    );
  });

  it('merges keyed items by key when their positions differ', () => {
    const item = (key: string, price: number) => ({ key, price });
    const base = trip({ stays: [item('a', 1), item('b', 1)] });
    const ours = trip({ stays: [item('b', 2)] });
    const theirs = trip({ stays: [item('a', 1), item('b', 1), item('c', 1)] });
    expect(merge(base, ours, theirs).trees).toEqual(
      trip({ stays: [item('b', 2), item('c', 1)] }).trees
    );
  });

  it('treats a new order, and one item replaced twice, as one choice for the whole list', () => {
    const base = trip({ packing: ['socks', 'map'] });
    expect(chooseMerge(base, trip({ packing: ['map', 'socks'] }), base).changes).toMatchObject([
      { path: '/packing', kind: 'reordered', conflict: false },
    ]);
    expect(
      chooseMerge(base, trip({ packing: ['socks', 'atlas'] }), trip({ packing: ['socks', 'gps'] }))
        .changes
    ).toMatchObject([{ path: '/packing', kind: 'updated', conflict: true }]);
  });

  it('leaves a conflict open until somebody chooses, and refuses an unknown choice', () => {
    const base = trip({ hotel: 'a', food: 'a' });
    const ours = trip({ hotel: 'b', food: 'b' });
    const theirs = trip({ hotel: 'c', food: 'a' });
    expect(merge(base, ours, base).decision.conflictResolutions).toEqual({});
    const prepared = prepareMerge(base, ours, theirs);
    expect(decisionFromChoices(base, ours, theirs, prepared, {}).conflictResolutions).toEqual({});
    expect(() => chooseMerge(base, ours, theirs, { other: 'source' })).toThrow('matches no change');
  });

  it('settles a section that one side removed and the other changed as a whole', () => {
    const base = content(node('trip', {}, [node('food', { a: 1 }, [node('note', { b: 1 })])]));
    const ours = content(node('trip'));
    const theirs = content(
      node('trip', {}, [node('food', { a: 1 }, [node('note', { b: 2 }), node('extra', { c: 1 })])])
    );
    const { changes } = chooseMerge(base, ours, theirs);
    expect(changes).toMatchObject([{ node: 'trip/food', kind: 'removed', conflict: true }]);
    for (const [side, expected] of [
      ['source', ours],
      ['target', theirs],
    ] as const)
      expect(merge(base, ours, theirs, { [changes[0].id]: side }).trees).toEqual(expected.trees);
  });

  it('writes exactly what was chosen, for many random merges', () => {
    let seed = 7;
    const random = (limit: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return Math.floor((seed / 2147483648) * limit);
    };
    const value = (depth = 0): SlotValue =>
      [
        () => random(3),
        () => ['x', 'y', 'z'].filter(() => random(2)),
        () => ['a', 'b', 'c'].filter(() => random(3)).map((key) => ({ key, n: random(2) })),
        () => (depth > 1 ? 'end' : { p: value(depth + 1), q: value(depth + 1) }),
      ][random(4)]();
    const make = (depth = 0): TreeNode[] =>
      ['one', 'two', 'three']
        .filter(() => random(4))
        .map((key) =>
          node(
            key,
            Object.fromEntries(['s', 't'].filter(() => random(3)).map((slot) => [slot, value()])),
            depth < 2 ? make(depth + 1) : []
          )
        );
    const change = (nodes: TreeNode[], depth = 0): TreeNode[] =>
      nodes
        .filter(() => random(8))
        .map((item) =>
          node(
            item.key,
            Object.fromEntries(
              Object.entries(item.slots)
                .filter(() => random(8))
                .map(([slot, old]) => [slot, random(3) ? old : value()])
            ),
            change(item.children, depth + 1)
          )
        )
        .concat(random(4) ? [] : [node(`new${random(2)}`, { s: value() })]);
    const sorted = (nodes: TreeNode[]): unknown[] =>
      nodes
        .map(({ key, slots, children }) => ({ key, slots, children: sorted(children) }))
        .sort((left, right) => left.key.localeCompare(right.key));

    let clashes = 0;
    for (let round = 0; round < 3000; round++) {
      const base = content(...make());
      const ours = content(...change(base.trees));
      const theirs = content(...change(base.trees));
      const { changes } = chooseMerge(base, ours, theirs);
      expect(new Set(changes.map(({ id }) => id)).size).toBe(changes.length);
      clashes += changes.filter((item) => item.conflict).length;
      const all = (side: 'source' | 'target') =>
        Object.fromEntries(changes.map(({ id }) => [id, side]));
      expect(sorted(merge(base, ours, theirs, all('source')).trees)).toEqual(sorted(ours.trees));
      expect(sorted(merge(base, ours, theirs, all('target')).trees)).toEqual(sorted(theirs.trees));
      const mixed = Object.fromEntries(
        changes.map(({ id }) => [id, random(2) ? ('source' as const) : ('target' as const)])
      );
      expect(sorted(merge(base, ours, theirs, mixed).trees)).toEqual(
        sorted(chooseMerge(base, ours, theirs, mixed).trees)
      );
    }
    expect(clashes).toBeGreaterThan(1000);
    // The build machine needs about 20 seconds for all rounds.
  }, 60_000);
});
