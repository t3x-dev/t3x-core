/** Does the edits of a source extraction on SemanticContent, which is stored as trees and relations. */
import { applyYOps as applyGenericYOps } from '@t3x-dev/yops';
import type { SemanticContent } from '../semantic/types';
import { treesToYValue, yvalueToTrees } from './convert';
import type { YOp, YOpsResult } from './types';

/** All of the operations, or none: a failure returns the content as it was. */
export function applyYOps(content: SemanticContent, ops: readonly YOp[]): YOpsResult {
  const { trees, relations } = structuredClone(content);
  const done = applyGenericYOps(treesToYValue(trees), ops as YOp[]);
  if (!done.ok)
    return { ok: false, trees, relations, applied: 0, ...(done.error && { error: done.error }) };
  const dropped = ops.flatMap((op) => ('drop' in op ? [op.drop.path] : []));
  const gone = (path: string) =>
    dropped.some((place) => path === place || path.startsWith(`${place}/`));
  return {
    ok: true,
    trees: yvalueToTrees(done.doc),
    relations: relations.filter(({ from, to }) => !gone(from) && !gone(to)),
    applied: ops.length,
  };
}
