import { createRepositorySemanticState, yvalueToTrees } from '@t3x-dev/core';
import { describe, expect, it } from 'vitest';
import { composeDraftChangeCards } from '@/domain/workspaces/composeDraftChanges';
import { draftFileChanges } from '@/domain/workspaces/draftFileChanges';
import { reviewChangedFields } from '@/domain/workspaces/reviewComparison';

const read = (base: unknown, current: unknown, moves: { from: string; to: string }[] = []) =>
  draftFileChanges({ base, current, moves } as never, '');

describe('draftFileChanges', () => {
  const base = {
    files: { 'a.yaml': { x: 1 }, prices: { 'bread.yaml': { rye: 5 } }, 'old.yaml': { y: 1 } },
  };

  it('names new, changed and deleted files by the path that State shows', () => {
    const current = {
      files: { 'a.yaml': { x: 2 }, prices: { 'bread.yaml': { rye: 5 } }, 'new.yaml': { z: 1 } },
    };
    expect(read(base, current)).toEqual({
      files: [
        { path: 'a.yaml', kind: 'Changed' },
        { path: 'new.yaml', kind: 'New' },
        { path: 'old.yaml', kind: 'Deleted' },
      ],
      other: false,
    });
  });

  it('shows a moved file once, also inside a moved folder', () => {
    const { prices, ...rest } = base.files;
    const current = { files: { ...rest, shop: { prices } } };
    expect(read(base, current, [{ from: 'files/prices', to: 'files/shop/prices' }]).files).toEqual([
      { path: 'shop/prices/bread.yaml', kind: 'Moved', from: 'prices/bread.yaml' },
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
    expect(read(before, after, moves).files).toEqual([
      { path: 'plans/a.yaml', kind: 'Moved', from: 'a.yaml' },
    ]);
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

  it('finds the first files of a project, and values outside files', () => {
    expect(read({}, base).files).toHaveLength(3);
    expect(read({ goal: 'a' }, { goal: 'b' })).toEqual({ files: [], other: true });
    expect(read({ goal: 'a', 'x.yaml': { a: 1 } }, { goal: 'a', 'x.yaml': { a: 2 } })).toEqual({
      files: [{ path: 'x.yaml', kind: 'Changed' }],
      other: false,
    });
  });
});
