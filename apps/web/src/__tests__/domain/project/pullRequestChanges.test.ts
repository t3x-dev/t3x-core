import { describe, expect, it } from 'vitest';
import { decidableChanges, pullRequestChanges } from '@/domain/project/pullRequestChanges';
import type { ApiPullRequestMergeReview } from '@/domain/project/pullRequestMergeReview';

const both = { base: true, source: true, target: true };
const nodes: ApiPullRequestMergeReview['nodes'] = [
  {
    path: 'plan/hotel',
    status: 'auto',
    presence: both,
    slots: [
      { key: 'price', base: 420, target: 420, source: 310, merged: 310, conflict: false },
      {
        key: 'title',
        base: 'Hotel',
        target: 'Hotel',
        source: 'Hotel',
        merged: 'Hotel',
        conflict: false,
      },
    ],
  },
  {
    path: 'plan/budget',
    status: 'conflict',
    presence: both,
    slots: [{ key: 'body', base: '1200', target: '1300', source: '1090', conflict: true }],
  },
  {
    path: 'plan/friday',
    status: 'target_only',
    presence: { base: false, source: false, target: true },
    slots: [{ key: 'body', target: 'Fly in', merged: 'Fly in', conflict: false }],
  },
  {
    path: 'plan/old',
    status: 'conflict',
    presence: { base: true, source: false, target: true },
    slots: [{ key: 'body', base: 'a', target: 'b', conflict: true }],
  },
];

describe('pullRequestChanges', () => {
  it('lists what the merge does to the target, with open decisions first', () => {
    expect(
      pullRequestChanges({ nodes }).map(({ path, field, kind, before, after, undecided }) => [
        path,
        field,
        kind,
        before,
        after,
        undecided,
      ])
    ).toEqual([
      ['plan/budget', 'body', 'edited', '1300', '1090', true],
      ['plan/old', undefined, 'removed', { body: 'b' }, undefined, true],
      ['plan/hotel', 'price', 'edited', 420, 310, false],
    ]);
  });

  it('leaves out a place where the target value was kept', () => {
    expect(
      pullRequestChanges(
        { nodes },
        {
          'plan/budget': { slots: { body: { kind: 'target' } } },
          'plan/old': { node: 'target', slots: {} },
        }
      ).map(({ path }) => path)
    ).toEqual(['plan/hotel']);
  });
});

describe('decidableChanges', () => {
  const added = (path: string, slots: Record<string, unknown>) => ({
    path,
    status: 'source_only' as const,
    presence: { base: false, source: true, target: false },
    slots: Object.entries(slots).map(([key, source]) => ({
      key,
      source,
      merged: source,
      conflict: false,
    })),
  });
  const all = [
    ...nodes,
    added('plan/food', { budget: 40 }),
    added('plan/food/lunch', { place: 'Nishiki' }),
  ];

  it('offers a choice only where the merge can refuse, and a new section as one', () => {
    expect(
      decidableChanges({ nodes: all }).map(({ path, field, conflict, decision, after }) => [
        path,
        field,
        conflict,
        decision,
        after,
      ])
    ).toEqual([
      ['plan/budget', 'body', true, 'open', '1090'],
      ['plan/old', undefined, true, 'open', undefined],
      ['plan/food', undefined, false, 'approved', { budget: 40, lunch: { place: 'Nishiki' } }],
      ['plan/hotel', 'price', false, undefined, 310],
    ]);
  });

  it('keeps the order and still shows what was refused', () => {
    const choices = {
      'plan/budget': { slots: { body: { kind: 'target' as const } } },
      'plan/old': { node: 'source' as const, slots: {} },
      'plan/food': { node: 'target' as const, slots: {} },
    };
    const decided = decidableChanges({ nodes: all }, choices);
    expect(decided.map(({ key }) => key)).toEqual(
      decidableChanges({ nodes: all }).map(({ key }) => key)
    );
    expect(decided.map(({ decision }) => decision)).toEqual([
      'kept',
      'approved',
      'kept',
      undefined,
    ]);
    expect(decided[0].after).toBe('1090');
    // The summary counts only what the merge will do.
    expect(pullRequestChanges({ nodes: all }, choices).map(({ path }) => path)).toEqual([
      'plan/hotel',
      'plan/old',
    ]);
  });
});
