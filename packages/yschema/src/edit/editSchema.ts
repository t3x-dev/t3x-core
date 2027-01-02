import { isSchemaKey } from '../p0/names';
import { normalizeYSchemaObject } from '../p0/normalize';
import type { SchemaMode, YSchemaRuleSchema } from '../p0/types';
import { movePartInRules } from '../rules/places';
import {
  changeRule,
  conditionPlaces,
  isCondition,
  nextRuleId,
  ownFunctions,
  type RuleAction,
  type RuleFunctions,
  sharedRules,
} from './between';
import { changePart, type PartAction, withOtherFields } from './editPart';
import {
  type Definition,
  type PartKind,
  type RuleLevel,
  record,
  type SchemaPart,
  schemaParts,
  withKey,
} from './parts';
import { Refusal, refuse } from './refuse';

/** A section or field, such as `trip/start`. The kind is only needed when both have that name. */
interface Place {
  at: string;
  kind?: PartKind;
}
/** A rule between fields, by its id or its position in the list. */
type Which = { id: string | number };

/** One change of a schema. This is the whole list: every page, tool and AI uses these. */
export type SchemaAction =
  | (Place & PartAction)
  | (Which & RuleAction)
  | {
      action: 'add_part';
      kind: PartKind;
      /** The section around it. Without one, it stands at the top. */
      in?: string;
      name?: string;
      definition?: Definition;
      /** Required as an error or as a warning. Without a level, it is optional. */
      required?: RuleLevel;
    }
  | (Place & { action: 'rename_part'; name: string })
  /** `to` is the section around its new place, and empty for the top. */
  | (Place & { action: 'move_part'; to: string; name?: string })
  | (Place & { action: 'remove_part' })
  | { action: 'add_between'; rule: Definition }
  | (Which & { action: 'set_between'; rule: Definition })
  | (Which & { action: 'remove_between' })
  | { action: 'set_function'; name: string; value: unknown }
  | { action: 'remove_function'; name: string }
  | { action: 'set_relation'; name: string; definition: Definition }
  | { action: 'rename_relation'; name: string; to: string }
  | { action: 'remove_relation'; name: string }
  /** Whether the whole schema takes fields that it does not name. */
  | { action: 'set_mode'; mode?: SchemaMode };

export type EditResult<T> = ({ ok: true } & T) | { ok: false; reason: string; code?: 'name_taken' };

export type SchemaEdit = EditResult<{
  schema: Definition;
  /** The key of the part that the last action added, renamed or moved. */
  path?: string;
}>;

/** An action either happens completely or not at all. */
function attempt<T>(work: () => T): EditResult<T> {
  try {
    return { ok: true, ...work() };
  } catch (cause) {
    if (!(cause instanceof Refusal)) throw cause;
    return { ok: false, reason: cause.message, ...(cause.code && { code: cause.code }) };
  }
}

/** What is wrong with a schema, or nothing when it is complete. */
export function schemaProblem(schema: Definition): string | undefined {
  try {
    normalizeYSchemaObject(schema);
    return undefined;
  } catch (cause) {
    return cause instanceof Error ? cause.message : String(cause);
  }
}

/**
 * Does one or more changes and gives the new schema, or the reason why it cannot. The schema that
 * comes in stays as it is. The result is a complete schema. With `draft`, something may still be
 * missing, because somebody is in the middle of writing it.
 */
export function editSchema(
  schema: Definition,
  actions: SchemaAction | readonly SchemaAction[],
  { draft = false }: { draft?: boolean } = {}
): SchemaEdit {
  return attempt(() => {
    let next: Changed = { schema };
    for (const action of [actions].flat() as SchemaAction[]) next = change(next.schema, action);
    checked(next.schema, draft);
    return next;
  });
}

/** One change of a section or field that has no schema around it, such as a proposed one. */
export const editPart = (kind: PartKind, definition: Definition, action: PartAction) =>
  attempt(() => ({ definition: changePart(kind, definition, action) }));

/** One change of a rule between fields that has no schema around it, such as a proposed one. */
export const editRule = (
  rule: Definition,
  action: RuleAction,
  around?: { parts?: readonly SchemaPart[]; functions?: RuleFunctions }
) => attempt(() => ({ rule: changeRule(rule, action, around) }));

/** Copies a section or field from another schema, with everything inside it. */
export function copyPart(
  schema: Definition,
  from: Definition,
  { to, name, ...place }: Place & { to: string; name?: string },
  { draft = false }: { draft?: boolean } = {}
): SchemaEdit {
  return attempt(() => {
    const part = find(from, place);
    refuseWhenUsed(from, part);
    const next = insert(structuredClone(schema), part, to, name ?? part.name);
    checked(next.schema, draft);
    return next;
  });
}

interface Changed {
  schema: Definition;
  path?: string;
}

function checked(schema: Definition, draft: boolean) {
  const problem = draft ? undefined : schemaProblem(schema);
  if (problem) refuse(problem);
}

function change(schema: Definition, action: SchemaAction): Changed {
  switch (action.action) {
    case 'add_part': {
      const { kind, name, definition, required } = action;
      const empty = kind === 'slot' ? { type: 'string' } : { slots: {} };
      const made = { kind, definition: definition ?? empty } as const;
      const level = { required: required === 'error', expected: required === 'warn' };
      return insert(structuredClone(schema), { ...made, ...level }, action.in ?? '', name);
    }
    case 'rename_part':
      return rename(schema, find(schema, action), action.name);
    case 'move_part':
      return move(schema, find(schema, action), action.to, action.name);
    case 'remove_part': {
      const part = find(schema, action);
      refuseWhenUsed(schema, part);
      const next = structuredClone(schema);
      take(next, part);
      return { schema: next };
    }
    case 'add_between': {
      const rules = sharedRules(schema);
      const { id } = action.rule;
      if (id !== undefined && rules.some((rule) => rule.id === id))
        refuse(`There is already a rule ${id}.`, 'name_taken');
      return withRules(schema, [...rules, { id: nextRuleId(rules), ...action.rule }]);
    }
    case 'set_between':
      return replaceRule(schema, action.id, () => action.rule);
    case 'remove_between':
      return replaceRule(schema, action.id);
    case 'set_function': {
      name(action.name);
      const functions = { ...record(schema.functions), [action.name]: action.value };
      return { schema: { ...schema, functions } };
    }
    case 'remove_function': {
      const functions = record(schema.functions);
      if (!Object.hasOwn(functions, action.name)) refuse(`There is no function ${action.name}.`);
      const user = sharedRules(schema).find(({ check }) => check === action.name);
      if (user) refuse(`The rule ${user.id} uses this function.`);
      const rest = withKey(functions, action.name, undefined);
      return {
        schema: withKey(schema, 'functions', Object.keys(rest).length ? rest : undefined),
      };
    }
    case 'set_relation': {
      const relationTypes = { ...record(schema.relationTypes), [action.name]: action.definition };
      return { schema: { ...schema, relationTypes } };
    }
    case 'rename_relation':
    case 'remove_relation': {
      const types = record(schema.relationTypes);
      if (!Object.hasOwn(types, action.name)) refuse(`There is no relation ${action.name}.`);
      if (action.action === 'remove_relation')
        return { schema: { ...schema, relationTypes: withKey(types, action.name, undefined) } };
      if (action.to !== action.name && Object.hasOwn(types, action.to)) taken();
      return {
        schema: { ...schema, relationTypes: renameKey(types, action.name, action.to) },
      };
    }
    case 'set_mode':
      return { schema: withOtherFields(schema, action.mode) };
    default:
      return 'id' in action
        ? replaceRule(schema, action.id, (rule) =>
            changeRule(rule, action, {
              parts: schemaParts(schema),
              functions: ownFunctions(schema),
            })
          )
        : changeAt(schema, action);
  }
}

/** The rule or detail of one section or field. */
function changeAt(schema: Definition, action: Place & PartAction): Changed {
  const part = find(schema, action);
  const next = structuredClone(schema);
  if (part.kind === 'slot' && 'rule' in action && action.rule === 'required') {
    // For a field, its section says that it is required. The words are the same as anywhere else.
    const now = {
      ...(part.required && { required: true }),
      ...(part.expected && { warn: { required: true } }),
    };
    const after = changePart('node', now, action);
    setRequired(at(next, part.owner), part.name, {
      required: after.required === true,
      expected: record(after.warn).required === true,
    });
    return { schema: next };
  }
  const { at: _at, kind: _kind, ...change } = action;
  at(next, part.location.slice(0, -1))[part.name] = changePart(
    part.kind,
    part.definition,
    change as PartAction
  );
  return { schema: next };
}

function find(schema: Definition, { at, kind }: Place): SchemaPart {
  const found = schemaParts(schema).filter(
    (part) => part.semanticPath === at && (!kind || part.kind === kind)
  );
  if (found.length > 1) refuse(`${at} is a section and a field. Say which kind you mean.`);
  return found[0] ?? refuse(`The schema has no ${at}.`);
}

/** The mapping at a place. Mappings on the way that are missing get made. */
function at(schema: Definition, location: readonly string[]): Definition {
  let value = schema;
  for (const key of location) {
    if (!Object.hasOwn(value, key)) value[key] = {};
    value = record(value[key]);
  }
  return value;
}

function name(name: string): string {
  return isSchemaKey(name)
    ? name
    : refuse('Start with a letter, then use only letters, numbers, _ or -.');
}
const taken = () => refuse('This name is already in use.', 'name_taken');

/** The same order, with one key under another name. */
const renameKey = (value: Definition, from: string, to: string): Definition =>
  Object.fromEntries(Object.entries(value).map(([key, item]) => [key === from ? to : key, item]));

/** The names in a list with one of them renamed, added or taken out. */
function changedNames(value: unknown, old: string, name: string, included: boolean) {
  const names = (Array.isArray(value) ? (value as string[]) : []).flatMap((key) =>
    key === old ? (included ? [name] : []) : [key]
  );
  if (included && !names.includes(name)) names.push(name);
  return names.length ? names : undefined;
}

type Need = Pick<SchemaPart, 'required' | 'expected'>;

/** Keeps in a section whether one of its fields is required. */
function setRequired(node: Definition, old: string, need: Need, name = old) {
  const names = changedNames(node.requiredSlots, old, name, need.required);
  if (names) node.requiredSlots = names;
  else delete node.requiredSlots;
  const warn = withKey(
    record(node.warn),
    'requiredSlots',
    changedNames(
      record(node.warn).requiredSlots,
      old,
      name,
      !need.required && need.expected === true
    )
  );
  if (Object.keys(warn).length) node.warn = warn;
  else delete node.warn;
}

/** Takes a part out of the schema that it stands in. */
function take(schema: Definition, part: SchemaPart) {
  delete at(schema, part.location.slice(0, -1))[part.name];
  if (part.kind === 'slot')
    setRequired(at(schema, part.owner), part.name, { required: false, expected: false });
}

/** Puts a part into a section, or at the top. */
function insert(
  schema: Definition,
  part: Pick<SchemaPart, 'kind' | 'definition'> & Need,
  to: string,
  wanted?: string
): Changed {
  const section = to ? find(schema, { at: to, kind: 'node' }) : undefined;
  if (!section && part.kind === 'slot') refuse('A field must stand in a section.');
  if (section && part.kind === 'node') {
    if (section.definition.repeated) refuse('A repeated section cannot hold other sections.');
    if (section.definition.children === 'any')
      refuse('This section takes any section inside it. Change that first.');
  }
  const location = section
    ? [...section.location, part.kind === 'slot' ? 'slots' : 'children']
    : ['nodes'];
  const container = at(schema, location);
  const prefix = part.kind === 'slot' ? 'new_field' : 'new_node';
  let free = prefix;
  for (let n = 2; Object.hasOwn(container, free); n++) free = `${prefix}_${n}`;
  const key = wanted === undefined ? free : name(wanted);
  if (Object.hasOwn(container, key))
    refuse(`The destination already has ${key}. Choose a different name.`, 'name_taken');
  container[key] = structuredClone(part.definition);
  if (section && part.kind === 'slot') setRequired(at(schema, section.location), key, part);
  else if (part.kind === 'node' && !part.definition.required && (part.required || part.expected))
    container[key] = changePart('node', record(container[key]), {
      action: 'set_rule',
      rule: 'required',
      value: true,
      level: part.required ? 'error' : 'warn',
    });
  return { schema, path: JSON.stringify([...location, key]) };
}

function rename(schema: Definition, part: SchemaPart, to: string): Changed {
  name(to);
  const next = structuredClone(schema);
  const location = part.location.slice(0, -1);
  const container = at(next, location);
  if (to !== part.name && Object.hasOwn(container, to)) taken();
  at(next, location.slice(0, -1))[location.at(-1)!] = renameKey(container, part.name, to);
  if (part.kind === 'slot') setRequired(at(next, part.owner), part.name, part, to);
  const place = [...part.semanticPath.split('/').slice(0, -1), to].join('/');
  return { schema: follow(next, part, place), path: JSON.stringify([...location, to]) };
}

function move(schema: Definition, part: SchemaPart, to: string, wanted = part.name): Changed {
  const section = to ? find(schema, { at: to, kind: 'node' }) : undefined;
  if (section && part.location.every((key, index) => section.location[index] === key))
    refuse('A section cannot be moved into itself or one of its own sections.');
  const around = part.semanticPath.split('/').slice(0, -1).join('/');
  if (around === to)
    return wanted === part.name ? { schema, path: part.path } : rename(schema, part, wanted);
  const next = structuredClone(schema);
  take(next, part);
  const moved = insert(next, part, to, wanted);
  const followed = follow(moved.schema, part, [to, wanted].filter(Boolean).join('/'));
  // A field is needed because of another one only inside their own section.
  const apart = sharedRules(followed).find(
    (rule) => rule.kind === 'needed_when' && `${rule.field} ${rule.when}`.includes('/')
  );
  if (apart) refuse(`The rule ${apart.id} reads this field. Change or remove that rule first.`);
  return { schema: followed, path: moved.path };
}

/** Rules and relations follow a part that gets a new name or a new place. */
function follow(schema: Definition, { kind, semanticPath: from }: SchemaPart, to: string) {
  if (from === to) return schema;
  const ends = (value: Definition) => {
    // Only a section can be the end of a relation.
    if (kind !== 'node') return value;
    const next = { ...value };
    for (const side of ['from', 'to'] as const) {
      const place = value[side];
      if (typeof place === 'string' && inside(place, from))
        next[side] = to + place.slice(from.length);
    }
    return next;
  };
  const next = { ...schema };
  if (schema.relationTypes)
    next.relationTypes = Object.fromEntries(
      Object.entries(record(schema.relationTypes)).map(([key, type]) => [key, ends(record(type))])
    );
  if (Array.isArray(schema.rules))
    next.rules = schema.rules.map((rule) =>
      isCondition(record(rule))
        ? movePartInRules([rule as YSchemaRuleSchema], from, to)[0]
        : record(rule).kind === 'required_relation'
          ? ends(record(rule))
          : rule
    );
  return next;
}
const inside = (place: string, part: string) => place === part || place.startsWith(`${part}/`);

/** Something that a rule or relation reads cannot go before they change. */
function refuseWhenUsed(schema: Definition, { kind, semanticPath }: SchemaPart) {
  const rules = sharedRules(schema);
  const rule = rules.find((item) =>
    conditionPlaces(item).some((place) => inside(place, semanticPath))
  );
  if (rule) refuse(`The rule ${rule.id} reads this field. Change or remove that rule first.`);
  if (kind !== 'node') return;
  const ends = [
    ...Object.entries(record(schema.relationTypes)).map(([key, type]) => ({
      user: `relation ${key}`,
      ...record(type),
    })),
    ...rules
      .filter((item) => item.kind === 'required_relation')
      .map((item) => ({ user: `rule ${item.id}`, ...item })),
  ] as Definition[];
  const end = ends.find(({ from, to }) =>
    [from, to].some((place) => typeof place === 'string' && inside(place, semanticPath))
  );
  if (end) refuse(`The ${end.user} uses this section. Change or remove it first.`);
}

const withRules = (schema: Definition, rules: unknown[]): Changed => ({
  schema: { ...schema, rules },
});

function replaceRule(
  schema: Definition,
  id: string | number,
  change?: (rule: Definition) => Definition
): Changed {
  const rules = Array.isArray(schema.rules) ? schema.rules.slice() : [];
  const index = typeof id === 'number' ? id : rules.findIndex((rule) => record(rule).id === id);
  if (!Object.hasOwn(rules, index)) refuse(`There is no rule ${id}.`);
  if (change) rules[index] = change(record(rules[index]));
  else rules.splice(index, 1);
  return withRules(schema, rules);
}
