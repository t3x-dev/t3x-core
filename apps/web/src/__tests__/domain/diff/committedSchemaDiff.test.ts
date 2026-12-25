import type { WorkspaceSchemaDefinitionSnapshot as Snapshot } from '@t3x-dev/api-client';
import { expect, it } from 'vitest';
import { committedSchemaDiff } from '@/domain/diff/committedSchemaDiff';

const empty: Snapshot = { status: 'unbound', definition: null, schemaHash: null, bindings: [] };
function snapshot(required: boolean): Snapshot {
  return {
    status: 'bound',
    schemaHash: required ? 'second' : 'first',
    bindings: [],
    definition: {
      nodes: {
        items: {
          repeated: true,
          slots: { owner: { type: 'string' } },
          requiredSlots: required ? ['owner'] : [],
        },
      },
    },
  };
}
it('keeps unavailable distinct from no Schema and an unchanged Schema', () => {
  expect(committedSchemaDiff(undefined, snapshot(true))).toBeNull();
  expect(committedSchemaDiff(snapshot(true), { ...empty, status: 'unknown' })).toBeNull();
  expect(committedSchemaDiff(empty, empty)).toMatchObject({
    changed: false,
    label: 'Schema unchanged',
  });
});
it('describes added, removed and required fields with the full definition kept available', () => {
  const added = committedSchemaDiff(empty, snapshot(false))!;
  expect(added.label).toBe('Schema added');
  expect(added.highlights.map((r) => r.path)).toEqual(['items', 'items/owner']);
  const changed = committedSchemaDiff(snapshot(false), snapshot(true))!;
  expect(changed.highlights).toEqual([
    expect.objectContaining({
      path: 'items/owner',
      from: 'string · optional',
      to: 'string · required',
    }),
  ]);
  expect(changed.rows.some((r) => r.node.path.includes('requiredSlots'))).toBe(true);
  expect(committedSchemaDiff(snapshot(true), empty)?.label).toBe('Schema removed');
});
