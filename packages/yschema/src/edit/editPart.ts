import { schemaFormat } from '../p0/formats';
import type { SchemaMode } from '../p0/types';
import { type Definition, type PartKind, type RuleLevel, record, withKey } from './parts';
import { refuse } from './refuse';

interface PartRule {
  kinds: PartKind[];
  /** The types that the rule can check. Without them, every type. */
  types?: string[];
  /** It can be a warning, and then it stands under `warn`. */
  warns?: boolean;
}
const text = ['string'];
const numbers = ['number', 'integer'];
const sized = ['string', 'array'];

/** Every rule that stands on one section or field. Rules between fields are in `editRule`. */
export const partRules: Record<string, PartRule> = {
  required: { kinds: ['node', 'slot'], warns: true },
  enum: { kinds: ['slot'], types: [...text, ...numbers], warns: true },
  const: { kinds: ['slot'], warns: true },
  minimum: { kinds: ['slot'], types: numbers, warns: true },
  maximum: { kinds: ['slot'], types: numbers, warns: true },
  minLength: { kinds: ['slot'], types: sized, warns: true },
  maxLength: { kinds: ['slot'], types: sized, warns: true },
  maxWords: { kinds: ['slot'], types: text, warns: true },
  pattern: { kinds: ['slot'], types: text, warns: true },
  itemKey: { kinds: ['slot'], types: ['array'] },
  provenanceRequired: { kinds: ['slot'] },
  repeated: { kinds: ['node'] },
};

/** What a section or field means, and hints for AI. Nothing checks them. */
export const partDetails = [
  'description',
  'contentGuidance',
  'contentKind',
  'examples',
  'synonyms',
  'mentioned',
  'choices',
  'gapQuestion',
  'default',
  'format',
  'yopsHint',
];

/** One change of one section or field. */
export type PartAction =
  /** A type such as `string`, or a type with a checked format such as `string:date`. */
  | { action: 'set_type'; type: string }
  /** Adds the rule, or gives it another value. */
  | { action: 'set_rule'; rule: string; value: unknown; level?: RuleLevel }
  /** Without a level, the rule goes from both. */
  | { action: 'remove_rule'; rule: string; level?: RuleLevel }
  | { action: 'set_level'; rule: string; level: RuleLevel }
  | { action: 'add_value'; rule: string; value: unknown; level?: RuleLevel }
  | { action: 'remove_value'; rule: string; value: unknown; level?: RuleLevel }
  | { action: 'set_detail'; detail: string; value: unknown }
  /** Whether a section takes fields that the schema does not name. Without a mode, as around it. */
  | { action: 'set_other_fields'; mode?: SchemaMode }
  /** Several changes at once. What `definition` names changes, what `unset` names goes. */
  | { action: 'change_part'; definition: Definition; unset?: string[] };

const ruleActions = ['set_rule', 'remove_rule', 'set_level', 'add_value', 'remove_value'];

const fits = ({ types }: PartRule, type: unknown) =>
  !types || typeof type !== 'string' || types.includes(type);

/** The rules that this section or field can have, in the order of the guide. */
export const rulesFor = (kind: PartKind, { type }: Definition): string[] =>
  Object.keys(partRules).filter(
    (rule) => partRules[rule].kinds.includes(kind) && fits(partRules[rule], type)
  );

export const canWarn = (rule: string) =>
  Object.hasOwn(partRules, rule) && partRules[rule].warns === true;

/** The value of a rule at one level. */
export const ruleValue = (definition: Definition, rule: string, level: RuleLevel = 'error') =>
  (level === 'warn' ? record(definition.warn) : definition)[rule];

function write(definition: Definition, rule: string, value: unknown, level: RuleLevel) {
  if (level === 'error') return withKey(definition, rule, value);
  const warn = withKey(record(definition.warn), rule, value);
  return withKey(definition, 'warn', Object.keys(warn).length ? warn : undefined);
}

function known(kind: PartKind, rule: string, level: RuleLevel = 'error'): PartRule {
  const found = Object.hasOwn(partRules, rule) ? partRules[rule] : undefined;
  if (!found) refuse(`There is no rule with the name ${rule}.`);
  if (!found.kinds.includes(kind))
    refuse(`The rule ${rule} is only for ${kind === 'node' ? 'fields' : 'sections'}.`);
  if (level === 'warn' && !found.warns) refuse(`The rule ${rule} is always an error.`);
  return found;
}

/** The same values, whatever the order of their keys. */
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** A section keeps the fields and sections that a change does not name. */
function merged(before: Definition, patch: Definition): Definition {
  const next = { ...before, ...patch };
  for (const key of ['slots', 'children'] as const) {
    if (!patch[key] || typeof patch[key] !== 'object') continue;
    const held = record(before[key]);
    next[key] = { ...held };
    for (const [name, part] of Object.entries(record(patch[key])))
      record(next[key])[name] = merged(record(held[name]), record(part));
  }
  return next;
}

/** One change of a section or field on its own. `required` of a field stands in its section, so
 * only `editSchema` can change it. */
export function changePart(kind: PartKind, definition: Definition, change: PartAction): Definition {
  if (change.action === 'set_type') {
    if (kind === 'node') refuse('A section has no type.');
    const { type: _type, format, ...rest } = definition;
    const [type, named] = change.type.split(':');
    if (named !== undefined && !schemaFormat(named)) refuse(`There is no type ${change.type}.`);
    // A format that is only a written hint stays.
    const kept = named ?? (schemaFormat(format) ? undefined : format);
    return {
      ...rest,
      ...(type ? { type } : {}),
      ...(kept === undefined ? {} : { format: kept }),
    };
  }
  if (change.action === 'set_detail') {
    if (!partDetails.includes(change.detail)) refuse(`There is no detail ${change.detail}.`);
    return withKey(definition, change.detail, change.value);
  }
  if (change.action === 'set_other_fields') {
    if (kind === 'slot') refuse('Only a section can take other fields.');
    return withOtherFields(definition, change.mode);
  }
  if (change.action === 'change_part') {
    const next = merged(definition, change.definition);
    for (const key of change.unset ?? []) delete next[key];
    return next;
  }
  // An AI can send anything, and an unknown action must not change a value.
  if (!ruleActions.includes(change.action)) refuse(`There is no action ${change.action} here.`);
  const { rule } = change;
  if (rule === 'required' && kind === 'slot') refuse('A section keeps which fields are required.');
  const rules = known(kind, rule, change.level);
  if (change.action === 'remove_rule') {
    const without =
      change.level === 'warn' ? definition : write(definition, rule, undefined, 'error');
    return change.level === 'error' ? without : write(without, rule, undefined, 'warn');
  }
  if (change.action === 'set_level') {
    const from = change.level === 'warn' ? 'error' : 'warn';
    const value = ruleValue(definition, rule, from);
    if (value === undefined) {
      if (ruleValue(definition, rule, change.level) === undefined)
        refuse(`There is no rule ${rule} here.`);
      return definition;
    }
    if (rule !== 'required' && ruleValue(definition, rule, change.level) !== undefined)
      refuse(`The rule ${rule} is here as an error and as a warning. Remove one of them first.`);
    return write(write(definition, rule, undefined, from), rule, value, change.level);
  }
  const level = change.level ?? 'error';
  const before = ruleValue(definition, rule, level);
  const set = (value: unknown) => {
    if (value !== undefined && before === undefined && !fits(rules, definition.type))
      refuse(`The rule ${rule} does not fit the type ${definition.type}.`);
    const next = write(definition, rule, value, level);
    // Something cannot be required twice.
    return rule === 'required' && value !== undefined
      ? write(next, rule, undefined, level === 'warn' ? 'error' : 'warn')
      : next;
  };
  if (change.action === 'set_rule') return set(change.value);
  if (rule !== 'enum') refuse(`The rule ${rule} has one value. Use set_rule.`);
  const values = Array.isArray(before) ? before : [];
  const held = values.some((value) => same(value, change.value));
  if (change.action === 'add_value') return held ? definition : set([...values, change.value]);
  if (!held) refuse(`${JSON.stringify(change.value)} is not one of the values.`);
  const rest = values.filter((value) => !same(value, change.value));
  const next = set(rest.length ? rest : undefined);
  // The meaning of a value goes with it.
  const { [String(change.value)]: _meaning, ...choices } = record(next.choices);
  return next.choices === undefined || level === 'warn'
    ? next
    : withKey(next, 'choices', Object.keys(choices).length ? choices : undefined);
}

/** The same schema or section with another choice for the fields that it does not name. */
export function withOtherFields(definition: Definition, mode?: SchemaMode): Definition {
  const { mode: _mode, strict: _strict, ...rest } = definition;
  return mode ? { ...rest, mode } : rest;
}
