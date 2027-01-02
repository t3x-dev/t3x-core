import type { YValue } from '@t3x-dev/yops';
import type { RuleFunction } from '@t3x-dev/yschema';
import { RULE_COMPARISONS } from '@t3x-dev/yschema/conditions';
import { plainPlace } from '@t3x-dev/yschema/edit';
import type { SchemaDefinition } from './schemaFieldEditing';

/** What a condition can ask of two fields, in the words that stand between them. */
export const conditionWords: Record<string, string> = {
  ...Object.fromEntries(Object.entries(RULE_COMPARISONS).map(([name, { says }]) => [name, says])),
  same_as: 'must be the same as',
  points_to: 'must name one of',
  needed_when: 'is needed when',
};

const text = (value: unknown) => (typeof value === 'string' ? value : '');
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const said = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value));
const either = (values: string[]) =>
  values.length < 2 ? (values[0] ?? '') : `${values.slice(0, -1).join(', ')} or ${values.at(-1)}`;
/** The condition as one sentence. An own function brings its own. */
export function conditionSentence(
  rule: SchemaDefinition,
  functions: Record<string, RuleFunction> = {}
): string {
  const name = (value: unknown) => plainPlace(value) || '…';
  if (rule.kind === 'needed_when') {
    const values = list(rule.is).map(said);
    return `${name(rule.field)} is needed when ${name(rule.when)} ${
      values.length ? `is ${either(values)}` : 'is filled in'
    }`;
  }
  const check = text(rule.check);
  // A proposed rule brings its own function along.
  const own =
    (rule.function as RuleFunction | undefined) ??
    (Object.hasOwn(functions, check) ? functions[check] : undefined);
  if (own) return own.says;
  const [first, second] = list(rule.fields);
  return conditionWords[check]
    ? `${name(first)} ${conditionWords[check]} ${name(second)}`
    : `${check || 'A check'} for ${list(rule.fields).map(name).join(', ')}`;
}

/** The condition with its name, then what it reads: "Needed when: reference, if status is booked". */
export function conditionRule(
  rule: SchemaDefinition,
  functions: Record<string, RuleFunction> = {}
): string {
  const check = text(rule.check);
  const sentence = conditionSentence(rule, functions);
  if (rule.kind === 'needed_when')
    return `Needed when: ${sentence.replace(' is needed when ', ', if ')}`;
  if (rule.function !== undefined || Object.hasOwn(functions, check))
    return `Own function: ${sentence}`;
  if (check === 'points_to')
    return `Points to: ${sentence.replace(' must name one of ', ', one of ')}`;
  return conditionWords[check] ? `Compare: ${sentence.replace(' must be ', ' ')}` : sentence;
}

/** Where a condition is asked: once, or for every entry of a section. */
export function conditionScope({ at }: SchemaDefinition): string {
  const place = text(at);
  if (!place) return '';
  return place.endsWith('/*') ? `For each of ${plainPlace(place)}` : `In ${plainPlace(place)}`;
}

export const exampleWords = (values: readonly YValue[]) =>
  values
    .map((value) => (value === null ? 'nothing' : value === '' ? 'empty text' : said(value)))
    .join(', ');
