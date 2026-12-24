import type { WorkspaceSchemaDefinitionSnapshot as Snapshot } from '@t3x-dev/api-client';
import {
  type SchemaFieldRow,
  schemaFieldRows,
  schemaRecord,
} from '@/domain/schemas/schemaFieldEditing';
import { reviewChangedFields } from '@/domain/workspaces/reviewComparison';

function describe(row?: SchemaFieldRow) {
  if (!row) return undefined;
  const type =
    row.kind === 'node'
      ? row.definition.repeated
        ? 'Repeatable node'
        : 'Node'
      : row.definition.type;
  return [typeof type === 'string' ? type : 'Field', row.required ? 'required' : 'optional'].join(
    ' · '
  );
}

/** Use only the two exact definitions. A missing archive is not an empty Schema. */
export function committedSchemaDiff(before?: Snapshot | null, after?: Snapshot | null) {
  if (!before || !after || before.status === 'unknown' || after.status === 'unknown') return null;
  const left = schemaRecord(before.definition);
  const right = schemaRecord(after.definition);
  const rows = reviewChangedFields(left, right);
  const fields = (definition: typeof left) =>
    new Map(schemaFieldRows(definition).map((row) => [row.path, row]));
  const previous = fields(left);
  const current = fields(right);
  const highlights = [...new Set([...current.keys(), ...previous.keys()])].flatMap((key) => {
    const a = previous.get(key);
    const b = current.get(key);
    const from = describe(a);
    const to = describe(b);
    if (from === to) return [];
    return [{ key, path: (b ?? a)!.semanticPath, from, to }];
  });
  const changed =
    before.status !== after.status || before.schemaHash !== after.schemaHash || rows.length > 0;
  return {
    changed,
    highlights,
    rows,
    before,
    after,
    label: !changed
      ? 'Schema unchanged'
      : before.status === 'unbound'
        ? 'Schema added'
        : after.status === 'unbound'
          ? 'Schema removed'
          : 'Schema changed',
  };
}
