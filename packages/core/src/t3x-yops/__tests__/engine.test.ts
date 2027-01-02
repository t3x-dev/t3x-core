import { describe, expect, it } from 'vitest';
import type { Relation, SemanticContent, TreeNode } from '../../semantic/types';
import { applyYOps } from '../engine';

// ── Helpers ──

const node = (key: string, slots: TreeNode['slots'] = {}, children: TreeNode[] = []): TreeNode => ({
  key,
  slots,
  children,
});

const content = (trees: TreeNode[] = [], relations: Relation[] = []): SemanticContent => ({
  trees,
  relations,
});

// ── Tests ──

describe('applyYOps (t3x adapter engine)', () => {
  it('applies define + populate via generic engine', () => {
    const result = applyYOps(content(), [
      { define: { path: 'trip' } },
      { populate: { path: 'trip', values: { budget: 5000, destination: 'Tokyo' } } },
    ]);

    expect(result.ok).toBe(true);
    expect(result.applied).toBe(2);
    expect(result.trees).toHaveLength(1);
    expect(result.trees[0].key).toBe('trip');
    expect(result.trees[0].slots).toEqual({ budget: 5000, destination: 'Tokyo' });
  });

  it('applies set on existing tree', () => {
    const input = content([node('trip', { budget: 5000, destination: 'Tokyo' })]);

    const result = applyYOps(input, [{ set: { path: 'trip/budget', value: 8000 } }]);

    expect(result.ok).toBe(true);
    expect(result.applied).toBe(1);
    expect(result.trees[0].slots.budget).toBe(8000);
    expect(result.trees[0].slots.destination).toBe('Tokyo');
  });

  it('returns error for invalid path', () => {
    const input = content([node('trip', { budget: 5000 })]);

    // populate on a non-existent path returns PATH_NOT_FOUND
    const result = applyYOps(input, [{ populate: { path: 'nonexistent', values: { x: 1 } } }]);

    expect(result.ok).toBe(false);
    expect(result.error).toBeDefined();
    expect(result.applied).toBe(0);
  });

  it('returns the original content when a later operation fails', () => {
    const base = content([node('trip')], [{ from: 'trip', to: 'budget', type: 'conditions' }]);
    const result = applyYOps(base, [
      { drop: { path: 'trip' } },
      { populate: { path: 'missing', values: { amount: 5000 } } },
    ]);

    expect(result.ok).toBe(false);
    expect(result.error?.op_index).toBe(1);
    expect(result.trees).toEqual(base.trees);
    expect(result.relations).toEqual(base.relations);
  });

  it('removes the relations of an entry that is dropped', () => {
    const base = content(
      [node('trip', {}, [node('day')]), node('budget'), node('tripod')],
      [
        { from: 'trip/day', to: 'budget', type: 'conditions' },
        { from: 'tripod', to: 'budget', type: 'conditions' },
      ]
    );
    expect(applyYOps(base, [{ drop: { path: 'trip' } }]).relations).toEqual([
      { from: 'tripod', to: 'budget', type: 'conditions' },
    ]);
  });

  it('does not mutate input', () => {
    const input = content(
      [node('trip', { budget: 5000 })],
      [{ from: 'trip', to: 'other', type: 'causes' }]
    );

    // Freeze references to detect mutation
    const originalTrees = JSON.stringify(input.trees);
    const originalRelations = JSON.stringify(input.relations);

    applyYOps(input, [{ set: { path: 'trip/budget', value: 9999 } }]);

    expect(JSON.stringify(input.trees)).toBe(originalTrees);
    expect(JSON.stringify(input.relations)).toBe(originalRelations);
  });

  it('preserves basic tree structure through conversion round-trip', () => {
    const input = content([
      node('trip', { budget: 5000, destination: 'Tokyo' }, [
        node('day_one', { activity: 'sightseeing' }),
      ]),
    ]);

    const result = applyYOps(input, [{ set: { path: 'trip/budget', value: 8000 } }]);

    expect(result.ok).toBe(true);
    const trip = result.trees[0];
    expect(trip.key).toBe('trip');
    expect(trip.slots.budget).toBe(8000);
    expect(trip.slots.destination).toBe('Tokyo');
    expect(trip.children).toHaveLength(1);
    expect(trip.children[0].key).toBe('day_one');
    expect(trip.children[0].slots.activity).toBe('sightseeing');
  });
});
