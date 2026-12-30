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
it('describes added, removed and required fields in the words of the Schema page', () => {
  const added = committedSchemaDiff(empty, snapshot(false))!;
  expect(added.label).toBe('Schema added');
  expect(added.changes.map((r) => r.path)).toEqual(['items', 'items/owner']);
  const changed = committedSchemaDiff(snapshot(false), snapshot(true))!;
  expect(changed.changes).toEqual([
    { path: 'items/owner', kind: 'edited', before: 'Text · Optional', after: 'Text · Required' },
  ]);
  expect(committedSchemaDiff(snapshot(true), empty)?.label).toBe('Schema removed');
});
