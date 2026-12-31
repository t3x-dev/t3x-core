import { describe, expect, it } from 'vitest';
import { applyWorkspaceSchemaYOps, type WorkspaceSchemaYOpsError } from '../schema-authoring';

function baseSchema() {
  return {
    yschema: '0.1',
    name: 'studio:test',
    strict: false,
    nodes: {
      product: {
        required: true,
        slots: { title: { type: 'string', minLength: 1 } },
        requiredSlots: ['title'],
      },
      requirements: {
        required: true,
        repeated: true,
        slots: { title: { type: 'string', minLength: 1 } },
        requiredSlots: ['title'],
      },
    },
    relationTypes: {
      depends_on: { from: 'requirements/*', to: 'requirements/*', acyclic: true },
    },
    rules: [
      {
        id: 'require_dependency',
        kind: 'required_relation',
        relationType: 'depends_on',
        from: 'requirements/*',
        to: 'requirements/*',
      },
    ],
  } as const;
}

describe('Schema YOps semantic commands', () => {
  it('rejects raw operations outside the local Schema editing boundary', async () => {
    await expect(
      applyWorkspaceSchemaYOps(baseSchema(), [{ set: { path: 'name', value: 'escaped' } }])
    ).rejects.toMatchObject<Partial<WorkspaceSchemaYOpsError>>({
      code: 'PATH_OUT_OF_BOUNDS',
      operationIndex: 0,
    });
  });

  it('does not expose partial writes when a later assertion fails', async () => {
    const base = baseSchema();
    await expect(
      applyWorkspaceSchemaYOps(base, [
        { set: { path: 'nodes/advantage', value: { required: false } } },
        { assert: { path: 'nodes/product', exists: false } },
      ])
    ).rejects.toMatchObject<Partial<WorkspaceSchemaYOpsError>>({ code: 'APPLY_FAILED' });
    expect(base.nodes).not.toHaveProperty('advantage');
  });
});
