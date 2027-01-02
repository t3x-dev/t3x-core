import { schemaFormat } from '../p0/formats';
import type { RuleFunction } from '../rules/types';
import { type Definition, type RuleLevel, record, type SchemaPart } from './parts';
import { refuse } from './refuse';

export type RuleFunctions = Record<string, RuleFunction>;

const text = (value: unknown) => (typeof value === 'string' ? value : '');
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
/** A place without the `*` of an entry, as the list of parts writes it. */
export const plainPlace = (place: unknown) =>
  text(place)
    .split('/')
    .filter((name) => name && name !== '*')
    .join('/');

/** A rule that reads two or more fields. */
export const isCondition = ({ kind }: Definition) => kind === 'condition' || kind === 'needed_when';

/** The rules between fields, and the written guidelines. */
export const sharedRules = (schema: Definition): Definition[] => list(schema.rules).map(record);

/** The own functions of a schema, by name. */
export const ownFunctions = (schema: Definition) => record(schema.functions) as RuleFunctions;

/** Every place that a rule reads, written as in the list of parts. */
export function conditionPlaces(rule: Definition): string[] {
  if (!isCondition(rule)) return [];
  const at = plainPlace(rule.at);
  const fields =
    rule.kind === 'needed_when'
      ? [rule.field, rule.when]
      : // The third name of `points_to` is a part of the items, not a place.
        list(rule.fields).slice(0, rule.check === 'points_to' ? 2 : undefined);
  return fields
    .map(text)
    .filter(Boolean)
    .map((field) =>
      field.startsWith('/') ? plainPlace(field) : [at, plainPlace(field)].filter(Boolean).join('/')
    );
}

export interface FieldChoice {
  /** How a rule writes the place. */
  value: string;
  label: string;
  row: SchemaPart;
}

/** The sections that a rule can stand in. An entry of a repeated section has its own. */
export function conditionSections(parts: readonly SchemaPart[]): FieldChoice[] {
  return parts
    .filter(
      (part) =>
        part.kind === 'node' &&
        parts.some(({ kind, parentPath }) => kind === 'slot' && parentPath === part.path)
    )
    .map((row) => ({
      row,
      value: row.definition.repeated === true ? `${row.semanticPath}/*` : row.semanticPath,
      label: row.definition.repeated === true ? `Each of ${row.semanticPath}` : row.semanticPath,
    }));
}

/** The fields that a rule can name: those of its section, then the other places. */
export function conditionFields(
  parts: readonly SchemaPart[],
  at: unknown
): { inside: FieldChoice[]; elsewhere: FieldChoice[]; lists: FieldChoice[] } {
  const section = plainPlace(at);
  const owner = parts.find(({ kind, semanticPath }) => kind === 'node' && semanticPath === section);
  const many = new Set(
    parts
      .filter(({ definition, kind }) => kind === 'node' && definition.repeated)
      .map(({ path }) => path)
  );
  const inside: FieldChoice[] = [];
  const elsewhere: FieldChoice[] = [];
  const lists: FieldChoice[] = [];
  for (const row of parts) {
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
export const itemNames = (definition: Definition) =>
  Object.keys(record(record(definition.items).properties));

/** The fields of `points_to`. In a list of groups, the name of each item is what counts. */
export function pointsTo(field: string, target?: FieldChoice): string[] {
  if (!target) return [field];
  const key = text(target.row.definition.itemKey) || itemNames(target.row.definition)[0];
  return [field, target.value, ...(key ? [key] : [])];
}

/** A free id for the next rule. */
export function nextRuleId(rules: readonly Definition[]) {
  const ids = new Set(rules.map((rule) => rule.id));
  let id = 'new_rule';
  for (let n = 2; ids.has(id); n++) id = `new_rule_${n}`;
  return id;
}

/** A rule between two fields that already fits the schema, for somebody to change. */
export function firstCondition(parts: readonly SchemaPart[]): Definition | undefined {
  for (const { value: at } of conditionSections(parts)) {
    const [first, second] = conditionFields(parts, at).inside;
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

/** The rules between fields, by their names in the guide. */
export const betweenRules = ['compare', 'needed_when', 'points_to', 'own_function'] as const;
export type BetweenRule = (typeof betweenRules)[number];

/** Dates come in an order, numbers have a size, and any two values can be the same. */
function comparison({ definition: { type, format } }: SchemaPart) {
  if (type === 'number' || type === 'integer') return 'at_least';
  return type === 'string' && schemaFormat(format)?.category === 'datetime'
    ? 'on_or_after'
    : 'same_as';
}

/** A rule between this field and others that already fits the schema, for somebody to change.
 * Otherwise the reason why it cannot be added yet. */
export function newBetweenRule(
  kind: BetweenRule,
  part: SchemaPart,
  parts: readonly SchemaPart[],
  schema: Definition
): Definition | string {
  const section = conditionSections(parts).find((item) => item.row.path === part.parentPath);
  if (!section) return 'The field has to stand in a section.';
  const at = section.value;
  const { inside, lists } = conditionFields(parts, at);
  const others = inside.filter(({ value }) => value !== part.name);
  const id = nextRuleId(sharedRules(schema));
  const condition = (check: string, fields: string[]) => ({
    id,
    kind: 'condition',
    at,
    check,
    fields,
  });
  if (kind === 'points_to') {
    const target = lists.find(({ value }) => value !== part.name);
    return target
      ? condition('points_to', pointsTo(part.name, target))
      : 'The schema needs a list or a repeated section to point to.';
  }
  if (kind === 'own_function') {
    const [own] = Object.entries(ownFunctions(schema));
    if (!own) return 'Write the function in the Rules tab first.';
    const [name, { takes }] = own;
    const fields = [part.name, ...others.map(({ value }) => value)].slice(0, takes.length);
    return fields.length === takes.length
      ? condition(name, fields)
      : `The function needs ${takes.length} fields in this section.`;
  }
  const alike = ({ row }: FieldChoice) =>
    row.definition.type === part.definition.type &&
    row.definition.format === part.definition.format;
  const other =
    others.find(kind === 'compare' ? alike : (item) => Array.isArray(item.row.definition.enum)) ??
    (kind === 'compare' ? undefined : others[0]);
  if (!other)
    return kind === 'compare'
      ? 'The section needs another field of the same type.'
      : 'The section needs another field.';
  if (kind === 'compare') return condition(comparison(part), [part.name, other.value]);
  const [first] = list(other.row.definition.enum);
  return {
    id,
    kind: 'needed_when',
    at,
    field: part.name,
    when: other.value,
    ...(first === undefined ? {} : { is: [first] }),
  };
}

/** One change of one rule between fields. */
export type RuleAction =
  | { action: 'set_level'; level: RuleLevel }
  /** Another question, such as `same_as`, `needed_when` or an own function. Fields that still make
   * sense stay. */
  | { action: 'set_check'; check: string }
  | { action: 'set_section'; section: string }
  /** The field at a position. In `needed_when`, 0 is the field and 1 is what it depends on. */
  | { action: 'set_field'; position: number; field: string }
  /** The values that make a field needed. */
  | { action: 'set_values'; values: unknown[] }
  | { action: 'add_value'; value: unknown }
  | { action: 'remove_value'; value: unknown };

const fieldNames = (rule: Definition) =>
  rule.kind === 'needed_when' ? [text(rule.field), text(rule.when)] : list(rule.fields).map(text);

/** One change of a rule on its own. With the parts of the schema it also picks fields that fit. */
export function changeRule(
  rule: Definition,
  change: RuleAction,
  { parts, functions = {} }: { parts?: readonly SchemaPart[]; functions?: RuleFunctions } = {}
): Definition {
  const result = (next: Definition) =>
    Object.fromEntries(Object.entries(next).filter(([, value]) => value !== undefined));
  if (change.action === 'set_level')
    return result({ ...rule, level: change.level === 'warn' ? 'warn' : undefined });
  const needed = rule.kind === 'needed_when';
  const isOwn = (check: string) => Object.hasOwn(functions, check);
  const check = needed ? 'needed_when' : text(rule.check);
  const names = fieldNames(rule);
  /** A new question keeps only the name, the place, the level and the words of the rule. */
  function ask(check: string, [first = '', second = '', ...more]: string[], at = rule.at) {
    const { id, level, description } = rule;
    const base = { id, at: at || undefined, level, description };
    return result(
      check === 'needed_when'
        ? { ...base, kind: check, field: first, when: second }
        : { ...base, kind: 'condition', check, fields: [first, second, ...more] }
    );
  }
  const choices = (at: unknown) => (parts ? conditionFields(parts, at) : undefined);
  if (change.action === 'set_check') {
    const next = change.check;
    const fields = choices(rule.at);
    const taken = isOwn(next) ? functions[next].takes.length : 2;
    const kept = names.filter((name) => !needed || name);
    if (next === 'points_to') return ask(next, pointsTo(kept[0] ?? '', fields?.lists[0]));
    const free = (fields?.inside ?? []).map(({ value }) => value);
    const filled = [...kept.slice(0, taken), ...free.filter((name) => !kept.includes(name))];
    if (isOwn(next))
      return result({
        ...rule,
        kind: 'condition',
        check: next,
        fields: Array.from({ length: taken }, (_, index) => filled[index] ?? ''),
        field: undefined,
        when: undefined,
        is: undefined,
      });
    const inSection = filled.filter((name) => !name.startsWith('/'));
    return ask(next, (next === 'needed_when' ? inSection : filled).slice(0, 2));
  }
  if (change.action === 'set_section') {
    const local = (choices(change.section)?.inside ?? []).map(({ value }) => value);
    // Fields of the old section mean nothing in the new one.
    const next = names.map((name, index) =>
      name.startsWith('/') || index > 1
        ? name
        : (local[check === 'on_or_after' ? 1 - index : index] ?? '')
    );
    return isOwn(check)
      ? result({ ...rule, at: change.section, fields: next })
      : ask(check, next, change.section);
  }
  if (change.action === 'set_field') {
    const { position, field } = change;
    if (needed)
      return result({
        ...rule,
        [position ? 'when' : 'field']: field,
        // The values belong to the field that stood here before.
        ...(position && { is: undefined }),
      });
    if (check === 'points_to' && position === 1)
      return ask(
        check,
        pointsTo(
          names[0] ?? '',
          choices(rule.at)?.lists.find(({ value }) => value === field) ?? undefined
        )
      );
    return result({ ...rule, fields: names.map((name, i) => (i === position ? field : name)) });
  }
  // An AI can send anything, and an unknown action must not change a value.
  if (!['set_values', 'add_value', 'remove_value'].includes(change.action))
    refuse(`There is no action ${change.action} for a rule between fields.`);
  if (!needed) refuse('Only the rule needed_when has values.');
  const values = list(rule.is);
  const held = (value: unknown) => values.some((item) => item === value);
  if (change.action === 'remove_value' && !held(change.value))
    refuse(`${JSON.stringify(change.value)} is not one of the values.`);
  const next =
    change.action === 'set_values'
      ? change.values
      : change.action === 'remove_value'
        ? values.filter((item) => item !== change.value)
        : held(change.value)
          ? values
          : [...values, change.value];
  return result({ ...rule, is: next.length ? next : undefined });
}
