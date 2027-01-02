import type {
  WorkspaceSchemaDefinitionSnapshot as Snapshot,
  WorkspaceFullSchemaReview,
} from '@t3x-dev/api-client';
import { schemaFieldChanges } from '@/domain/schemas/schemaChanges';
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

/** The schema rows of a saved review. Without exact definitions, only their number is known. */
export function reviewedSchema(
  review?:
    | (Partial<Pick<WorkspaceFullSchemaReview, 'base' | 'draft'>> & {
        changes?: readonly unknown[];
      })
    | null
) {
  const rows = committedSchemaDiff(review?.base, review?.draft)?.changes;
  return { rows, total: (rows ?? review?.changes)?.length ?? 0 };
}
