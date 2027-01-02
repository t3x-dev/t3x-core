import { ITEM_KEY_PATTERN } from '../p0/names';
import type {
  ConditionRuleSchema,
  NeededWhenRuleSchema,
  NodeSchema,
  SchemaMode,
  SlotLimits,
  SlotSchema,
  YSchema,
} from '../p0/types';
import type { RuleSchema, RuleWords, Semantic } from './types';

export const JSON_SCHEMA_DIALECT = 'https://json-schema.org/draft/2020-12/schema';

export interface TranslatedSchema {
  schema: RuleSchema;
  /** What the old form could say and the new form cannot, as sentences for a person. */
  left: string[];
}

type Words = Record<string, unknown>;
const some = (value: object | undefined) => value !== undefined && Object.keys(value).length > 0;
const given = (words: Words): Words =>
  Object.fromEntries(Object.entries(words).filter(([, value]) => value !== undefined));

function meaning(part: SlotSchema | NodeSchema): { semantic?: Semantic } {
  const slot = part as SlotSchema;
  const semantic = given({
    description: part.description,
    instructions: part.contentGuidance,
    examples: slot.examples,
    ask: slot.gapQuestion,
    synonyms: part.synonyms,
    mentioned: part.mentioned,
    choices: slot.choices,
  }) as Semantic;
  return some(semantic) ? { semantic } : {};
}

/** A Free part never stopped anything, so its rules become warnings. */
const levelled = (mode: SchemaMode, rules: RuleWords): RuleSchema =>
  mode === 'free' ? (some(rules) ? { warn: rules } : {}) : rules;

/** What happens to a field that the schema does not name. */
function others(mode: SchemaMode): RuleSchema {
  if (mode === 'strict') return { additionalProperties: false };
  return mode === 'guided' ? { warn: { additionalProperties: false } } : {};
}

function join(...parts: RuleSchema[]): RuleSchema {
  const warn = Object.assign({}, ...parts.map((part) => part.warn ?? {}));
  const { warn: _, ...words } = Object.assign({}, ...parts) as RuleSchema;
  return { ...words, ...(some(warn) ? { warn } : {}) };
}

function fromSlot(slot: SlotSchema, mode: SchemaMode, path: string, left: string[]): RuleSchema {
  const is = (...types: string[]) => slot.type === undefined || types.includes(slot.type);
  if (slot.provenanceRequired)
    left.push(`${path} asks for a source, which is not a rule any more.`);
  // A limit for another type never had an effect.
  const limits = (from: SlotLimits) =>
    given({
      enum: from.enum,
      const: from.const,
      minimum: is('number', 'integer') ? from.minimum : undefined,
      maximum: is('number', 'integer') ? from.maximum : undefined,
      minLength: is('string') ? from.minLength : undefined,
      maxLength: is('string') ? from.maxLength : undefined,
      maxWords: is('string') ? from.maxWords : undefined,
      pattern: is('string') ? from.pattern : undefined,
      format: is('string') ? from.format : undefined,
      minItems: is('array') ? from.minLength : undefined,
      maxItems: is('array') ? from.maxLength : undefined,
    }) as RuleWords;
  const rules = given({
    type: slot.type,
    ...limits(slot),
    itemKey: slot.itemKey,
    required: slot.requiredProperties?.length ? slot.requiredProperties : undefined,
  }) as RuleWords;
  const warn = limits(slot.warn ?? {});
  return {
    ...join(levelled(mode, rules), slot.properties ? others(mode) : {}, some(warn) ? { warn } : {}),
    ...(slot.default === undefined ? {} : { default: slot.default }),
    ...(slot.items ? { items: fromSlot(slot.items, mode, `${path}/*`, left) } : {}),
    ...(slot.properties
      ? {
          properties: Object.fromEntries(
            Object.entries(slot.properties).map(([name, property]) => [
              name,
              fromSlot(property, mode, `${path}/${name}`, left),
            ])
          ),
        }
      : {}),
    ...meaning(slot),
  };
}

function fromGroup(
  node: Pick<NodeSchema, 'slots' | 'requiredSlots' | 'children' | 'warn'>,
  mode: SchemaMode,
  path: string,
  left: string[]
): RuleSchema {
  const at = (name: string) => (path ? `${path}/${name}` : name);
  const open = node.children === 'any';
  const children = Object.entries(node.children === 'any' ? {} : (node.children ?? {}));
  const required = [
    ...(node.requiredSlots ?? []),
    ...children.filter(([, child]) => child.required).map(([name]) => name),
  ];
  const expected = [
    ...(node.warn?.requiredSlots ?? []),
    ...children.filter(([, child]) => child.warn?.required).map(([name]) => name),
  ].filter((name) => !required.includes(name));
  const isGroup = node.slots !== undefined || node.children !== undefined;
  const properties = {
    ...Object.fromEntries(
      Object.entries(node.slots ?? {}).map(([name, slot]) => [
        name,
        fromSlot(slot, mode, at(name), left),
      ])
    ),
    ...Object.fromEntries(
      children.map(([name, child]) => [name, fromNode(child, mode, at(name), left)])
    ),
  };
  return {
    ...join(
      levelled(mode, {
        ...(isGroup ? { type: 'object' } : {}),
        ...(required.length ? { required } : {}),
      }),
      open ? {} : others(mode),
      expected.length
        ? { warn: { required: mode === 'free' ? [...required, ...expected] : expected } }
        : {}
    ),
    ...(some(properties) ? { properties } : {}),
  };
}

function fromNode(node: NodeSchema, parent: SchemaMode, path: string, left: string[]): RuleSchema {
  const mode = node.mode ?? parent;
  if (node.value) {
    const value = fromSlot(node.value, mode, path, left);
    const { semantic } = meaning(node);
    return semantic ? { ...value, semantic: { ...semantic, ...value.semantic } } : value;
  }
  if (!node.repeated) return { ...fromGroup(node, mode, path, left), ...meaning(node) };
  const entry = fromGroup(node, mode, `${path}/*`, left);
  return {
    ...levelled(mode, { type: 'object', propertyNames: { pattern: ITEM_KEY_PATTERN } }),
    additionalProperties: join(levelled(mode, { type: 'object' }), entry),
    ...meaning(node),
  };
}

/** The part of a schema at a place such as `days/*`, to add a rule to it. */
function partAt(schema: RuleSchema, at = ''): RuleSchema {
  let part = schema;
  for (const name of at.split('/').filter(Boolean)) {
    const inside: RuleSchema | boolean | undefined =
      name === '*'
        ? (part.items ?? part.additionalProperties)
        : Object.hasOwn(part.properties ?? {}, name)
          ? part.properties?.[name]
          : undefined;
    if (typeof inside !== 'object') throw new Error(`"${at}" is not a part of this schema`);
    part = inside;
  }
  return part;
}

function addRule(schema: RuleSchema, rule: ConditionRuleSchema | NeededWhenRuleSchema): void {
  const part = partAt(schema, rule.at);
  const free = rule.level === 'warn';
  if (free) part.warn ??= {};
  const words: RuleWords = free ? part.warn! : part;
  if (rule.kind === 'condition') {
    words.rules = [...(words.rules ?? []), { [rule.check]: rule.fields }];
    return;
  }
  for (const name of [rule.field, rule.when]) {
    if (!Object.hasOwn(part.properties ?? {}, name)) {
      throw new Error(`the rule "${rule.id}" names the unknown field "${name}"`);
    }
  }
  const needed: RuleSchema = {
    if: {
      required: [rule.when],
      ...(rule.is ? { properties: { [rule.when]: { enum: rule.is } } } : {}),
    },
    // biome-ignore lint/suspicious/noThenProperty: `then` is a word of JSON Schema.
    then: { required: [rule.field] },
  };
  if (words.allOf) words.allOf = [...words.allOf, needed];
  else if (words.if === undefined) Object.assign(words, needed);
  else {
    // A part has room for one `if`. With more of them, each one stands in the list.
    const { if: first, then } = words;
    delete words.if;
    delete words.then;
    // biome-ignore lint/suspicious/noThenProperty: `then` is a word of JSON Schema.
    words.allOf = [{ if: first, then }, needed];
  }
}

/**
 * Reads a schema of the old form (`yschema: "0.1"`) as the new one. Old commits keep the form
 * that they were saved with, so this is the only place that still knows it.
 */
export function translateYSchema(old: YSchema): TranslatedSchema {
  const left: string[] = [];
  const mode = old.mode ?? (old.strict ? 'strict' : 'guided');
  const group = fromGroup({ children: old.nodes }, mode, '', left);
  for (const [name, { from, to }] of Object.entries(old.relationTypes ?? {})) {
    left.push(`The link "${name}" from ${from} to ${to} has no form in the new schema.`);
  }
  const sentences = (old.rules ?? []).flatMap((rule) => {
    if ('kind' in rule) return [];
    return rule.description ? [rule.description] : [];
  });
  const semantic = given({
    description: old.description,
    // These rules were only text, and nothing ever checked them. Advice is what they are.
    instructions: sentences.length ? sentences.join('\n') : undefined,
  }) as Semantic;
  const schema: RuleSchema = {
    $schema: JSON_SCHEMA_DIALECT,
    title: old.name,
    ...group,
    ...(some(semantic) ? { semantic } : {}),
    ...(some(old.functions) ? { functions: old.functions } : {}),
  };
  for (const rule of old.rules ?? []) {
    if ('kind' in rule && rule.kind !== 'required_relation') addRule(schema, rule);
  }
  return { schema, left };
}
