import { describe, expect, it } from 'vitest';
import { pullRequestChanges } from '@/domain/project/pullRequestChanges';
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
