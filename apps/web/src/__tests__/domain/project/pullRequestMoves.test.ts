import { chooseMerge } from '@t3x-dev/core/merge-choices';
import { expect, it } from 'vitest';
import { pullRequestChanges } from '@/domain/project/pullRequestChanges';
import type { ApiPullRequestMergeReview } from '@/domain/project/pullRequestMergeReview';
import { movedSection } from '@/domain/project/pullRequestMoves';

const node = (key: string, slots: object, children: object[] = []) => ({ key, slots, children });
const rows = (base: object[], source: object[], moves: [string, string][]) => {
  const content = (trees: object[]) => ({ trees, relations: [] }) as never;
  const { changes } = chooseMerge(content(base), content(source), content(base));
  return pullRequestChanges({
    nodes: [],
    changes,
    moves: moves.map(([from, to]) => ({ from, to })),
  } as unknown as ApiPullRequestMergeReview);
};
const shown = (list: ReturnType<typeof rows>) =>
  list.map(({ kind, before, after }) => [kind, before, after]);
const kyoto = { place: 'Kyoto', cost: 200 };

it('shows a renamed section as one change', () => {
  const list = rows([node('day-4', kyoto)], [node('day-9', kyoto)], [['day-4', 'day-9']]);
  expect(list.map(({ kind }) => kind)).toEqual(['renamed']);
  expect(list[0]!.at).toEqual({ target: 'day-4', source: 'day-9' });
});

it('shows what was edited inside it as its own change', () => {
  const list = rows(
    [node('day-4', kyoto)],
    [node('day-9', { ...kyoto, cost: 250 })],
    [['day-4', 'day-9']]
  );
  expect(shown(list)[1]).toEqual(['edited', 200, 250]);
  expect(list[1]!.at).toEqual({ target: 'day-4/cost', source: 'day-9/cost' });
  expect(list[1]!.crumbs).toEqual(['Day 9', 'Cost']);
  expect(movedSection(list, 'day-9')).toMatchObject({ held: kyoto, whole: true });
  expect(movedSection(list, 'day-91')).toBeUndefined();
  // Every row keeps its own name that the merge knows.
  expect(new Set(list.map(({ id }) => id)).size).toBe(2);
});

it('shows two sections that moved into a new one as two moves', () => {
  const list = rows(
    [node('a', { x: 1 }), node('b', { x: 2 })],
    [node('old', {}, [node('a', { x: 1 }), node('b', { x: 2 })])],
    [
      ['a', 'old/a'],
      ['b', 'old/b'],
    ]
  );
  expect(list.map(({ kind }) => kind)).toEqual(['moved', 'moved']);
});

it('shows a renamed field as one change', () => {
  const list = rows(
    [node('day', { cost: 5 })],
    [node('day', { price: 5 })],
    [['day/cost', 'day/price']]
  );
  expect(list.map(({ kind }) => kind)).toEqual(['renamed']);
});

it('hides nothing when something new came along with the move', () => {
  const list = rows(
    [node('a', { x: 1 })],
    [node('old', { note: 'new' }, [node('a', { x: 1 })])],
    [['a', 'old/a']]
  );
  expect(list.map(({ kind }) => kind).sort()).toEqual(['added', 'removed']);
});
