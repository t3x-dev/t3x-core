import { expect, it } from 'vitest';
import { undoOperation } from '@/domain/workspaces/undoOperation';

it('puts one value back as it was committed', () => {
  const row = { path: 'plan/title', before: 'Old', beforePath: undefined };
  expect(undoOperation({ ...row, kind: 'edited' })).toEqual({
    set: { path: 'plan/title', value: 'Old' },
  });
  expect(undoOperation({ ...row, kind: 'added' })).toEqual({ unset: { path: 'plan/title' } });
  expect(undoOperation({ ...row, kind: 'removed' })).toEqual({
    set: { path: 'plan/title', value: 'Old' },
  });
});

it('leaves moves and list items to the whole draft', () => {
  expect(
    undoOperation({ path: 'plan/name', beforePath: 'plan/title', before: 'Old', kind: 'edited' })
  ).toBeUndefined();
  expect(
    undoOperation({ path: 'items/[key=one]', beforePath: undefined, before: {}, kind: 'added' })
  ).toBeUndefined();
});
