import type { YValue } from '@t3x-dev/yops';
import { schemaFormat } from '../p0/formats';
import { runRuleFunction } from './functions';
import type {
  FieldRule,
  RuleFinding,
  RuleFunction,
  RuleLevel,
  RuleResult,
  RuleSchema,
  RuleWords,
} from './types';
import { isObject, orderValues, sameValue, TYPE_TESTS, valueAt } from './values';

/** The comparisons between two fields, and how a sentence says them. */
export const RULE_COMPARISONS: Readonly<
  Record<string, { says: string; holds: (order: number) => boolean }>
> = {
  on_or_after: { says: 'must be on or after', holds: (order) => order >= 0 },
  after: { says: 'must be after', holds: (order) => order > 0 },
  on_or_before: { says: 'must be on or before', holds: (order) => order <= 0 },
  before: { says: 'must be before', holds: (order) => order < 0 },
  at_least: { says: 'must be at least', holds: (order) => order >= 0 },
  more_than: { says: 'must be more than', holds: (order) => order > 0 },
  at_most: { says: 'must be at most', holds: (order) => order <= 0 },
  less_than: { says: 'must be less than', holds: (order) => order < 0 },
};

/** The deepest place that T3X checks. */
export const MAX_VALUE_DEPTH = 64;

interface Context {
  functions: Record<string, RuleFunction>;
  /** The whole document, for places that start with a slash. */
  document: unknown;
  findings: RuleFinding[];
}

type Test = (value: unknown, limit: never) => string | undefined;
const text = (test: (value: string) => string | undefined) => (value: unknown) =>
  typeof value === 'string' ? test(value) : undefined;
const list = (value: unknown): value is unknown[] => Array.isArray(value);
const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;
const shown = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value));
const article = (name: string) => (/^[aeiou]/.test(name) ? `an ${name}` : `a ${name}`);

const number =
  (holds: (value: number, limit: number) => boolean, says: string): Test =>
  (value: unknown, limit: number) =>
    typeof value !== 'number' || holds(value, limit) ? undefined : `${says} ${limit}`;
const size =
  (
    count: (value: unknown) => number | undefined,
    holds: (count: number, limit: number) => boolean,
    says: (limit: number) => string
  ): Test =>
  (value: unknown, limit: number) => {
    const found = count(value);
    return found === undefined || holds(found, limit) ? undefined : says(limit);
  };
const atLeast = (count: number, limit: number) => count >= limit;
const atMost = (count: number, limit: number) => count <= limit;
const characters = (value: unknown) => (typeof value === 'string' ? [...value].length : undefined);
const words = (value: unknown) =>
  typeof value === 'string' ? value.split(/\s+/).filter(Boolean).length : undefined;
const items = (value: unknown) => (list(value) ? value.length : undefined);
const fields = (value: unknown) => (isObject(value) ? Object.keys(value).length : undefined);

const patterns = new Map<string, RegExp>();
function patternOf(source: string): RegExp {
  let pattern = patterns.get(source);
  if (!pattern) {
    try {
      pattern = new RegExp(source, 'u');
    } catch {
      // Schemas from before 2027 can hold a pattern that only works without this flag.
      pattern = new RegExp(source);
    }
    if (patterns.size > 500) patterns.clear();
    patterns.set(source, pattern);
  }
  return pattern;
}

/** The rules about one value. Each test answers with what is wrong, or with nothing. */
const VALUE_TESTS: Partial<Record<keyof RuleWords, Test>> = {
  type: (value: unknown, types: NonNullable<RuleWords['type']>) => {
    const names = [types].flat();
    return names.some((name) => TYPE_TESTS[name](value))
      ? undefined
      : `must be ${names.map(article).join(' or ')}`;
  },
  enum: (value: unknown, choices: YValue[]) =>
    choices.some((choice) => sameValue(choice, value))
      ? undefined
      : `must be one of ${choices.map(shown).join(', ')}`,
  const: (value: unknown, only: YValue) =>
    sameValue(value, only) ? undefined : `must be ${shown(only)}`,
  minimum: number((value, limit) => value >= limit, 'must be at least'),
  maximum: number((value, limit) => value <= limit, 'must be at most'),
  exclusiveMinimum: number((value, limit) => value > limit, 'must be more than'),
  exclusiveMaximum: number((value, limit) => value < limit, 'must be less than'),
  minLength: size(characters, atLeast, (n) => `must have at least ${plural(n, 'character')}`),
  maxLength: size(characters, atMost, (n) => `must have at most ${plural(n, 'character')}`),
  maxWords: size(words, atMost, (n) => `must have at most ${plural(n, 'word')}`),
  pattern: (value: unknown, source: string) =>
    text((it) => (patternOf(source).test(it) ? undefined : `must match ${source}`))(value),
  format: (value: unknown, name: string) => {
    const format = schemaFormat(name);
    return format && typeof value === 'string' && !format.test(value)
      ? `must be a valid ${name}, such as ${format.example}`
      : undefined;
  },
  minItems: size(items, atLeast, (n) => `must have at least ${plural(n, 'item')}`),
  maxItems: size(items, atMost, (n) => `must have at most ${plural(n, 'item')}`),
  minProperties: size(
    fields,
    atLeast,
    (n) => `must have at least ${plural(n, 'entry', 'entries')}`
  ),
  maxProperties: size(fields, atMost, (n) => `must have at most ${plural(n, 'entry', 'entries')}`),
  uniqueItems: (value: unknown, on: boolean) =>
    !on ||
    !list(value) ||
    value.every((item, index) => value.findIndex((other) => sameValue(other, item)) === index)
      ? undefined
      : 'must not contain the same item twice',
};
const VALUE_WORDS = Object.keys(VALUE_TESTS) as (keyof RuleWords)[];

/** What a message calls a place. An item of a list has no name of its own. */
function nameOf(at: string[]): string {
  const name = at.at(-1);
  if (name === undefined) return 'The document';
  return at.length > 1 && /^\d+$/.test(name) ? `${at.at(-2)} item ${Number(name) + 1}` : name;
}

function report(
  context: Context,
  level: RuleLevel,
  word: string,
  at: string[],
  says: string,
  more: Pick<RuleFinding, 'expected' | 'fields'> = {}
): void {
  context.findings.push({
    level,
    word,
    at,
    path: at.join('/'),
    message: `${nameOf(at)} ${says}.`,
    ...more,
  });
}

const fits = (context: Context, schema: RuleSchema | boolean, value: unknown, at: string[]) => {
  const inner = { ...context, findings: [] };
  checkValue(inner, schema, value, at);
  return !inner.findings.some(({ level }) => level === 'error');
};

function checkItemKey(
  context: Context,
  level: RuleLevel,
  name: string,
  known: boolean,
  value: unknown,
  at: string[]
): void {
  if (!list(value)) return;
  const first = new Map<unknown, number>();
  value.forEach((item, index) => {
    if (!isObject(item)) return;
    const place = [...at, String(index), name];
    if (!Object.hasOwn(item, name)) {
      // The items can ask for the same name, and one message is enough.
      if (!known)
        report(context, level, 'required', place, 'is required, because it names the item');
      return;
    }
    const key = item[name];
    if (first.has(key)) {
      report(
        context,
        level,
        'itemKey',
        place,
        `"${String(key)}" is used twice, first in item ${first.get(key)! + 1}`
      );
    } else first.set(key, index);
  });
}

/** Whether a rule about this value is already broken, here or inside it. */
function alreadyBroken(context: Context, at: string[]): boolean {
  return context.findings.some(
    (finding) => finding.level === 'error' && at.every((name, index) => finding.at[index] === name)
  );
}

function checkFieldRule(
  context: Context,
  level: RuleLevel,
  rule: FieldRule,
  value: unknown,
  at: string[]
): void {
  const [[name, paths]] = Object.entries(rule);
  const placeOf = (path: string) =>
    path.startsWith('/') ? path.slice(1).split('/') : [...at, ...path.split('/')];
  const read = (path: string) =>
    path.startsWith('/') ? valueAt(context.document, path.slice(1)) : valueAt(value, path);
  const places = name === 'points_to' ? paths.slice(0, 1) : paths;
  // One mistake gives one message: a wrong date does not also break the order of the dates.
  if (places.some((path) => alreadyBroken(context, placeOf(path)))) return;
  const more = { fields: paths };
  const place = placeOf(paths[0]);

  if (name === 'points_to') {
    const target = read(paths[0]);
    if (target === undefined) return;
    const source = read(paths[1]);
    const names = isObject(source)
      ? Object.keys(source)
      : list(source)
        ? source.map((item) => (paths[2] === undefined ? item : valueAt(item, paths[2])))
        : [];
    const wanted = list(target) ? target : [target];
    wanted.forEach((one, index) => {
      if (names.some((known) => sameValue(known, one))) return;
      const where = list(target) ? [...place, String(index)] : place;
      report(
        context,
        level,
        name,
        where,
        `names ${shown(one)}, which is not in ${paths[1].replace(/^\//, '')}`,
        more
      );
    });
    return;
  }
  const own = Object.hasOwn(context.functions, name) ? context.functions[name] : undefined;
  if (own) {
    if (!runRuleFunction(own, paths.map(read))) {
      context.findings.push({
        level,
        word: name,
        at: place,
        path: place.join('/'),
        message: own.says,
        ...more,
      });
    }
    return;
  }
  const [left, right] = paths.map(read);
  if (left === undefined || right === undefined) return;
  if (name === 'same_as') {
    if (!sameValue(left, right)) {
      report(
        context,
        level,
        name,
        place,
        `must be the same as ${paths[1]} (${shown(right)})`,
        more
      );
    }
    return;
  }
  const comparison = Object.hasOwn(RULE_COMPARISONS, name) ? RULE_COMPARISONS[name] : undefined;
  if (!comparison) return;
  const order = orderValues(left, right);
  if (order === undefined) {
    report(
      context,
      level,
      name,
      place,
      `cannot be compared with ${paths[1]} (${shown(right)})`,
      more
    );
  } else if (!comparison.holds(order)) {
    report(context, level, name, place, `${comparison.says} ${paths[1]} (${shown(right)})`, more);
  }
}

/** The rules about this value and its direct parts, as errors or as warnings. */
function checkWords(
  context: Context,
  level: RuleLevel,
  words: RuleWords,
  value: unknown,
  at: string[],
  items?: RuleSchema | boolean
): void {
  for (const word of VALUE_WORDS) {
    if (!Object.hasOwn(words, word)) continue;
    const limit = words[word] as never;
    const problem = VALUE_TESTS[word]!(value, limit);
    if (problem) report(context, level, word, at, problem, { expected: limit });
  }
  if (words.itemKey !== undefined) {
    const item = isObject(items) ? (items as RuleSchema) : {};
    const asked = [
      ...(item.required ?? []),
      ...(level === 'warn' ? (item.warn?.required ?? []) : []),
    ];
    const known = asked.includes(words.itemKey);
    checkItemKey(context, level, words.itemKey, known, value, at);
  }
  if (!isObject(value)) return;
  for (const name of words.required ?? []) {
    if (!Object.hasOwn(value, name)) {
      report(context, level, 'required', [...at, name], 'is required');
    }
  }
  if (words.propertyNames !== undefined) {
    for (const name of Object.keys(value)) {
      if (!fits(context, words.propertyNames, name, [...at, name])) {
        report(context, level, 'propertyNames', [...at, name], 'is not a name that fits here');
      }
    }
  }
}

function checkConditions(
  context: Context,
  level: RuleLevel,
  words: RuleWords,
  value: unknown,
  at: string[]
): void {
  const more = [...(words.allOf ?? [])];
  if (words.if !== undefined) {
    const next = fits(context, words.if, value, at) ? words.then : words.else;
    if (next !== undefined) more.push(next);
  }
  for (const schema of more) {
    const inner = { ...context, findings: [] as RuleFinding[] };
    checkValue(inner, schema, value, at);
    for (const finding of inner.findings) {
      context.findings.push(level === 'warn' ? { ...finding, level } : finding);
    }
  }
  for (const rule of words.rules ?? []) checkFieldRule(context, level, rule, value, at);
}

function checkValue(
  context: Context,
  schema: RuleSchema | boolean,
  value: unknown,
  at: string[]
): void {
  if (schema === true) return;
  if (schema === false) {
    report(context, 'error', 'additionalProperties', at, 'is not a field of this schema');
    return;
  }
  if (at.length > MAX_VALUE_DEPTH) {
    report(context, 'error', 'type', at, 'is nested too deep');
    return;
  }
  checkWords(context, 'error', schema, value, at, schema.items);
  if (schema.warn) checkWords(context, 'warn', schema.warn, value, at, schema.items);
  if (list(value) && schema.items !== undefined) {
    value.forEach((item, index) => {
      checkValue(context, schema.items!, item, [...at, String(index)]);
    });
  }
  if (isObject(value)) {
    for (const [name, item] of Object.entries(value)) {
      const place = [...at, name];
      if (schema.properties && Object.hasOwn(schema.properties, name)) {
        checkValue(context, schema.properties[name], item, place);
        continue;
      }
      if (schema.additionalProperties !== undefined) {
        checkValue(context, schema.additionalProperties, item, place);
      }
      if (schema.warn?.additionalProperties === false) {
        report(context, 'warn', 'additionalProperties', place, 'is not a field of this schema');
      }
    }
  }
  // Conditions come last, so that they can skip a value that is wrong by itself.
  checkConditions(context, 'error', schema, value, at);
  if (schema.warn) checkConditions(context, 'warn', schema.warn, value, at);
}

/**
 * Checks a document. An error stops a commit, a warning never does. The same document and schema
 * always give the same answer, because nothing here reads a clock, a network or another file.
 */
export function checkRules(schema: RuleSchema | boolean, document: unknown): RuleResult {
  const context: Context = {
    functions: (schema as RuleSchema).functions ?? {},
    document,
    findings: [],
  };
  checkValue(context, schema, document, []);
  const errors = context.findings.filter(({ level }) => level === 'error');
  return {
    fits: errors.length === 0,
    errors,
    warnings: context.findings.filter(({ level }) => level === 'warn'),
  };
}
