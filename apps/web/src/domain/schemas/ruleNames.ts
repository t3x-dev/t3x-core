import type { SchemaDefinition } from './schemaFieldEditing';

/** The basic types. A text with a format that T3X checks has the name of the format. */
export const typeNames: Record<string, string> = {
  string: 'Text',
  number: 'Number',
  integer: 'Whole number',
  boolean: 'Yes or no',
  array: 'List',
  object: 'Group',
  null: 'Empty',
};

/** The limits of a value. Each key of a schema has one name, and every page uses that name. */
export const limitNames: Record<string, string> = {
  enum: 'Allowed values',
  const: 'Fixed value',
  minimum: 'Minimum',
  maximum: 'Maximum',
  minLength: 'Minimum length',
  maxLength: 'Maximum length',
  maxWords: 'Maximum words',
  pattern: 'Pattern',
};

/** In a list, a length counts the items. */
const listNames: Record<string, string> = {
  minLength: 'Minimum items',
  maxLength: 'Maximum items',
};

/** What a part means, beside its description. Nothing checks it. */
export const meaningNames: Record<string, string> = {
  synonyms: 'Synonyms',
  mentioned: 'Only when mentioned',
  choices: 'Meaning of the values',
  gapQuestion: 'Question when missing',
};

/** The name of everything that a section or field can hold. */
export const settingNames: Record<string, string> = {
  ...limitNames,
  ...meaningNames,
  items: 'Items',
  itemKey: 'Unique by',
  repeated: 'Repeated section',
  provenanceRequired: 'Source required',
  description: 'Description',
  contentGuidance: 'Instructions',
  contentKind: 'Content structure',
  examples: 'Examples',
  default: 'Default value',
  format: 'Format',
};

export const settingName = (key: string, { type }: SchemaDefinition = {}) =>
  (type === 'array' ? listNames[key] : undefined) ?? settingNames[key] ?? key;

export const said = (value: unknown): string =>
  typeof value === 'string' ? value : JSON.stringify(value);

/** A name, and the value exactly as the schema has it: "Allowed values: to_book, booked". */
export const named = (key: string, value: unknown, definition?: SchemaDefinition) =>
  `${settingName(key, definition)}: ${(Array.isArray(value) && key !== 'const' ? value : [value])
    .map(said)
    .join(', ')}`;

/** Each limit that a definition has, in the order of the list above. */
export const limitWords = (definition: SchemaDefinition): string[] =>
  Object.keys(limitNames)
    .filter((key) => definition[key] !== undefined)
    .map((key) => named(key, definition[key], definition));

/** Without a type, the allowed values say what a value is. */
function listedType({ enum: choices, const: fixed }: SchemaDefinition) {
  const values = Array.isArray(choices) ? choices : fixed === undefined ? [] : [fixed];
  const types = new Set(values.map((value) => typeof value));
  const [type] = types;
  return types.size === 1 && type !== 'object' ? type : undefined;
}

export function typeName(definition: SchemaDefinition) {
  const type = definition.type ?? listedType(definition);
  return typeof type === 'string' ? (typeNames[type] ?? type) : 'Any value';
}
