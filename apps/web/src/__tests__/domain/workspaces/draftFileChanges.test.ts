import { describe, expect, it } from 'vitest';
import { draftFileChanges } from '@/domain/workspaces/draftFileChanges';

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

  it('finds the first files of a project, and values outside files', () => {
    expect(read({}, base).files).toHaveLength(3);
    expect(read({ goal: 'a' }, { goal: 'b' })).toEqual({ files: [], other: true });
    expect(read({ goal: 'a', 'x.yaml': { a: 1 } }, { goal: 'a', 'x.yaml': { a: 2 } })).toEqual({
      files: [{ path: 'x.yaml', kind: 'Changed' }],
      other: false,
    });
  });
});
