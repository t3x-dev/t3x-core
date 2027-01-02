import { editPart, editSchema, type PartAction, type SchemaAction } from '@t3x-dev/yschema/edit';

type Definition = Record<string, unknown>;

/** The schema after an action, as the Schema page does it. */
export function edited(schema: Definition, action: SchemaAction): Definition {
  const result = editSchema(schema, action, { draft: true });
  if (!result.ok) throw new Error(result.reason);
  return result.schema;
}

export function editedField(definition: Definition, action: PartAction): Definition {
  const result = editPart('slot', definition, action);
  if (!result.ok) throw new Error(result.reason);
  return result.definition;
}
