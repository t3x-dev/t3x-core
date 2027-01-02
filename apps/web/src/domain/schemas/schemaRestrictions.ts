import type { SchemaMode } from '@t3x-dev/yschema';
import { limitWords, named, settingNames, typeName } from './ruleNames';

type Definition = Record<string, unknown>;

/** What happens when a value breaks a rule: an error stops a commit, a warning does not. */
export type RuleLevel = 'error' | 'warn';

/** The one choice that a section has: whether it takes fields that the schema does not name.
 * Schemas made before the rules had a level can also say that every rule here only warns. */
export const otherFieldWords: Record<SchemaMode, string> = {
  strict: 'Other fields: Not allowed',
  guided: 'Other fields: Allowed',
  free: 'Every rule is a warning',
};

export const ruleLevel = (mode: SchemaMode): RuleLevel => (mode === 'free' ? 'warn' : 'error');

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

/** The same schema with another choice for the fields that it does not name. */
export function withSchemaMode(definition: Definition, mode?: SchemaMode): Definition {
  const { mode: _mode, strict: _strict, ...rest } = definition;
  return mode ? { ...rest, mode } : rest;
}

/** The choice that holds each section and field: its own, or the one of the place around it. */
export function schemaLevels(
  definition: Definition,
  rows: readonly { path: string; parentPath: string | null; definition: Definition }[]
): Map<string, SchemaMode> {
  const levels = new Map<string, SchemaMode>();
  // A section stands before what it holds.
  for (const row of rows)
    levels.set(
      row.path,
      nodeMode(row.definition) ??
        (row.parentPath === null ? undefined : levels.get(row.parentPath)) ??
        schemaMode(definition)
    );
  return levels;
}

/** The place that a section takes its choice from when it has none of its own. */
export function levelAround(
  rows: readonly {
    path: string;
    parentPath: string | null;
    semanticPath: string;
    definition: Definition;
  }[],
  row: { parentPath: string | null }
): string {
  let parent = rows.find(({ path }) => path === row.parentPath);
  while (parent && !nodeMode(parent.definition)) {
    const { parentPath } = parent;
    parent = rows.find(({ path }) => path === parentPath);
  }
  return parent?.semanticPath ?? 'the whole schema';
}

export function describeSchemaMode(definition: Definition): string {
  return otherFieldWords[schemaMode(definition)];
}

/** One line for the field itself, then one for each part inside it. */
export function describeFieldRestrictions(field: Definition, name = ''): string[] {
  const prefix = name && `${name}: `;
  const needed = [field.requiredProperties].flat().filter((key) => key !== undefined);
  const parts = [
    typeName(field),
    ...(field.format === undefined ? [] : [named('format', field.format)]),
    ...limitWords(field),
    ...(field.itemKey === undefined ? [] : [named('itemKey', field.itemKey)]),
    ...(needed.length ? [`Required: ${needed.join(', ')}`] : []),
    ...(field.provenanceRequired === true ? [settingNames.provenanceRequired] : []),
  ];
  const lines = [prefix + parts.join(' · ')];
  if (field.items !== undefined)
    lines.push(...describeFieldRestrictions(record(field.items), `${name ? `${name} ` : ''}item`));
  for (const [key, property] of Object.entries(record(field.properties)))
    lines.push(...describeFieldRestrictions(record(property), name ? `${name}.${key}` : key));
  return lines;
}
