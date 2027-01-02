import type { SchemaMode } from '@t3x-dev/yschema';
import { isCondition } from './conditionRules';
import { fieldFormat } from './fieldTypes';
import { meaningWords, patternRule, ruleWords, typeWords, warnWords } from './fieldWords';
import { patternWords } from './patternWords';
import { sharedRuleDoc } from './ruleGuide';
import { ruleLines } from './ruleLines';
import { meaningNames, named } from './ruleNames';
import { type SchemaDefinition, type SchemaFieldRow, schemaRecord } from './schemaFieldEditing';
import { otherFieldWords, type RuleLevel, ruleLevel, schemaMode } from './schemaRestrictions';
import { rulePaths, ruleSummary, sharedRules } from './schemaRules';

/** One thing that a schema says about a place. A rule is checked: a broken **error** rule stops a
 * commit, and a broken **warn** rule is only listed. **Meaning** is for people and AI, and nothing
 * checks it. */
export interface PlaceRule {
  level: RuleLevel | 'meaning';
  words: string;
  /** The name of the rule in the guide. */
  key?: string;
  /** The rule as the schema writes it. */
  source?: SchemaDefinition;
  /** The exact pattern, when the words do not say all of it. */
  exact?: string;
  /** The place of this rule in `ruleLines`, for a value that is tried. */
  line?: number;
}

/** What the author of the schema wrote for people and for AI. Nothing checks it. */
function meaning(definition: SchemaDefinition) {
  const { description, contentGuidance, pattern, format, examples } = definition;
  const isNamed = !!fieldFormat(definition);
  const such = [examples].flat().filter((item) => item !== undefined);
  return [
    description,
    contentGuidance,
    // A named format is the type, and a shape that has words needs no example.
    format === undefined || isNamed ? '' : named('format', format),
    such.length && !isNamed && !patternWords(pattern) ? named('examples', such) : '',
    ...Object.keys(meaningNames).map((key) =>
      definition[key] === undefined ? '' : meaningWords(key, definition[key])
    ),
  ]
    .filter((words): words is string => typeof words === 'string' && words.trim() !== '')
    .map((words): PlaceRule => ({ level: 'meaning', words }));
}

/** Whether a place takes more than the schema names. */
const openness = (mode: SchemaMode): PlaceRule => ({
  level: ruleLevel(mode),
  key: 'mode',
  words: otherFieldWords[mode],
});

/** The part of a place that one rule comes from. */
function sourceOf(
  { kind, name, definition }: SchemaFieldRow,
  key: string | undefined,
  warn?: boolean
): SchemaDefinition | undefined {
  if (key === 'required') return kind === 'node' ? { required: true } : { requiredSlots: [name] };
  if (key === 'expected')
    return { warn: kind === 'node' ? { required: true } : { requiredSlots: [name] } };
  const held = warn ? schemaRecord(definition.warn) : definition;
  const keys = key === 'type' ? ['type', 'format'] : key ? [key] : [];
  const found = Object.fromEntries(
    keys.filter((item) => held[item] !== undefined).map((item) => [item, held[item]])
  );
  if (!Object.keys(found).length) return;
  return warn ? { warn: found } : found;
}

/** A section can be one value instead of a group of fields. Its rules are those of a field. */
export function valueRow(row: SchemaFieldRow): SchemaFieldRow {
  const { value, description } = row.definition;
  if (row.kind !== 'node' || value === undefined) return row;
  return { ...row, kind: 'slot', definition: { description, ...schemaRecord(value) } };
}

/** The type and the limits of a value, one for each tag. That it is not empty waits in the card. */
function valueWords({ kind, definition }: Pick<SchemaFieldRow, 'kind' | 'definition'>): string[] {
  const { pattern, minLength, ...rules } = definition;
  return [
    typeWords({ kind, definition }),
    ...ruleWords({ definition: minLength === 1 ? rules : { ...rules, minLength } }),
    ...(pattern === undefined ? [] : [patternRule(pattern)]),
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
    return [`${around}${name}: ${words.join('; ')}`, ...partLines(part, `${around}${name} › `)];
  });
}

/** Every rule of one section or field, then what it means. */
export function placeRules(place: SchemaFieldRow, mode: SchemaMode): PlaceRule[] {
  const row = valueRow(place);
  const held = ruleLevel(mode);
  if (row.kind === 'node')
    return [
      {
        level: held,
        words: typeWords(row),
        ...(row.definition.repeated === true && {
          key: 'repeated',
          source: sourceOf(row, 'repeated'),
        }),
      },
      row.expected
        ? {
            level: 'warn',
            words: 'Expected',
            key: 'expected',
            source: sourceOf(row, 'expected'),
          }
        : row.required
          ? { level: held, words: 'Required', key: 'required', source: sourceOf(row, 'required') }
          : { level: held, words: 'Optional' },
      { ...openness(mode), source: sourceOf(row, 'mode') },
      ...meaning(row.definition),
    ];
  return [
    ...ruleLines(row).map(
      ({ key, words, exact, warn }, line): PlaceRule => ({
        level: warn ? 'warn' : held,
        key,
        source: sourceOf(row, key, key !== 'expected' && warn),
        words,
        line,
        exact,
      })
    ),
    ...partLines(row.definition).map((words): PlaceRule => ({ level: held, key: 'items', words })),
    ...meaning(row.definition),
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
      // Anything else is a written guideline.
      level: isCondition(rule)
        ? rule.level === 'warn'
          ? 'warn'
          : 'error'
        : rule.kind === 'required_relation'
          ? 'error'
          : 'meaning',
      key: sharedRuleDoc(rule, definition),
      source: rule,
      words: ruleSummary(rule, definition),
    }));
}

/** What the whole schema asks, before a person opens a place. */
export function wholeRules(definition: SchemaDefinition, rows: SchemaFieldRow[]): PlaceRule[] {
  const mode = schemaMode(definition);
  return [
    ...rows
      .filter((row) => row.parentPath === null && (row.required || row.expected))
      .map(
        ({ name, expected }): PlaceRule => ({
          level: expected ? 'warn' : ruleLevel(mode),
          key: expected ? 'expected' : 'required',
          words: expected ? `Expected: ${name}` : `Required: ${name}`,
        })
      ),
    openness(mode),
    ...(typeof definition.description === 'string' && definition.description.trim()
      ? [{ level: 'meaning' as const, words: definition.description }]
      : []),
  ];
}

/** The rules that fit in a row. The others wait in the opened card. */
const SHOWN = 3;

export function rowTags(row: SchemaFieldRow, mode: SchemaMode = 'guided') {
  const { kind, definition, required, expected } = valueRow(row);
  const level = ruleLevel(mode);
  const rules: PlaceRule[] = [
    ...valueWords({ kind, definition }).map((words) => ({ level, words })),
    ...warnWords({ definition }).map((words) => ({ level: 'warn' as const, words })),
  ];
  // Whether a value has to be there is always in the row.
  const need: PlaceRule[] = required
    ? [{ level, words: 'Required' }]
    : expected
      ? [{ level: 'warn', words: 'Expected' }]
      : [];
  const room = SHOWN - need.length;
  return {
    tags: [...rules.slice(0, room), ...need],
    hidden: [...rules.slice(room).map(({ words }) => words), ...partLines(definition)],
    about:
      typeof definition.description === 'string' && definition.description.trim()
        ? definition.description
        : undefined,
  };
}
