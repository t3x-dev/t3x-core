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
