import type { YValue } from '@t3x-dev/yops';
import type { RuleFunction } from '@t3x-dev/yschema';
import { RULE_COMPARISONS } from '@t3x-dev/yschema/conditions';
import { type SchemaDefinition, type SchemaFieldRow, schemaRecord } from './schemaFieldEditing';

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
/** A place without the `*` of an entry, as the list of fields writes it. */
const plain = (place: string) =>
  place
    .split('/')
    .filter((name) => name && name !== '*')
    .join('/');

export const isCondition = ({ kind }: SchemaDefinition) =>
  kind === 'condition' || kind === 'needed_when';

/** The own functions of a schema, by name. */
export const ownFunctions = (definition: SchemaDefinition) =>
  schemaRecord(definition.functions) as Record<string, RuleFunction>;

/** The condition as one sentence. An own function brings its own. */
export function conditionSentence(
  rule: SchemaDefinition,
  functions: Record<string, RuleFunction> = {}
): string {
  const name = (value: unknown) => plain(text(value)) || '…';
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
  return place.endsWith('/*') ? `For each of ${plain(place)}` : `In ${plain(place)}`;
}

/** Every place that a condition reads, written as in the list of fields. */
export function conditionPlaces(rule: SchemaDefinition): string[] {
  if (!isCondition(rule)) return [];
  const at = plain(text(rule.at));
  const fields = (
    rule.kind === 'needed_when'
      ? [rule.field, rule.when]
      : list(rule.fields).slice(0, ownLimit(rule))
  ).map(text);
  return fields
    .filter(Boolean)
    .map((field) =>
      field.startsWith('/') ? plain(field) : [at, plain(field)].filter(Boolean).join('/')
    );
}
/** The third name of `points_to` is a part of the items, not a place. */
const ownLimit = ({ check }: SchemaDefinition) => (check === 'points_to' ? 2 : undefined);

export interface FieldChoice {
  /** How a rule writes the place. */
  value: string;
  label: string;
  row: SchemaFieldRow;
}

/** The sections that a condition can stand in. An entry of a repeated section has its own. */
export function conditionSections(rows: readonly SchemaFieldRow[]): FieldChoice[] {
  return rows
    .filter(
      (row) =>
        row.kind === 'node' &&
        rows.some(({ kind, parentPath }) => kind === 'slot' && parentPath === row.path)
    )
    .map((row) => ({
      row,
      value: row.definition.repeated === true ? `${row.semanticPath}/*` : row.semanticPath,
      label: row.definition.repeated === true ? `Each of ${row.semanticPath}` : row.semanticPath,
    }));
}

/** The fields that a condition can name: those of its section, then the other places. */
export function conditionFields(
  rows: readonly SchemaFieldRow[],
  at: unknown
): { inside: FieldChoice[]; elsewhere: FieldChoice[]; lists: FieldChoice[] } {
  const section = plain(text(at));
  const owner = rows.find(({ kind, semanticPath }) => kind === 'node' && semanticPath === section);
  const many = new Set(
    rows
      .filter(({ definition, kind }) => kind === 'node' && definition.repeated)
      .map(({ path }) => path)
  );
  const inside: FieldChoice[] = [];
  const elsewhere: FieldChoice[] = [];
  const lists: FieldChoice[] = [];
  for (const row of rows) {
    const own = row.kind === 'slot' && row.parentPath === (owner?.path ?? null);
    // A place inside many entries does not say which entry is meant.
    if (!own && row.parentPath && many.has(row.parentPath)) continue;
    const choice = {
      row,
      value: own ? row.name : `/${row.semanticPath}`,
      label: own ? row.name : row.semanticPath,
    };
    if (row.kind === 'slot') (own ? inside : elsewhere).push(choice);
    if (row.kind === 'slot' ? row.definition.type === 'array' : row.definition.repeated === true)
      lists.push(choice);
  }
  return { inside, elsewhere, lists };
}

/** The names inside each item of a list of groups. */
export const itemNames = (definition: SchemaDefinition) =>
  Object.keys(schemaRecord(schemaRecord(definition.items).properties));

/** The fields of `points_to`. In a list of groups, the name of each item is what counts. */
export function pointsTo(field: string, target?: FieldChoice): string[] {
  if (!target) return [field];
  const names = itemNames(target.row.definition);
  const key = text(target.row.definition.itemKey) || names[0];
  return [field, target.value, ...(key ? [key] : [])];
}

/** A new condition that already fits the schema, for a person to change. */
export function firstCondition(rows: readonly SchemaFieldRow[]): SchemaDefinition | undefined {
  for (const { value: at } of conditionSections(rows)) {
    const [first, second] = conditionFields(rows, at).inside;
    if (first && second)
      return { kind: 'condition', at, check: 'on_or_after', fields: [second.value, first.value] };
  }
  return undefined;
}

export const newFunction: RuleFunction = {
  says: 'Write the rule as one sentence.',
  takes: ['value'],
  check: { '!!': { var: 'value' } },
  examples: { fits: [['text']], breaks: [['']] },
};

export const exampleWords = (values: readonly YValue[]) =>
  values
    .map((value) => (value === null ? 'nothing' : value === '' ? 'empty text' : said(value)))
    .join(', ');
