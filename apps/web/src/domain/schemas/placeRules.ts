import type { SchemaMode } from '@t3x-dev/yschema';
import { fieldFormat } from './fieldTypes';
import { ruleWords, typeWords } from './fieldWords';
import { patternWords } from './patternWords';
import { ruleLines } from './ruleLines';
import { type SchemaDefinition, type SchemaFieldRow, schemaRecord } from './schemaFieldEditing';
import { schemaMode } from './schemaRestrictions';
import { rulePaths, ruleSummary, sharedRules } from './schemaRules';

/** One thing that a schema says about a place, and how hard it holds: **strict** is checked and
 * stops a commit, **guided** is advice that nothing checks, **free** is left open. */
export interface PlaceRule {
  level: SchemaMode;
  words: string;
  /** The exact pattern, when the words do not say all of it. */
  exact?: string;
  /** The place of this rule in `ruleLines`, for a value that is tried. */
  line?: number;
}

const said = (value: unknown): string =>
  typeof value === 'string' ? value : JSON.stringify(value);

/** What the author of the schema wrote for people and for AI. Nothing checks it. */
function guidance(definition: SchemaDefinition) {
  const { description, contentGuidance, pattern, format, examples } = definition;
  const named = fieldFormat(definition);
  const such = [examples].flat().filter((item) => item !== undefined);
  return [
    description,
    contentGuidance,
    // A named format is the type, and a shape that has words needs no example.
    format === undefined || named ? '' : `Format: ${said(format)}`,
    such.length && !named && !patternWords(pattern) ? `Example: ${such.map(said).join(', ')}` : '',
  ]
    .filter((words): words is string => typeof words === 'string' && words.trim() !== '')
    .map((words): PlaceRule => ({ level: 'guided', words }));
}

/** Whether a place takes more than the schema names. */
function openness(level: SchemaMode): PlaceRule {
  if (level === 'strict') return { level, words: 'No other fields' };
  if (level === 'guided') return { level: 'free', words: 'Other fields can be added' };
  return { level, words: 'Anything can be added, and nothing stops a commit' };
}

/** A section can be one value instead of a group of fields. Its rules are those of a field. */
export function valueRow(row: SchemaFieldRow): SchemaFieldRow {
  const { value, description } = row.definition;
  if (row.kind !== 'node' || value === undefined) return row;
  return { ...row, kind: 'slot', definition: { description, ...schemaRecord(value) } };
}

/** The type and the limits of a value, one for each tag. Not empty goes without saying. */
function valueWords({ kind, definition }: Pick<SchemaFieldRow, 'kind' | 'definition'>): string[] {
  const { pattern, minLength, ...rules } = definition;
  return [
    typeWords({ kind, definition }),
    ...(pattern === undefined ? [] : [patternWords(pattern) ?? 'Set format']),
    ...ruleWords({ definition: minLength === 1 ? rules : { ...rules, minLength } }),
  ];
}

/** What stands inside a group or inside each item of a list, one line for each part. */
function partLines(definition: SchemaDefinition, around = ''): string[] {
  const inside = schemaRecord(definition.items ?? definition);
  const needed = [inside.requiredProperties].flat();
  return Object.entries(schemaRecord(inside.properties)).flatMap(([name, value]) => {
    const part = schemaRecord(value);
    const words = valueWords({ kind: 'slot', definition: part });
    if (needed.includes(name)) words.push('Required');
    return [`${around}${name}: ${words.join(', ')}`, ...partLines(part, `${around}${name} › `)];
  });
}

/** Every rule of one section or field. Inside a free section, nothing stops a commit. */
export function placeRules(place: SchemaFieldRow, level: SchemaMode): PlaceRule[] {
  const row = valueRow(place);
  const held = level === 'free' ? 'free' : 'strict';
  if (row.kind === 'node')
    return [
      { level: held, words: typeWords(row) },
      row.required
        ? { level: held, words: 'Required' }
        : { level: 'free', words: 'Can be left out' },
      ...guidance(row.definition),
      openness(level),
    ];
  return [
    ...ruleLines(row).map(
      ({ words, exact, given }, line): PlaceRule =>
        given && !row.required
          ? { level: 'free', words: 'Can be left out', line }
          : { level: held, words, line, exact }
    ),
    ...partLines(row.definition).map((words): PlaceRule => ({ level: held, words })),
    ...guidance(row.definition),
  ];
}

/** The rules between places that name this one. */
export function relatedRules(
  definition: SchemaDefinition,
  rows: SchemaFieldRow[],
  path: string
): PlaceRule[] {
  return sharedRules(definition)
    .filter((rule) => rulePaths(rule, rows).includes(path))
    .map((rule) => ({
      // Only a connection is checked. Anything else is written guidance.
      level: rule.kind === 'required_relation' ? 'strict' : 'guided',
      words: ruleSummary(rule),
    }));
}

/** What the whole schema asks, before a person opens a place. */
export function wholeRules(definition: SchemaDefinition, rows: SchemaFieldRow[]): PlaceRule[] {
  const level = schemaMode(definition);
  const needed = rows.filter((row) => row.parentPath === null && row.required);
  return [
    ...needed.map(
      ({ name }): PlaceRule => ({
        level: level === 'free' ? 'free' : 'strict',
        words: `Needs ${name}`,
      })
    ),
    ...(typeof definition.description === 'string' && definition.description.trim()
      ? [{ level: 'guided' as const, words: definition.description }]
      : []),
    level === 'guided'
      ? { level: 'free', words: 'Other sections and fields can be added' }
      : level === 'strict'
        ? { level, words: 'No other sections or fields' }
        : openness(level),
  ];
}

/** The rules that fit in a row. The others wait in the opened card. */
const SHOWN = 3;

export function rowTags(row: SchemaFieldRow) {
  const { kind, definition, required } = valueRow(row);
  const tags = valueWords({ kind, definition });
  const room = required ? SHOWN - 1 : SHOWN;
  return {
    tags: [...tags.slice(0, room), ...(required ? ['Required'] : [])],
    hidden: [...tags.slice(room), ...partLines(definition)],
    about:
      typeof definition.description === 'string' && definition.description.trim()
        ? definition.description
        : undefined,
  };
}
