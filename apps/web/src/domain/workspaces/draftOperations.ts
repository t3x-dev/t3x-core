import type { TransitionProtocolValue } from '@t3x-dev/api-client';
import {
  applySteps,
  applyYOps,
  isStep,
  pathsOfStep,
  stepsFromOperations,
  type YOp,
  YOpSchema,
  type YValue,
} from '@t3x-dev/yops';
import { composeValuesEqual } from './composeObjectChanges';

const WORDS = ['set', 'add', 'remove', 'rename', 'move'];

/** What an edit does and where. Older Drafts also hold operations from before the five words. */
export function draftOperationName(operation: unknown): { name: string; path: string } | undefined {
  if (!operation || typeof operation !== 'object' || Array.isArray(operation)) return;
  if (isStep(operation)) {
    const name = WORDS.find((word) => Object.hasOwn(operation, word))!;
    return { name, path: pathsOfStep(operation)[0] || '(root)' };
  }
  const entry = Object.entries(operation).find(([key]) => key !== 'source');
  if (!entry) return;
  const [name, body] = entry;
  const fields = (body ?? {}) as { path?: unknown; from?: unknown; to?: unknown };
  const path = [fields.path, fields.from, fields.to].find((value) => typeof value === 'string');
  return { name, path: (path as string | undefined) ?? '(root)' };
}

/** The document after one edit, or nothing when it cannot be repeated. */
export function afterDraftOperation(
  document: TransitionProtocolValue,
  operation: unknown
): TransitionProtocolValue | undefined {
  if (isStep(operation)) {
    const done = applySteps(document, [operation]);
    return done.ok ? (done.document as TransitionProtocolValue) : undefined;
  }
  const parsed = YOpSchema.safeParse(operation);
  if (!parsed.success) return;
  const done = applyYOps(document as YValue, [parsed.data as YOp]);
  return done.ok ? (done.doc as TransitionProtocolValue) : undefined;
}

/** The server keeps an edit as the five words, so the edit that was sent may look different. */
export function sameDraftEdit(
  before: TransitionProtocolValue | undefined,
  saved: readonly TransitionProtocolValue[],
  sent: readonly TransitionProtocolValue[]
): boolean {
  const equal = (left: unknown, right: unknown) =>
    composeValuesEqual(left as TransitionProtocolValue, right as TransitionProtocolValue);
  if (equal(saved, sent)) return true;
  if (before === undefined) return false;
  const written = stepsFromOperations(before as YValue, sent as unknown as YOp[]);
  return written.ok && equal(saved, written.steps);
}
