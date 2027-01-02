import type { WorkspaceAuthoringAction } from '@t3x-dev/api-client';
import { describe, expect, it } from 'vitest';
import { composeActionOperationItems } from '@/domain/workspaces/composeOperationStacks';
import { draftOperationName, sameDraftEdit } from '@/domain/workspaces/draftOperations';

describe('the edits of a draft', () => {
  const before = { trip: { budget: 1, tags: ['a'] } };

  it('names both forms the same way', () => {
    expect(draftOperationName({ set: '/trip/budget', to: 2 })).toEqual({
      name: 'set',
      path: 'trip/budget',
    });
    expect(draftOperationName({ unset: { path: 'trip/budget' } })).toEqual({
      name: 'unset',
      path: 'trip/budget',
    });
    expect(draftOperationName('text')).toBeUndefined();
  });

  it('knows its own edit after the server wrote it as the five words', () => {
    const sent = [{ set: { path: 'trip/budget', value: 2 } }];
    expect(sameDraftEdit(before, [{ set: '/trip/budget', to: 2, was: 1 }], sent)).toBe(true);
    expect(sameDraftEdit(before, [{ set: '/trip/budget', to: 3, was: 1 }], sent)).toBe(false);
    expect(sameDraftEdit(undefined, sent, sent)).toBe(true);
  });

  it('shows what each step changed, also after an older operation', () => {
    const action = {
      actionId: 'a',
      sequence: 1,
      operations: [
        { set: { path: 'trip/budget', value: 2 } },
        { rename: '/trip/budget', to: 'cost' },
        { remove: '/trip/missing' },
      ],
    } as unknown as WorkspaceAuthoringAction;
    const items = composeActionOperationItems(action, before);
    expect(items.map(({ name, path }) => [name, path])).toEqual([
      ['set', 'trip/budget'],
      ['rename', 'trip/budget'],
      ['remove', 'trip/missing'],
    ]);
    expect(items[0]!.fields).toEqual([{ path: 'trip/budget', op: 'set', before: 1, after: 2 }]);
    expect(items[1]!.fields.map(({ path }) => path).sort()).toEqual(['trip/budget', 'trip/cost']);
    expect(items[2]!.unavailable).toBe('Operation replay unavailable.');
  });
});
