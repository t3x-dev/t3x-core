import type { SchemaMode } from '@t3x-dev/yschema';
import { isCondition } from './conditionRules';
import { fieldFormat } from './fieldTypes';
import { meaningWords, typeWords } from './fieldWords';
import { patternWords } from './patternWords';
import { type RuleRow, ruleName, ruleRows } from './ruleFrame';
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
  /** The rule in the guide. Without it, the words are all there is. */
  key?: string;
  name?: string;
  /** What the rule holds, for the card that opens. */
  rows?: RuleRow[];
  /** The part of the schema where it is written. */
  held?: SchemaDefinition;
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

/** The name of a rule and what it holds. */
const framed = (key: string, held: SchemaDefinition = {}) => ({
  key,
  name: ruleName(key, held),
  rows: ruleRows(key, held),
  held,
});

/** Whether a place takes more than the schema names. */
const openness = (mode: SchemaMode): PlaceRule => ({
  level: ruleLevel(mode),
  words: otherFieldWords[mode],
  ...framed('mode', { mode }),
});

/** A section can be one value instead of a group of fields. Its rules are those of a field. */
export function valueRow(row: SchemaFieldRow): SchemaFieldRow {
  const { value, description } = row.definition;
  if (row.kind !== 'node' || value === undefined) return row;
  return { ...row, kind: 'slot', definition: { description, ...schemaRecord(value) } };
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
        ...(row.definition.repeated === true && framed('repeated')),
      },
      row.expected
        ? {
            level: 'warn',
            words: 'Expected',
            ...framed('expected'),
          }
        : row.required
          ? { level: held, words: 'Required', ...framed('required') }
          : { level: held, words: 'Optional' },
      openness(mode),
      ...meaning(row.definition),
    ];
  return [
    ...ruleLines(row).map(
      ({ key, words, warn }, line): PlaceRule => ({
        level: warn ? 'warn' : held,
        words,
        line,
        ...(key &&
          framed(
            key,
            warn && key !== 'expected'
              ? { type: row.definition.type, ...schemaRecord(row.definition.warn) }
              : row.definition
          )),
      })
    ),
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
    .map((rule): PlaceRule => {
      const key = sharedRuleDoc(rule, definition);
      return {
        // Anything else is a written guideline.
        level: isCondition(rule)
          ? rule.level === 'warn'
            ? 'warn'
            : 'error'
          : rule.kind === 'required_relation'
            ? 'error'
            : 'meaning',
        words: ruleSummary(rule, definition),
        ...(key && framed(key, rule)),
      };
    });
}

/** What the whole schema asks, before a person opens a place. */
export function wholeRules(definition: SchemaDefinition, rows: SchemaFieldRow[]): PlaceRule[] {
  const mode = schemaMode(definition);
  const sections = rows.filter(({ parentPath }) => parentPath === null);
  const needed = (key: 'required' | 'expected', level: RuleLevel): PlaceRule[] => {
    const names = sections.filter((row) => row[key]).map(({ name }) => name);
    if (!names.length) return [];
    const rule = framed(key);
    return [
      {
        ...rule,
        level,
        words: `${rule.name}: ${names.join(', ')}`,
        rows: [{ parts: names.map((text) => ({ text })) }],
      },
    ];
  };
  return [
    ...needed('required', ruleLevel(mode)),
    ...needed('expected', 'warn'),
    openness(mode),
    ...(typeof definition.description === 'string' && definition.description.trim()
      ? [{ level: 'meaning' as const, words: definition.description }]
      : []),
  ];
}

/** The rules that fit in a row. The others wait in the opened card. */
const SHOWN = 3;

/** The row names each rule. What a rule holds waits in the card, except for the type. */
export function rowTags(row: SchemaFieldRow, mode: SchemaMode = 'guided') {
  const { definition } = row;
  const held = placeRules(row, mode).filter(
    ({ key, level, held: rule }) =>
      key !== 'mode' &&
      // A list says that it has items, and that a text is not empty waits in the card.
      key !== 'items' &&
      !(key === 'minLength' && level !== 'warn' && rule?.minLength === 1) &&
      level !== 'meaning'
  );
  const tags = held
    .filter(({ key, words }) => key || words !== 'Optional')
    .map(({ key, level, name, words }) => ({
      level,
      words: key === 'type' ? words : (name ?? words),
    }));
  // Whether a value has to be there is always in the row.
  const isNeed = ({ words }: { words: string }) => words === 'Required' || words === 'Expected';
  const need = tags.filter(isNeed);
  const rules = tags.filter((tag) => !isNeed(tag));
  const room = SHOWN - need.length;
  return {
    tags: [...rules.slice(0, room), ...need],
    hidden: rules.slice(room).map(({ words }) => words),
    about:
      typeof definition.description === 'string' && definition.description.trim()
        ? definition.description
        : undefined,
  };
}
