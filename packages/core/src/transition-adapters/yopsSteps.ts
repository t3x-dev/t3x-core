import { type Step, stepsBetween, stepsFromOperations, type YOp, type YValue } from '@t3x-dev/yops';

/** A document that is stored as trees names its entries by `key`, so a step can name them too. */
const itemKey = (list: string) =>
  list === '/content/trees' || (list.startsWith('/content/trees/') && list.endsWith('/children'))
    ? 'key'
    : undefined;

/** `named` says which field names the items of a list that is not part of the trees. */
export const yopsStepsBetween = (
  before: YValue,
  after: YValue,
  named?: (list: string) => string | undefined
) => stepsBetween(before, after, { itemKey: (list) => itemKey(list) ?? named?.(list) });

export const yopsStepsFromOperations = (document: YValue, operations: readonly (YOp | Step)[]) =>
  stepsFromOperations(document, operations, { itemKey });

const PLACES = ['set', 'remove', 'rename', 'move', 'in', 'before', 'after'] as const;

/**
 * A step with its places written in full. People and models also write the path that a page shows,
 * without the first "/" or with an item number in brackets.
 */
export function tidyYOpsStep<T extends object>(step: T): T {
  const tidy = { ...step } as Record<string, unknown>;
  for (const word of PLACES) {
    const place = tidy[word];
    if (typeof place !== 'string' || !place) continue;
    const rooted = place.startsWith('/') ? place : `/${place}`;
    tidy[word] = rooted.replace(/\/\[(\d+)\](?=\/|$)/g, '/$1');
  }
  return tidy as unknown as T;
}
