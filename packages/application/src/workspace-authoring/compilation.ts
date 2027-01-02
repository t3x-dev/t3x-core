import { type NativeYValue, type YOpsStep, yopsStepsFromOperations } from '@t3x-dev/core';
import { currentComposition, yValuesEqual } from './replay';
import type { DraftActionLedger, DraftDocument } from './types';

/** The five words for each operation at its actual input, with an exact source-to-Effect map. */
export function compileDraftComposition(ledger: DraftActionLedger) {
  let current = ledger.base;
  const operations: YOpsStep[] = [];
  const bindings: Array<{
    actionId: string;
    sourceOperationIndex: number;
    effectOperationIndexes: number[];
  }> = [];
  for (const action of ledger.actions) {
    for (const [sourceOperationIndex, operation] of action.operations.entries()) {
      const written = yopsStepsFromOperations(current as NativeYValue, [operation]);
      if (!written.ok) throw new TypeError(written.message);
      const offset = operations.length;
      operations.push(...written.steps);
      bindings.push({
        actionId: action.actionId,
        sourceOperationIndex,
        effectOperationIndexes: written.steps.map((_, i) => offset + i),
      });
      current = written.document as DraftDocument;
    }
  }
  if (!yValuesEqual(current, currentComposition(ledger)))
    throw new TypeError('Compiled Draft differs from replay');
  return { operations, bindings, result: current };
}
