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

  describe('a list whose items the schema names by date', () => {
    const day = (date: string | number, plan: string, cost = 0) => ({ date, plan, cost });
    const [museum, beach, market] = [day('1', 'Museum'), day('2', 'Beach'), day('3', 'Market')];
    const days = (...list: SlotValue[]) => trip({ days: list });
    const start = days(museum, beach, market);
    const byDate = (node: string, path: string) =>
      node === 'trip' && path === '/days' ? 'date' : undefined;
    const join = (
      ours: SemanticContent,
      theirs: SemanticContent,
      choices: MergeChoices = {},
      base = start
    ) => {
      const found = chooseMerge(base, ours, theirs, choices, byDate);
      // Every merge is also written with the format that merge commits already have.
      if (!found.unresolved.length) {
        const prepared = prepareMerge(base, ours, theirs);
        const keep = { keepRelationsFromSource: true, keepRelationsFromTarget: true };
        const decision = decisionFromChoices(
          base,
          ours,
          theirs,
          prepared,
          choices,
          keep,
          'choices',
          byDate
        );
        expect(executeMerge(base, ours, theirs, prepared, decision).trees).toEqual(found.trees);
      }
      return found;
    };

    it.each([
      [
        'two days',
        [museum, day('2', 'Boat'), market],
        [museum, beach, day('3', 'Class')],
        [museum, day('2', 'Boat'), day('3', 'Class')],
      ],
      [
        'a new first day',
        [day('0', 'Arrive'), museum, beach, market],
        [museum, beach, day('3', 'Class')],
        [day('0', 'Arrive'), museum, beach, day('3', 'Class')],
      ],
      [
        'two new days',
        [museum, beach, market, day('4', 'Hike')],
        [museum, beach, market, day('5', 'Home')],
        [museum, beach, market, day('4', 'Hike'), day('5', 'Home')],
      ],
      [
        'two fields of one day',
        [museum, day('2', 'Boat'), market],
        [museum, day('2', 'Beach', 30), market],
        [museum, day('2', 'Boat', 30), market],
      ],
      [
        'a new order and a new plan',
        [market, museum, beach],
        [museum, day('2', 'Boat'), market],
        [market, museum, day('2', 'Boat')],
      ],
      [
        'a day that went and a new plan',
        [beach, market],
        [museum, beach, day('3', 'Class')],
        [beach, day('3', 'Class')],
      ],
    ])('joins %s', (_, ours, theirs, result) => {
      const found = join(days(...ours), days(...theirs));
      expect(found.unresolved).toEqual([]);
      expect(found.trees).toEqual(days(...result).trees);
      // Without the name, the same pair is one question about the whole list.
      expect(chooseMerge(start, days(...ours), days(...theirs)).unresolved).toHaveLength(1);
    });

    it('asks about one value, one day or one order, and about nothing else', () => {
      const ours = days(museum, day('2', 'Boat'), day('3', 'Class'));
      const plan = join(ours, days(museum, day('2', 'Hike'), market));
      expect(plan.unresolved).toMatchObject([
        { path: '/days/1/plan', reason: 'changed', base: 'Beach', source: 'Boat', target: 'Hike' },
      ]);
      expect(
        join(ours, days(museum, day('2', 'Hike'), market), {
          [plan.unresolved[0].id]: { value: 'Rest' },
        }).trees
      ).toEqual(days(museum, day('2', 'Rest'), day('3', 'Class')).trees);

      const gone = join(days(museum, market), ours);
      expect(gone.unresolved).toMatchObject([
        { path: '/days', kind: 'removed', reason: 'removed', item: '2' },
      ]);
      const kept = { [gone.unresolved[0].id]: 'target' as const };
      expect(join(days(museum, market), ours, kept).trees).toEqual(ours.trees);

      const twice = join(
        days(museum, beach, market, day('4', 'Hike')),
        days(museum, beach, market, day('4', 'Home'))
      );
      expect(twice.unresolved).toMatchObject([
        { path: '/days/3/plan', reason: 'added', source: 'Hike', target: 'Home' },
      ]);

      const order = [days(market, museum, beach), days(beach, museum, day('3', 'Class'))] as const;
      const both = join(...order);
      expect(both.unresolved).toMatchObject([
        { path: '/days', kind: 'reordered', reason: 'order' },
      ]);
      const id = both.unresolved[0].id;
      expect(join(...order, { [id]: 'source' }).trees).toEqual(
        days(day('3', 'Class'), museum, beach).trees
      );
      expect(join(...order, { [id]: 'target' }).trees).toEqual(order[1].trees);
    });

    it('keeps the whole list as one question when a name is missing or used twice', () => {
      for (const odd of [[museum, museum], [{ plan: 'No date' }]]) {
        const found = join(days(...odd), days(museum, beach, day('3', 'Class')));
        expect(found.unresolved).toMatchObject([
          { path: '/days', kind: 'updated', reason: 'unnamed' },
        ]);
      }
    });

    it('does not blame the names when both replaced the same day with another one', () => {
      const found = join(
        days(museum, market, day('4', 'Boat')),
        days(museum, market, day('5', 'Hike'))
      );
      expect(found.unresolved).toMatchObject([{ path: '/days', reason: 'changed' }]);
      expect(found.changes.filter(({ conflict }) => !conflict)).toEqual([]);
    });

    it('names items by number too', () => {
      const base = days(day(1, 'Museum'), day(2, 'Beach'));
      const found = join(days(day(1, 'Park'), day(2, 'Beach')), days(day(2, 'Boat')), {}, base);
      expect(found.unresolved).toMatchObject([{ kind: 'removed', conflict: true, item: 1 }]);
    });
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
