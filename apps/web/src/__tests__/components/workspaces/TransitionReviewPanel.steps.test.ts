import { describe, expect, it } from 'vitest';
import { operationDetail, operationLabel } from '@/components/workspaces/TransitionReviewPanel';
import { operationsAtReviewPath } from '@/domain/workspaces/reviewComparison';

describe('the five words in a review', () => {
  it.each([
    [{ set: '/trip/budget', to: 2, was: 1 }, 'SET trip/budget', '1 → 2'],
    [{ set: '/trip/budget', to: 2 }, 'SET trip/budget', 'Value: 2'],
    [{ add: { price: 90 }, in: '/trip', name: 'hotel' }, 'ADD trip/hotel', 'Value: {"price":90}'],
    [{ add: 1, in: '', name: 'a' }, 'ADD a', 'Value: 1'],
    [{ remove: '/trip/notes' }, 'REMOVE trip/notes', ''],
    [{ rename: '/trip/hotel', to: 'stay' }, 'RENAME trip/hotel', 'New name: "stay"'],
    [{ move: '/a/x', in: '', name: 'y' }, 'MOVE a/x', 'to document, as y'],
    [{ move: '/l/1', before: '/l/0' }, 'MOVE l/[1]', 'before l/[0]'],
  ])('%j', (step, label, detail) => {
    expect(operationLabel(step, 0)).toBe(label);
    expect(operationDetail(step)).toBe(detail);
  });

  it('still shows an operation of an older commit', () => {
    expect(operationLabel({ set: { path: 'a', value: 1 } }, 0)).toBe('SET a');
  });

  it('finds the steps of one field', () => {
    const add = { add: 1, in: '/trip', name: 'hotel' };
    expect(operationsAtReviewPath([add, { set: '/b', to: 1 }], 'trip/hotel')).toEqual([add]);
  });
});
