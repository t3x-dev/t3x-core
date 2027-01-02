/** Native document operations for application authoring. Kept distinct from legacy semantic-tree YOps. */
import {
  applySteps,
  applyYOps,
  isStep,
  type Step,
  stepProblem,
  type YOp,
  YOpSchema,
  type YOpsResult,
  type YValue,
} from '@t3x-dev/yops';
import { z } from 'zod';

/** One of the five words, or an operation of version 1 in something that was saved before them. */
export type NativeYOp = YOp | Step;

export const NativeYOpSchema = z.unknown().transform((value, context): NativeYOp => {
  const refuse = (message: string, path: PropertyKey[] = []) => {
    context.addIssue({ code: 'custom', message, path: path as (string | number)[] });
    return z.NEVER;
  };
  if (isStep(value)) {
    const problem = stepProblem(value);
    return problem ? refuse(problem.message) : value;
  }
  const parsed = YOpSchema.safeParse(value);
  if (parsed.success) return parsed.data as YOp;
  for (const { message, path } of parsed.error.issues) refuse(message, path);
  return z.NEVER;
});

/** Does the operations in order, all of them or none, in both forms. */
export function applyNativeYOps(document: YValue, operations: readonly NativeYOp[]): YOpsResult {
  let doc = document;
  for (let start = 0; start < operations.length; ) {
    const steps = isStep(operations[start]);
    let end = start + 1;
    while (end < operations.length && isStep(operations[end]) === steps) end++;
    const part = operations.slice(start, end);
    const failed = (code: string, message: string, index: number): YOpsResult => ({
      ok: false,
      doc: document,
      applied: 0,
      error: { code, message, op_index: start + index },
    });
    if (steps) {
      const done = applySteps(doc, part);
      if (!done.ok) return failed(done.error.code, done.error.message, done.error.step ?? 0);
      doc = done.document;
    } else {
      const done = applyYOps(doc, part as YOp[]);
      if (!done.ok)
        return failed(
          done.error?.code ?? 'INVALID_OP',
          done.error?.message ?? 'The operation cannot be done.',
          done.error?.op_index ?? 0
        );
      doc = done.doc;
    }
    start = end;
  }
  return { ok: true, doc, applied: operations.length };
}

export {
  canonicalJson as canonicalNativeYValue,
  fieldStep as yopsFieldStep,
  isStep as isYOpsStep,
  itemStep as yopsItemStep,
  parsePath as parseNativeYOpsPath,
  pathOfPlace as yopsPathOfPlace,
  pathsOfStep as yopsStepPaths,
  placeOfPath as yopsPlaceOfPath,
  readItemStep as readYOpsItemStep,
  readPlace as readYOpsPlace,
  relocationOfStep as yopsStepRelocation,
  resolvePath as resolveNativeYOpsPath,
  type Step as YOpsStep,
  type YValue as NativeYValue,
} from '@t3x-dev/yops';
export { tidyYOpsStep, yopsStepsBetween, yopsStepsFromOperations } from './yopsSteps';
