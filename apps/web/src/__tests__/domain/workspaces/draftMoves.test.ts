import { createRepositorySemanticState, yvalueToTrees } from '@t3x-dev/core';
import { describe, expect, it } from 'vitest';
import { composeDraftChangeCards } from '@/domain/workspaces/composeDraftChanges';
import { draftMoves } from '@/domain/workspaces/draftMoves';
import { reviewChangedFields } from '@/domain/workspaces/reviewComparison';

const read = (base: unknown, moves: { from: string; to: string }[]) =>
  draftMoves({ base, moves } as never, '');

describe('draftMoves', () => {
  it('names a moved folder by the path that State shows', () => {
    const base = { files: { prices: { 'bread.yaml': { rye: 5 } } } };
    expect(read(base, [{ from: 'files/prices', to: 'files/shop/prices' }])).toEqual([
      { from: 'prices', to: 'shop/prices' },
    ]);
  });

  it('shows a moved file once in a project that started from a template', () => {
    const stored = (project: unknown) =>
      createRepositorySemanticState({
        trees: yvalueToTrees({ trip: project } as never),
        relations: [],
      }).value;
    const [before, after] = [
      stored({ 'a.yaml': { x: 1 }, 'b.yaml': { y: 1 } }),
      stored({ 'b.yaml': { y: 1 }, plans: { 'a.yaml': { x: 2 } } }),
    ];
    const moves = [{ from: 'trip/a.yaml', to: 'trip/plans/a.yaml' }];
    expect(read(before, moves)).toEqual([{ from: 'a.yaml', to: 'plans/a.yaml' }]);
    const cards = composeDraftChangeCards(
      [{ nodeId: 'document', path: '', before: before as never, after: after as never }],
      before as never,
      after as never,
      moves
    );
    expect(cards.map(({ path, beforePath }) => [beforePath, path])).toEqual([
      ['trip/a.yaml', 'trip/plans/a.yaml'],
      ['trip/plans/a.yaml/x', 'trip/plans/a.yaml/x'],
    ]);
    expect(
      reviewChangedFields(before, after, moves).map(({ node, move }) => [node.path, move?.from])
    ).toEqual([
      ['trip/plans/a.yaml', 'trip/a.yaml'],
      ['trip/plans/a.yaml/x', undefined],
    ]);
  });
});
