import { schemaFormat } from '../p0/formats';
import { RULE_COMPARISONS } from './comparisons';
import { expressionProblem, runRuleExamples } from './functions';
import type { RuleFunction, RuleSchema } from './types';
import { isObject, TYPE_TESTS } from './values';

export class RuleSchemaError extends Error {
  constructor(
    /** Where in the schema, such as `properties/end/format`. */
    readonly place: string,
    readonly problem: string
  ) {
    super(`${place || 'The schema'}: ${problem}`);
    this.name = 'RuleSchemaError';
  }
}

function fail(place: string, problem: string): never {
  throw new RuleSchemaError(place, problem);
}

const isText = (value: unknown): value is string => typeof value === 'string';
const isCount = (value: unknown) => Number.isInteger(value) && (value as number) >= 0;
const isNumber = (value: unknown) => typeof value === 'number' && Number.isFinite(value);
const isSchema = (value: unknown) => isObject(value) || typeof value === 'boolean';
const isNames = (value: unknown) =>
  Array.isArray(value) && value.every(isText) && new Set(value).size === value.length;

type Shape = [(value: unknown) => boolean, string];
const TEXT: Shape = [isText, 'must be text'];
const COUNT: Shape = [isCount, 'must be a whole number, 0 or more'];
const NUMBER: Shape = [isNumber, 'must be a number'];
const SCHEMA: Shape = [isSchema, 'must be a schema'];
const NAMES: Shape = [isNames, 'must be a list of different names'];
const OBJECT: Shape = [isObject, 'must be an object'];
const ANY: Shape = [() => true, ''];

function isPattern(value: unknown): boolean {
  if (!isText(value)) return false;
  try {
    new RegExp(value, 'u');
    return true;
  } catch {
    return false;
  }
}

/** The words that refuse a value, and the type of value that each one is about. */
const RULE_WORDS: Record<string, Shape> = {
  type: [
    (value) =>
      [value].flat().length > 0 &&
      [value].flat().every((name) => isText(name) && Object.hasOwn(TYPE_TESTS, name)),
    `must be one of ${Object.keys(TYPE_TESTS).join(', ')}`,
  ],
  enum: [(value) => Array.isArray(value) && value.length > 0, 'must be a list of choices'],
  const: ANY,
  minimum: NUMBER,
  maximum: NUMBER,
  exclusiveMinimum: NUMBER,
  exclusiveMaximum: NUMBER,
  minLength: COUNT,
  maxLength: COUNT,
  maxWords: COUNT,
  pattern: [isPattern, 'must be a pattern that works'],
  format: TEXT,
  minItems: COUNT,
  maxItems: COUNT,
  uniqueItems: [(value) => typeof value === 'boolean', 'must be true or false'],
  itemKey: TEXT,
  minProperties: COUNT,
  maxProperties: COUNT,
  propertyNames: SCHEMA,
  required: NAMES,
  additionalProperties: SCHEMA,
  rules: [Array.isArray, 'must be a list of rules'],
  if: SCHEMA,
  // biome-ignore lint/suspicious/noThenProperty: `then` is a word of JSON Schema.
  then: SCHEMA,
  else: SCHEMA,
  allOf: [
    (value) => Array.isArray(value) && value.length > 0 && value.every(isSchema),
    'must be a list of schemas',
  ],
};
const OTHER_WORDS: Record<string, Shape> = {
  $schema: TEXT,
  $id: TEXT,
  $comment: TEXT,
  title: TEXT,
  default: ANY,
  properties: OBJECT,
  items: SCHEMA,
  warn: OBJECT,
  semantic: OBJECT,
  functions: OBJECT,
};
const SEMANTIC_WORDS: Record<string, Shape> = {
  description: TEXT,
  synonyms: NAMES,
  instructions: TEXT,
  examples: [Array.isArray, 'must be a list'],
  ask: TEXT,
  mentioned: NAMES,
  choices: [
    (value) => isObject(value) && Object.values(value).every(isText),
    'must give a meaning for each choice',
  ],
};
const ABOUT: Record<string, string[]> = {
  string: ['minLength', 'maxLength', 'maxWords', 'pattern', 'format'],
  number: ['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum'],
  array: ['minItems', 'maxItems', 'uniqueItems', 'itemKey', 'items'],
  object: [
    'minProperties',
    'maxProperties',
    'propertyNames',
    'required',
    'properties',
    'additionalProperties',
    'rules',
  ],
};
const LIMITS = [
  ['minimum', 'maximum'],
  ['minLength', 'maxLength'],
  ['minItems', 'maxItems'],
  ['minProperties', 'maxProperties'],
] as const;

/** The largest schema that T3X reads. */
const MAX_PARTS = 10_000;
const MAX_DEPTH = 32;
const MAX_FUNCTIONS = 100;
const FUNCTION_NAME = /^[a-z][a-z0-9_]{0,63}$/;

interface Reading {
  root: RuleSchema;
  parts: number;
  functions: Record<string, RuleFunction>;
}

function readWords(source: object, words: Record<string, Shape>, place: string): void {
  for (const [word, value] of Object.entries(source)) {
    if (word.startsWith('x-')) continue;
    const at = place ? `${place}/${word}` : word;
    if (!Object.hasOwn(words, word)) fail(at, 'is not a word that T3X checks');
    const [test, says] = words[word];
    if (!test(value)) fail(at, says);
  }
}

/** The declared schema at a place, `undefined` when it is not declared, `true` when it is open. */
function declared(schema: RuleSchema | boolean, path: string): RuleSchema | boolean | undefined {
  let at: RuleSchema | boolean | undefined = schema;
  for (const name of path.split('/')) {
    if (!isObject(at)) return at;
    const from: RuleSchema = at as RuleSchema;
    if (from.properties && Object.hasOwn(from.properties, name)) at = from.properties[name];
    else if (from.type === 'array') at = from.items ?? true;
    else if (isObject(from.additionalProperties)) at = from.additionalProperties;
    else return from.properties || from.additionalProperties === false ? undefined : true;
  }
  return at;
}

function readFieldRules(reading: Reading, rules: unknown[], owner: RuleSchema, place: string) {
  rules.forEach((rule, index) => {
    const at = `${place}/${index}`;
    if (!isObject(rule) || Object.keys(rule).length !== 1) {
      fail(at, 'must be one name with its fields');
    }
    const [[name, paths]] = Object.entries(rule);
    if (!Array.isArray(paths) || !paths.length || !paths.every((path) => isText(path) && path)) {
      fail(`${at}/${name}`, 'must be a list of fields');
    }
    const fields = paths as string[];
    const own = Object.hasOwn(reading.functions, name) ? reading.functions[name] : undefined;
    if (name === 'points_to') {
      if (fields.length < 2 || fields.length > 3) {
        fail(`${at}/${name}`, 'takes a field, a list, and the name of the field to look in');
      }
    } else if (own) {
      if (own.takes.length !== fields.length) {
        fail(`${at}/${name}`, `takes ${own.takes.length} fields, not ${fields.length}`);
      }
    } else if (name === 'same_as' || Object.hasOwn(RULE_COMPARISONS, name)) {
      if (fields.length !== 2) fail(`${at}/${name}`, 'takes two fields');
    } else fail(`${at}/${name}`, 'is not a condition or a function of this schema');
    for (const path of name === 'points_to' ? fields.slice(0, 2) : fields) {
      const found = path.startsWith('/')
        ? declared(reading.root, path.slice(1))
        : declared(owner, path);
      if (found === undefined) fail(`${at}/${name}`, `names the unknown field "${path}"`);
    }
  });
}

function readLimits(schema: Record<string, unknown>, place: string): void {
  for (const [low, high] of LIMITS) {
    if (isNumber(schema[low]) && isNumber(schema[high])) {
      if ((schema[low] as number) > (schema[high] as number)) {
        fail(place ? `${place}/${low}` : low, `cannot be more than ${high}`);
      }
    }
  }
}

/** A limit that cannot have an effect is a mistake, such as a lowest number for a text. */
function readTypes(schema: Record<string, unknown>, types: unknown, place: string): void {
  if (types === undefined) return;
  const names = [types].flat().map((name) => (name === 'integer' ? 'number' : String(name)));
  for (const [type, words] of Object.entries(ABOUT)) {
    if (names.includes(type)) continue;
    for (const word of words) {
      if (schema[word] !== undefined) {
        fail(
          place ? `${place}/${word}` : word,
          `has no effect on the type ${[types].flat().join(', ')}`
        );
      }
    }
  }
}

function readNested(
  reading: Reading,
  source: RuleSchema,
  place: string,
  depth: number
): RuleSchema {
  const at = (word: string) => (place ? `${place}/${word}` : word);
  const result: RuleSchema = { ...source };
  for (const word of [
    'items',
    'additionalProperties',
    'propertyNames',
    'if',
    'then',
    'else',
  ] as const) {
    if (source[word] !== undefined) {
      result[word] = readPart(reading, source[word], at(word), depth + 1, word !== 'items');
    }
  }
  if (source.allOf) {
    result.allOf = source.allOf.map((part, index) =>
      readPart(reading, part, at(`allOf/${index}`), depth + 1, true)
    );
  }
  if (source.properties) {
    result.properties = Object.fromEntries(
      Object.entries(source.properties).map(([name, value]) => {
        if (!name || name === '__proto__') fail(at('properties'), 'has an empty or unsafe name');
        return [name, readPart(reading, value, at(`properties/${name}`), depth + 1, false)];
      })
    );
  }
  return result;
}

function readPart(
  reading: Reading,
  input: unknown,
  place: string,
  depth: number,
  partial: boolean
): RuleSchema | boolean {
  if (typeof input === 'boolean') return input;
  if (!isObject(input)) fail(place, 'must be a schema');
  if (++reading.parts > MAX_PARTS) fail(place, 'is too large');
  if (depth > MAX_DEPTH) fail(place, 'is nested too deep');
  const at = (word: string) => (place ? `${place}/${word}` : word);

  // JSON Schema keeps these beside the rules. In T3X the meaning has one place.
  const { description, examples, ...own } = input;
  const source = { ...own } as Record<string, unknown>;
  if (description !== undefined || examples !== undefined) {
    if (source.semantic !== undefined && !isObject(source.semantic))
      fail(at('semantic'), OBJECT[1]);
    source.semantic = {
      ...(description === undefined ? {} : { description }),
      ...(examples === undefined ? {} : { examples }),
      ...(source.semantic as object | undefined),
    };
  }

  readWords(source, { ...RULE_WORDS, ...OTHER_WORDS }, place);
  if (source.functions !== undefined && depth > 0) {
    fail(at('functions'), 'stands at the top of the schema');
  }
  readLimits(source, place);
  readTypes(source, source.type, place);
  const schema = readNested(reading, source as RuleSchema, place, depth);

  if (schema.semantic) {
    readWords(schema.semantic, SEMANTIC_WORDS, at('semantic'));
    for (const choice of Object.keys(schema.semantic.choices ?? {})) {
      if (schema.enum && !schema.enum.some((value) => String(value) === choice)) {
        fail(at('semantic/choices'), `"${choice}" is not one of the choices`);
      }
    }
  }
  if (schema.warn) {
    readWords(schema.warn, RULE_WORDS, at('warn'));
    readLimits(schema.warn as Record<string, unknown>, at('warn'));
    readTypes(schema.warn as Record<string, unknown>, source.type, at('warn'));
    if (isObject(schema.warn.additionalProperties)) {
      fail(at('warn/additionalProperties'), 'must be false');
    }
    schema.warn = readNested(reading, schema.warn, at('warn'), depth) as RuleSchema;
  }
  // `if` and `then` only describe a part, so they can name fields that are declared elsewhere.
  if (!partial && schema.properties && schema.additionalProperties === false) {
    for (const name of [...(schema.required ?? []), ...(schema.warn?.required ?? [])]) {
      if (!Object.hasOwn(schema.properties, name)) {
        fail(at('required'), `"${name}" is not a field here, and no other fields are allowed`);
      }
    }
  }
  if (
    schema.itemKey !== undefined &&
    declared(schema.items ?? true, schema.itemKey) === undefined
  ) {
    fail(at('itemKey'), `"${schema.itemKey}" is not a field of the items`);
  }
  if (schema.rules) readFieldRules(reading, schema.rules, schema, at('rules'));
  if (schema.warn?.rules) readFieldRules(reading, schema.warn.rules, schema, at('warn/rules'));
  return schema;
}

function readFunctions(input: unknown): Record<string, RuleFunction> {
  if (input === undefined) return {};
  if (!isObject(input)) fail('functions', OBJECT[1]);
  const entries = Object.entries(input);
  if (entries.length > MAX_FUNCTIONS) fail('functions', `has more than ${MAX_FUNCTIONS} functions`);
  for (const [name, value] of entries) {
    const place = `functions/${name}`;
    if (!FUNCTION_NAME.test(name)) fail(place, 'needs a name with small letters, numbers and _');
    if (name === 'points_to' || name === 'same_as' || Object.hasOwn(RULE_COMPARISONS, name)) {
      fail(place, 'has the name of a condition');
    }
    if (!isObject(value)) fail(place, OBJECT[1]);
    readWords(value, { says: TEXT, takes: NAMES, check: ANY, examples: OBJECT }, place);
    const rule = value as unknown as RuleFunction;
    if (!rule.says?.trim()) fail(`${place}/says`, 'must say the rule in a sentence');
    if (!rule.takes?.length) fail(`${place}/takes`, 'must name at least one value');
    if (rule.check === undefined) fail(`${place}/check`, 'is missing');
    const problem = expressionProblem(rule.check, rule.takes);
    if (problem) fail(`${place}/check`, problem);
    if (rule.examples) readExamples(rule, `${place}/examples`);
  }
  return input as unknown as Record<string, RuleFunction>;
}

function readExamples(rule: RuleFunction, place: string): void {
  for (const kind of ['fits', 'breaks'] as const) {
    const examples: unknown = rule.examples![kind];
    if (!Array.isArray(examples)) fail(`${place}/${kind}`, 'must be a list of examples');
    examples.forEach((values, index) => {
      if (!Array.isArray(values) || values.length !== rule.takes.length) {
        fail(`${place}/${kind}/${index}`, `must give ${rule.takes.length} values`);
      }
    });
  }
  const wrong = runRuleExamples(rule).find(({ correct }) => !correct);
  if (wrong) {
    fail(
      `${place}/${wrong.expected}`,
      `${JSON.stringify(wrong.values)} ${wrong.expected === 'fits' ? 'does not fit' : 'does not break the rule'}`
    );
  }
}

/**
 * Reads a schema, and refuses one that says something T3X would not check: an unknown word, a
 * limit without an effect, a condition about a field that does not exist, or an own function
 * whose examples give another answer. It returns the schema in the one form that T3X saves.
 */
export function readRuleSchema(input: unknown): RuleSchema {
  if (!isObject(input)) fail('', 'must be an object');
  const functions = readFunctions(input.functions);
  const reading: Reading = { root: input as RuleSchema, parts: 0, functions };
  return readPart(reading, input, '', 0, false) as RuleSchema;
}

/** The names of formats in a schema that T3X does not check, with their places. */
export function uncheckedFormats(schema: RuleSchema | boolean, place = ''): string[] {
  if (typeof schema === 'boolean') return [];
  const inside = (part: RuleSchema | boolean | undefined, name: string) =>
    part === undefined ? [] : uncheckedFormats(part, place ? `${place}/${name}` : name);
  return [
    ...(schema.format !== undefined && !schemaFormat(schema.format) ? [place] : []),
    ...Object.entries(schema.properties ?? {}).flatMap(([name, part]) => inside(part, name)),
    ...inside(schema.items, '*'),
    ...inside(schema.additionalProperties, '*'),
  ];
}
