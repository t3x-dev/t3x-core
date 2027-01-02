import { SCHEMA_FORMATS, schemaFormat } from '@t3x-dev/yschema';
import { typeName, typeNames } from './ruleNames';
import type { SchemaDefinition } from './schemaFieldEditing';

/** The format of a text field that T3X checks, such as a date. */
export const fieldFormat = ({ type, format }: SchemaDefinition) =>
  type === 'string' ? schemaFormat(format) : undefined;

/** What a value is, in one name: a text field with the format `date` is a date. */
export const fieldTypeLabel = (definition: SchemaDefinition) =>
  fieldFormat(definition)?.label ?? typeName(definition);

const categories = {
  datetime: 'Date and time',
  number: 'Numbers',
  people: 'People',
  web: 'Web and files',
  code: 'Codes',
};

/** Every type a person can choose, in groups. A format is written `string:date`. */
export const fieldTypeGroups = [
  { label: 'Basic', types: Object.entries(typeNames) },
  ...Object.entries(categories).map(([category, label]) => ({
    label,
    types: Object.entries(SCHEMA_FORMATS)
      .filter(([, format]) => format.category === category)
      .map(([name, format]) => [`string:${name}`, format.label]),
  })),
];

export const fieldTypeChoice = (definition: SchemaDefinition) =>
  fieldFormat(definition) ? `string:${definition.format}` : String(definition.type ?? '');
