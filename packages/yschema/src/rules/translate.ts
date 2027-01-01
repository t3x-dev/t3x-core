import { ITEM_KEY_PATTERN } from '../p0/names';
import type { NodeSchema, SchemaMode, SlotSchema, YSchema } from '../p0/types';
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
  const rules = given({
    type: slot.type,
    enum: slot.enum,
    const: slot.const,
    // A limit for another type never had an effect.
    minimum: is('number', 'integer') ? slot.minimum : undefined,
    maximum: is('number', 'integer') ? slot.maximum : undefined,
    minLength: is('string') ? slot.minLength : undefined,
    maxLength: is('string') ? slot.maxLength : undefined,
    maxWords: is('string') ? slot.maxWords : undefined,
    pattern: is('string') ? slot.pattern : undefined,
    format: is('string') ? slot.format : undefined,
    minItems: is('array') ? slot.minLength : undefined,
    maxItems: is('array') ? slot.maxLength : undefined,
    itemKey: slot.itemKey,
    required: slot.requiredProperties?.length ? slot.requiredProperties : undefined,
  }) as RuleWords;
  return {
    ...join(levelled(mode, rules), slot.properties ? others(mode) : {}),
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
  node: Pick<NodeSchema, 'slots' | 'requiredSlots' | 'children'>,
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
      open ? {} : others(mode)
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
  return {
    schema: {
      $schema: JSON_SCHEMA_DIALECT,
      title: old.name,
      ...group,
      ...(some(semantic) ? { semantic } : {}),
    },
    left,
  };
}
