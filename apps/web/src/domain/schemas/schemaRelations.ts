import { type SchemaDefinition, schemaFieldRows, schemaRecord } from './schemaFieldEditing';

export function relationEndpoints(definition: SchemaDefinition) {
  return schemaFieldRows(definition).flatMap((row) =>
    row.kind !== 'node'
      ? []
      : row.definition.repeated
        ? [row.semanticPath + '/*', row.semanticPath]
        : [row.semanticPath]
  );
}
export function relationRules(definition: SchemaDefinition, name: string) {
  return Array.isArray(definition.rules)
    ? definition.rules
        .map(schemaRecord)
        .filter((rule) => rule.kind === 'required_relation' && rule.relationType === name)
        .map((rule) => String(rule.id))
    : [];
}

export function relationName(relations: SchemaDefinition) {
  let name = 'new_relation';
  for (let i = 2; Object.hasOwn(relations, name); i++) name = 'new_relation_' + i;
  return name;
}

// A rename must not silently retarget an existing rule. The server preview
// verifies references across the entire definition before a candidate is saved.
export function changeRelation(
  schema: SchemaDefinition,
  name: string,
  value?: SchemaDefinition,
  nextName = name
) {
  const entries = Object.entries(schemaRecord(schema.relationTypes));
  if (name !== nextName && entries.some(([key]) => key === nextName)) return schema;
  const updated = entries
    .filter(([key]) => value || key !== name)
    .map(([key, current]) => (key === name ? [nextName, value] : [key, current]));
  if (value && !entries.some(([key]) => key === name)) updated.push([nextName, value]);
  return { ...schema, relationTypes: Object.fromEntries(updated) };
}
