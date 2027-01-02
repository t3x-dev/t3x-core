import { SchemaJsonValueSchema } from '@t3x-dev/api-client';
import type { YValue } from '@t3x-dev/yops';
import { canonicalJson } from '@t3x-dev/yops/canonical';
import { fieldFormat } from './fieldTypes';
import { testSchemaFieldValue } from './fieldValidation';
import { fieldSummary, needWords, ruleWords, typeWords } from './fieldWords';
import { patternWords, shapeWords } from './patternWords';
import type { SchemaDefinition, SchemaFieldRow } from './schemaFieldEditing';
import { schemaRecord } from './schemaFieldEditing';

export interface RuleLine {
  words: string;
  /** The exact pattern, for the person who needs it. */
  exact?: string;
  /** A value is there, so this holds. */
  given?: boolean;
  /** The part of the definition that this line speaks for. */
  rule?: SchemaDefinition;
  /** A broken rule of this kind only warns. */
  warn?: boolean;
}

const limits = ['const', 'enum', ['minimum', 'maximum'], ['minLength', 'maxLength'], 'maxWords'];

/** The limits on a value, one line for each. */
function limitLines(definition: SchemaDefinition): RuleLine[] {
  const { type } = definition;
  const lines: RuleLine[] = [];
  for (const keys of limits.map((key) => [key].flat())) {
    const rule = Object.fromEntries(
      keys.filter((key) => definition[key] !== undefined).map((key) => [key, definition[key]])
    );
    if (!Object.keys(rule).length) continue;
    lines.push({
      words:
        rule.minLength === 1 && rule.maxLength === undefined
          ? 'Not empty'
          : ruleWords({ definition: { ...rule, type } }).join(', '),
      rule: { ...rule, type },
    });
  }
  if (typeof definition.pattern === 'string') {
    const shape = patternWords(definition.pattern);
    lines.push({
      words: shape ? shapeWords(shape) : 'Matches the pattern',
      exact: shape ? undefined : definition.pattern,
      rule: { type, pattern: definition.pattern },
    });
  }
  return lines;
}

/** One line for each thing a value has to be. */
export function ruleLines(row: SchemaFieldRow): RuleLine[] {
  const { definition } = row;
  const { type } = definition;
  const lines: RuleLine[] = [
    {
      words: typeWords(row),
      rule:
        type === undefined
          ? undefined
          : fieldFormat(definition)
            ? { type, format: definition.format }
            : { type },
    },
    {
      words: row.expected ? 'Expected' : needWords(row),
      given: true,
      ...(row.expected && { warn: true }),
    },
  ];
  const warned: SchemaDefinition = { type, ...schemaRecord(definition.warn) };
  const named = fieldFormat(warned);
  if (named) lines.push({ words: named.label, rule: { type, format: warned.format }, warn: true });
  lines.push(
    ...limitLines(definition),
    ...limitLines(warned).map((line) => ({ ...line, warn: true }))
  );
  if (definition.items !== undefined) {
    const {
      properties: _parts,
      requiredProperties: _needed,
      ...item
    } = schemaRecord(definition.items);
    lines.push({
      words: `Each item: ${fieldSummary({ kind: 'slot', definition: item })
        .replace('At least 1 character', 'not empty')
        .replaceAll(' · ', ', ')}`,
      rule: { type, items: definition.items },
    });
  }
  if (definition.itemKey !== undefined)
    lines.push({
      words: `Each ${definition.itemKey} only once`,
      rule: { type, items: definition.items, itemKey: definition.itemKey },
    });
  if (definition.provenanceRequired === true) lines.push({ words: 'Needs a source' });
  return lines;
}

function parsed(text: string): YValue | undefined {
  try {
    return SchemaJsonValueSchema.parse(JSON.parse(text)) as YValue;
  } catch {
    return;
  }
}

/** What a person typed, as the kind of value the field holds. Text that is no such value stays text. */
export function typedValue(definition: SchemaDefinition, text: string): YValue {
  const { type, items } = definition;
  if (type === 'string') return text;
  if (type === 'number' || type === 'integer')
    return text.trim() && Number.isFinite(Number(text)) ? Number(text) : text;
  const value = parsed(text);
  if (type === 'array') {
    if (Array.isArray(value)) return value;
    // The comma that waits for the next item is not an item.
    const parts = text.replace(/,\s*$/, '').split(',');
    return parts.map((item) => typedValue(schemaRecord(items), item.trim()));
  }
  if (type !== undefined) return value === undefined ? text : value;
  // Without a type, only a listed value says that a number or yes or no is meant.
  const [meant = text] = [definition.const, definition.enum]
    .flat()
    .filter((item) => item !== undefined && typeof item !== 'string')
    .filter((item) => canonicalJson(item as YValue) === text.trim());
  return meant as YValue;
}

const check = (row: Pick<SchemaFieldRow, 'definition' | 'required' | 'name'>, value: YValue) => {
  try {
    return testSchemaFieldValue(row.definition, row.required, row.name, value);
  } catch {
    // A rule that is still being written cannot be checked.
    return;
  }
};

/** Holds a value against each rule. Undefined says that a rule cannot be checked here. */
export function tryValue(row: SchemaFieldRow, value: YValue) {
  const lines = ruleLines(row);
  const results = lines.map(({ given, rule }) =>
    given ? true : rule && check({ ...row, definition: rule }, value)?.passed
  );
  // Without the right kind of value, the other rules say nothing.
  if (results[0] === false) results.fill(undefined, 1);
  const whole = check(row, value);
  const warned = lines.filter(({ warn }, index) => warn && results[index] === false);
  return {
    fits: whole?.passed,
    /** It fits, and it breaks a rule that only warns. */
    warns: whole?.passed === true && warned.length > 0,
    results,
    /** Why it does not fit, when no line says so. */
    reason:
      lines.some(({ warn }, index) => !warn && results[index] === false) || whole?.passed
        ? undefined
        : whole?.issues[0]?.message,
  };
}

/** A value that passes can still need a source, which only a commit can show. */
export const fitsWords = ({ definition }: Pick<SchemaFieldRow, 'definition'>) =>
  definition.provenanceRequired === true ? 'Fits, with a source' : 'Fits';

/** Whether a value passes every rule of its field. Undefined without a value or a field. */
export function valueFits(row: SchemaFieldRow, value: unknown): boolean | undefined {
  if (value === undefined || row.kind !== 'slot') return;
  return check(row, value as YValue)?.passed;
}

/** Whether a value that passes breaks a rule that only warns. */
export const valueWarns = (row: SchemaFieldRow, value: unknown): boolean =>
  value !== undefined && row.kind === 'slot' && tryValue(row, value as YValue).warns;
