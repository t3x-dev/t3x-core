/** The pages read and change a schema only through the YSchema package. */
export {
  type Definition as SchemaDefinition,
  record as schemaRecord,
  type SchemaPart as SchemaFieldRow,
  schemaParts as schemaFieldRows,
} from '@t3x-dev/yschema/edit';
