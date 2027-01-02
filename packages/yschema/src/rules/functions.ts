import type { YValue } from '@t3x-dev/yops';
import type { RuleExpression, RuleFunction } from './types';
import { daysBetween, isObject, orderValues, sameValue, valueAt } from './values';

/** Nothing is known: a value is missing, or the values do not go together. */
type Unknown = undefined;
type Value = YValue | Unknown;

/** Rounds away the noise of binary numbers, so 0.1 + 0.2 is 0.3. */
const clean = (value: number): Value =>
  Number.isFinite(value) ? Number(value.toPrecision(12)) : undefined;

const numbers = (values: Value[], run: (values: number[]) => number): Value =>
  values.every((value) => typeof value === 'number') ? clean(run(values as number[])) : undefined;

const ordered =
  (test: (order: number) => boolean) =>
  ([left, right]: Value[]): Value => {
    const order = orderValues(left, right);
    return order === undefined ? undefined : test(order);
  };

/** True for a value that is filled in: not missing, not empty text, not an empty list. */
const filled = (value: Value): boolean =>
  value !== undefined &&
  value !== null &&
  value !== '' &&
  value !== false &&
  !(Array.isArray(value) && value.length === 0);

interface Operation {
  /** The fewest and the most values that it takes. */
  takes: [number, number];
  run: (values: Value[]) => Value;
}

const MANY = 20;

/** Everything that an own function can do. Nothing here repeats, waits, or reaches outside. */
export const RULE_OPERATIONS: Readonly<Record<string, Operation>> = {
  '==': {
    takes: [2, 2],
    run: ([a, b]) => (a === undefined || b === undefined ? undefined : sameValue(a, b)),
  },
  '!=': {
    takes: [2, 2],
    run: ([a, b]) => (a === undefined || b === undefined ? undefined : !sameValue(a, b)),
  },
  '<': { takes: [2, 2], run: ordered((order) => order < 0) },
  '<=': { takes: [2, 2], run: ordered((order) => order <= 0) },
  '>': { takes: [2, 2], run: ordered((order) => order > 0) },
  '>=': { takes: [2, 2], run: ordered((order) => order >= 0) },
  and: {
    takes: [1, MANY],
    run: (values) =>
      values.includes(false) ? false : values.includes(undefined) ? undefined : true,
  },
  or: {
    takes: [1, MANY],
    run: (values) =>
      values.includes(true) ? true : values.includes(undefined) ? undefined : false,
  },
  '!': { takes: [1, 1], run: ([a]) => !filled(a) },
  '!!': { takes: [1, 1], run: ([a]) => filled(a) },
  in: {
    takes: [2, 2],
    run: ([a, list]) =>
      a === undefined || !Array.isArray(list) ? undefined : list.some((item) => sameValue(item, a)),
  },
  '+': { takes: [1, MANY], run: (values) => numbers(values, (n) => n.reduce((a, b) => a + b, 0)) },
  '-': { takes: [2, 2], run: (values) => numbers(values, ([a, b]) => a - b) },
  '*': { takes: [2, MANY], run: (values) => numbers(values, (n) => n.reduce((a, b) => a * b, 1)) },
  '/': { takes: [2, 2], run: (values) => numbers(values, ([a, b]) => a / b) },
  sum: {
    takes: [1, 2],
    run: ([list, name]) => {
      if (!Array.isArray(list)) return undefined;
      const values = list.map((item) => (name === undefined ? item : valueAt(item, String(name))));
      // An item without the number adds nothing.
      return numbers(
        values.filter((value) => value !== undefined),
        (n) => n.reduce((a, b) => a + b, 0)
      );
    },
  },
  count: {
    takes: [1, 1],
    run: ([list]) =>
      Array.isArray(list) ? list.length : isObject(list) ? Object.keys(list).length : undefined,
  },
  days_between: { takes: [2, 2], run: ([from, to]) => daysBetween(from, to) },
};

const MAX_DEPTH = 16;
const MAX_PARTS = 200;

/** What is wrong with an expression, or nothing. */
export function expressionProblem(
  expression: unknown,
  takes: readonly string[],
  depth = 0,
  parts = { count: 0 }
): string | undefined {
  parts.count++;
  if (depth > MAX_DEPTH) return 'is nested too deep';
  if (parts.count > MAX_PARTS) return 'is too long';
  if (!isObject(expression)) {
    if (!Array.isArray(expression)) return undefined;
    for (const item of expression) {
      const problem = expressionProblem(item, takes, depth + 1, parts);
      if (problem) return problem;
    }
    return undefined;
  }
  const names = Object.keys(expression);
  const [name] = names;
  if (names.length !== 1) return 'must have exactly one operation in each pair of braces';
  const input = expression[name];
  if (name === 'var') {
    return typeof input === 'string' && takes.includes(input.split('/')[0])
      ? undefined
      : `uses "${String(input)}", which is not in takes`;
  }
  if (!Object.hasOwn(RULE_OPERATIONS, name)) return `uses the unknown operation "${name}"`;
  const values = Array.isArray(input) ? input : [input];
  const [least, most] = RULE_OPERATIONS[name].takes;
  if (values.length < least || values.length > most) {
    return `gives "${name}" ${values.length} values, and it takes ${least === most ? least : `${least} to ${most}`}`;
  }
  for (const value of values) {
    const problem = expressionProblem(value, takes, depth + 1, parts);
    if (problem) return problem;
  }
  return undefined;
}

function evaluate(expression: RuleExpression, values: Record<string, Value>, depth: number): Value {
  if (depth > MAX_DEPTH) return undefined;
  if (Array.isArray(expression)) {
    return expression.map((item) => evaluate(item, values, depth + 1) ?? null);
  }
  if (!isObject(expression)) return expression;
  const [name] = Object.keys(expression);
  const input = (expression as Record<string, RuleExpression>)[name];
  if (name === 'var') return valueAt(values, String(input));
  if (!Object.hasOwn(RULE_OPERATIONS, name)) return undefined;
  const inputs = Array.isArray(input) ? input : [input];
  return RULE_OPERATIONS[name].run(inputs.map((item) => evaluate(item, values, depth + 1)));
}

/**
 * Runs an own function. As in a database, a rule is only broken when the answer is a clear no:
 * with a missing value the answer is unknown, and the rule holds.
 */
export function runRuleFunction(rule: RuleFunction, inputs: readonly Value[]): boolean {
  const values: Record<string, Value> = {};
  rule.takes.forEach((name, index) => {
    if (inputs[index] !== undefined) values[name] = inputs[index];
  });
  return evaluate(rule.check, values, 0) !== false;
}

export interface RuleExampleResult {
  /** The values of the example, in the order of `takes`. */
  values: YValue[];
  expected: 'fits' | 'breaks';
  correct: boolean;
}

/** Runs the examples of an own function. An empty value (null) stands for a missing one. */
export function runRuleExamples(rule: RuleFunction): RuleExampleResult[] {
  return (['fits', 'breaks'] as const).flatMap((expected) =>
    (rule.examples?.[expected] ?? []).map((values) => ({
      values,
      expected,
      correct:
        runRuleFunction(
          rule,
          values.map((value) => value ?? undefined)
        ) ===
        (expected === 'fits'),
    }))
  );
}
