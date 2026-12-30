import type { WorkspaceSchemaDefinitionSnapshot as Snapshot } from '@t3x-dev/api-client';
import { schemaFieldChanges } from '@/domain/schemas/fieldWords';
import { schemaRecord } from '@/domain/schemas/schemaFieldEditing';

/** Use only the two exact definitions. A missing archive is not an empty Schema. */
export function committedSchemaDiff(before?: Snapshot | null, after?: Snapshot | null) {
  if (!before || !after || before.status === 'unknown' || after.status === 'unknown') return null;
  const left = schemaRecord(before.definition);
  const right = schemaRecord(after.definition);
  const changes = schemaFieldChanges(left, right);
  const changed =
    before.status !== after.status || before.schemaHash !== after.schemaHash || changes.length > 0;
  return {
    changed,
    changes,
    label: !changed
      ? 'Schema unchanged'
      : before.status === 'unbound'
        ? 'Schema added'
        : after.status === 'unbound'
          ? 'Schema removed'
          : 'Schema changed',
  };
}
