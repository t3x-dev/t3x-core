import { copyPart } from '@t3x-dev/yschema/edit';
import { expect, it } from 'vitest';
import { schemaFieldRows } from '@/domain/schemas/schemaFieldEditing';
import { pruneSchemaMappings, transferSchemaMappings } from '@/domain/schemas/schemaSourceMappings';
import { edited } from '../../components/schemas/edited';

it('copies a source subtree intact, then moves its object without losing its source location', () => {
  const source = {
    nodes: {
      task: {
        slots: {
          owner: {
            type: 'object',
            properties: { name: { type: 'string' } },
            additionalProperties: false,
          },
        },
        requiredSlots: ['owner'],
        children: { step: { slots: {} } },
      },
    },
  };
  const draft = { nodes: { project: { slots: {} } } };
  const sourceRow = schemaFieldRows(source)[0]!;
  const imported = copyPart(draft, source, { at: 'task', to: 'project' }, { draft: true });
  if (!imported.ok) throw new Error(imported.reason);
  const pin = { candidateId: 'task-source', schemaHash: `sha256:${'a'.repeat(64)}` };
  const mappings = transferSchemaMappings([], source, sourceRow, JSON.parse(imported.path!), pin);
  expect(mappings).toHaveLength(3);
  const owner = schemaFieldRows(imported.schema).find((row) => row.name === 'owner')!;
  const moved = edited(imported.schema, {
    action: 'move_part',
    at: 'project/task/owner',
    to: 'project',
  });
  const remapped = transferSchemaMappings(mappings, imported.schema, owner, [
    'nodes',
    'project',
    'slots',
    'owner',
  ]);
  expect(remapped.find((entry) => entry.path.at(-1) === 'owner')).toEqual({
    path: ['nodes', 'project', 'slots', 'owner'],
    from: ['nodes', 'task', 'slots', 'owner'],
    source: pin,
  });
  expect(moved).toHaveProperty('nodes.project.requiredSlots', ['owner']);
  expect(moved).toHaveProperty('nodes.project.slots.owner', source.nodes.task.slots.owner);
  expect(source.nodes.task.requiredSlots).toEqual(['owner']);
  expect(draft).toEqual({ nodes: { project: { slots: {} } } });
  expect(pruneSchemaMappings(remapped, draft)).toEqual([]);
});

it('requires an explicit name for collisions and leaves both inputs untouched on failure', () => {
  const schema = { nodes: { project: { slots: {} }, task: { slots: {} } } };
  const copy = (name?: string) =>
    copyPart(schema, schema, { at: 'task', to: '', name }, { draft: true });
  expect(copy()).toMatchObject({ ok: false, code: 'name_taken' });
  expect(copy('task_copy')).toHaveProperty('schema.nodes.task_copy');
  expect(schema).not.toHaveProperty('nodes.task_copy');
});
