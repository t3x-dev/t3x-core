import type { MergeChange } from '@t3x-dev/core';
import { itemFieldAt, type YSchema } from '@t3x-dev/yschema';

/** A rule that the joined content breaks, and what led to it on each side. */
export interface MergeBrokenRule {
  /** The place below the root of the schema. A list item goes by its position after the merge. */
  path: string;
  message: string;
  /** The place in names a person knows, with the date of a day in place of its position. */
  names: string[];
  /** Ids of the changes at the places that the rule reads. */
  changes: string[];
  /** The side whose schema brought the rule, when only one of them has it. */
  rule_from?: 'source' | 'target';
}

interface Problem {
  path: string;
  message: string;
  details?: Record<string, unknown>;
}

const stepsIn = (pointer: string) =>
  pointer
    .split('/')
    .slice(1)
    .map((step) => step.replaceAll('~1', '/').replaceAll('~0', '~'));

const at = (value: unknown, step: string): unknown =>
  value !== null && typeof value === 'object' && Object.hasOwn(value, step)
    ? (value as Record<string, unknown>)[step]
    : undefined;

/** Names list items, because their positions differ between the versions. */
function namedSteps(schema: YSchema, tree: unknown, steps: readonly string[]) {
  let value = tree;
  return steps.map((step, index) => {
    const list = Array.isArray(value);
    value = at(value, step);
    if (!list) return step;
    const name = at(value, itemFieldAt(schema, steps.slice(0, index)) ?? 'key');
    return typeof name === 'string' || typeof name === 'number' ? String(name) : step;
  });
}

const holds = (outer: readonly string[], inner: readonly string[]) =>
  outer.length <= inner.length && outer.every((step, index) => step === inner[index]);

/** Finds for each problem the changes of both sides that the rule reads. */
export function mergeBrokenRules(
  problems: readonly Problem[],
  changes: readonly MergeChange[],
  context: {
    rootKey: string;
    schema: YSchema;
    /** The content below the root, after the merge and on the target branch. */
    merged: unknown;
    target: unknown;
    /** Whether the content would fit the schema that this side has by itself. */
    fits: (side: 'source' | 'target', problem: Problem) => boolean;
  }
): MergeBrokenRule[] {
  const { rootKey, schema } = context;
  const places = changes.flatMap(({ id, node, path, item }) => {
    const [root, ...inside] = node.split('/');
    if (root !== rootKey) return [];
    const steps = namedSteps(schema, context.target, [...inside, ...stepsIn(path)]);
    return [{ id, steps: item === undefined ? steps : [...steps, String(item)] }];
  });
  return problems.map((problem) => {
    const { path, message, details } = problem;
    const steps = path.split('/');
    const fields = Array.isArray(details?.fields) ? (details.fields as string[]) : [];
    const read = [
      steps,
      ...fields.map((field) =>
        field.startsWith('/') ? stepsIn(field) : [...steps.slice(0, -1), ...field.split('/')]
      ),
    ].map((place) => namedSteps(schema, context.merged, place));
    const withoutRule = (['source', 'target'] as const).filter((side) =>
      context.fits(side, problem)
    );
    return {
      path,
      message,
      names: read[0],
      changes: places
        .filter((change) =>
          read.some((place) => holds(place, change.steps) || holds(change.steps, place))
        )
        .map(({ id }) => id),
      ...(withoutRule.length === 1 && {
        rule_from: withoutRule[0] === 'source' ? ('target' as const) : ('source' as const),
      }),
    };
  });
}
