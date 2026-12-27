import type { SchemaMode } from '@t3x-dev/yschema';

type Definition = Record<string, unknown>;

export const schemaModeLabels: Record<SchemaMode, { name: string; effect: string }> = {
  strict: { name: 'Strict', effect: 'only described fields are accepted' },
  guided: { name: 'Guided', effect: 'extra fields are allowed and listed' },
  free: { name: 'Free', effect: 'nothing here blocks a change' },
};

const isMode = (value: unknown): value is SchemaMode =>
  value === 'strict' || value === 'guided' || value === 'free';

const record = (value: unknown): Definition =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Definition) : {};

/** An older definition states `strict` only; an omitted flag means guided. */
export function schemaMode(definition: Definition): SchemaMode {
  if (isMode(definition.mode)) return definition.mode;
  return definition.strict === true ? 'strict' : 'guided';
}

/** The node's own mode, or undefined when it follows its parent. */
export function nodeMode(node: Definition): SchemaMode | undefined {
  return isMode(node.mode) ? node.mode : undefined;
}

export function describeSchemaMode(definition: Definition): string {
  const { name, effect } = schemaModeLabels[schemaMode(definition)];
  return `${name} · ${effect}`;
}

const typeNames: Record<string, string> = {
  string: 'Text',
  number: 'Number',
  integer: 'Whole number',
  boolean: 'True or false',
  array: 'List',
  object: 'Object',
  null: 'Empty value',
};

const show = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value));

function range(min: unknown, max: unknown, unit: string): string[] {
  const suffix = unit && ` ${unit}`;
  if (min !== undefined && max !== undefined) return [`${show(min)} to ${show(max)}${suffix}`];
  if (min !== undefined) return [`at least ${show(min)}${suffix}`];
  if (max !== undefined) return [`at most ${show(max)}${suffix}`];
  return [];
}

/** One plain line per restriction: the field itself, then anything nested inside it. */
export function describeFieldRestrictions(field: Definition, name = ''): string[] {
  const prefix = name && `${name}: `;
  const parts = [typeNames[String(field.type)] ?? 'Any value'];
  if (Array.isArray(field.enum)) parts.push(`one of ${field.enum.map(show).join(', ')}`);
  if (field.const !== undefined) parts.push(`always ${show(field.const)}`);
  parts.push(...range(field.minimum, field.maximum, ''));
  parts.push(
    ...range(field.minLength, field.maxLength, field.type === 'array' ? 'items' : 'characters')
  );
  if (field.maxWords !== undefined) parts.push(`at most ${show(field.maxWords)} words`);
  if (field.pattern !== undefined) parts.push(`matches ${show(field.pattern)}`);
  if (field.itemKey !== undefined) parts.push(`each ${show(field.itemKey)} is unique`);
  if (Array.isArray(field.requiredProperties) && field.requiredProperties.length)
    parts.push(`needs ${field.requiredProperties.map(show).join(', ')}`);
  if (field.provenanceRequired === true) parts.push('needs a source');
  const lines = [prefix + parts.join(' · ')];
  if (field.items !== undefined)
    lines.push(...describeFieldRestrictions(record(field.items), `${name ? `${name} ` : ''}item`));
  for (const [key, property] of Object.entries(record(field.properties)))
    lines.push(...describeFieldRestrictions(record(property), name ? `${name}.${key}` : key));
  return lines;
}
