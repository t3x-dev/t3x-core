import { type Step, stepsBetween, stepsFromOperations, type YOp, type YValue } from '@t3x-dev/yops';

/** A document that is stored as trees names its entries by `key`, so a step can name them too. */
const itemKey = (list: string) =>
  list === '/content/trees' || (list.startsWith('/content/trees/') && list.endsWith('/children'))
    ? 'key'
    : undefined;

export const yopsStepsBetween = (before: YValue, after: YValue) =>
  stepsBetween(before, after, { itemKey });

export const yopsStepsFromOperations = (document: YValue, operations: readonly (YOp | Step)[]) =>
  stepsFromOperations(document, operations, { itemKey });
