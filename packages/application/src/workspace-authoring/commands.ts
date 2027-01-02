import {
  isYOpsStep,
  type NativeYValue,
  type NativeYOp as YOp,
  yopsStepsBetween,
  yopsStepsFromOperations,
} from '@t3x-dev/core';
import { applyDraftYOps, canonicalJson, cloneDocument } from './document';
import { nextLineage } from './lineage';
import {
  actionById,
  createDraftActionLedger,
  currentComposition,
  isMapping,
  operationsDigest,
  replayToRevision,
  yValuesEqual,
} from './replay';
import {
  DRAFT_ACTION_SCHEMA,
  type DraftActionLedger,
  type DraftActionRecord,
  type DraftDocument,
  type PublishDraftActionInput,
  type PublishDraftActionResult,
} from './types';

/**
 * Saves an edit. It is always written as the five words, whichever operations the caller used.
 * An assistant's edit is already written that way, because its preparation counts each step.
 */
export function publishDraftAction(
  ledger: DraftActionLedger,
  input: PublishDraftActionInput
): PublishDraftActionResult {
  if (input.channel === 'assistant' || input.operations.every(isYOpsStep))
    return recordDraftAction(ledger, input);
  // A repeated request is written for the document that the first one met.
  const revision =
    actionById(ledger, input.actionId)?.beforeRevision ??
    ledger.receipts?.find(({ actionId }) => actionId === input.actionId)?.compositionRevision ??
    ledger.compositionRevision;
  const before = replayToRevision(ledger, revision) as NativeYValue;
  const written = yopsStepsFromOperations(before, input.operations);
  return recordDraftAction(
    ledger,
    // What cannot be written cannot be done either, and recording it says why.
    written.ok && !input.operations.some((operation) => Object.hasOwn(operation, 'source'))
      ? { ...input, operations: written.steps }
      : input
  );
}

/** The exact facts of a request. The same request again gives the same text. */
export function draftRequestDigest(input: PublishDraftActionInput): string {
  return canonicalJson({
    actionId: input.actionId,
    actor: input.actor,
    channel: input.channel,
    operations: input.operations,
    expectedRevision: input.expectedRevision,
    targetRevision: input.targetRevision ?? null,
    precondition: input.precondition ?? null,
    generation: input.generation ?? null,
    reason: input.reason ?? null,
  });
}

/** Saves an action as it is. Only for actions that were saved before, whatever their form. */
export function recordDraftAction(
  ledger: DraftActionLedger,
  input: PublishDraftActionInput
): PublishDraftActionResult {
  input = cloneDocument(input);
  const requestDigest = draftRequestDigest(input);
  const priorReceipt = ledger.receipts?.find((r) => r.actionId === input.actionId);
  const existing = actionById(ledger, input.actionId);
  const digest = operationsDigest(input.operations);
  if (existing) {
    if (existing.requestDigest === requestDigest) {
      return { kind: 'reused', ledger, action: existing };
    }
    return {
      kind: 'conflict',
      ledger,
      reason: 'idempotency_mismatch',
      message: `Action ${input.actionId} was published with different operations`,
    };
  }

  if (priorReceipt) {
    return priorReceipt.requestDigest === requestDigest
      ? { kind: 'no_change', ledger, receipt: priorReceipt }
      : {
          kind: 'conflict',
          ledger,
          reason: 'idempotency_mismatch',
          message: 'Request identity reused with different facts',
        };
  }

  if (input.targetRevision !== undefined && input.targetRevision !== ledger.compositionRevision) {
    return {
      kind: 'rejected',
      ledger,
      reason: 'historical_write',
      message: `Writes must target current revision ${ledger.compositionRevision}, not ${input.targetRevision}`,
    };
  }

  if (input.expectedRevision !== ledger.compositionRevision) {
    return {
      kind: 'conflict',
      ledger,
      reason: 'stale_revision',
      message: `Expected revision ${input.expectedRevision}, current is ${ledger.compositionRevision}`,
    };
  }

  if (input.operations.some((operation) => Object.hasOwn(operation, 'source')))
    return {
      kind: 'rejected',
      ledger,
      reason: 'apply_failed',
      message:
        'Operation source metadata is not trusted evidence; provenance must be bound by the server',
    };
  const before = currentComposition(ledger);
  const applied = applyDraftYOps(before, input.operations);
  if (!applied.ok) {
    return {
      kind: 'rejected',
      ledger,
      reason: 'apply_failed',
      message: applied.message,
    };
  }
  const after = applied.doc;
  const afterRevision = ledger.compositionRevision + 1;
  const lineage = nextLineage(ledger, input.operations, before, after, afterRevision);
  const identities = (entries: typeof lineage) =>
    entries.filter((e) => e.toRevision === null).map(({ nodeId, path }) => ({ nodeId, path }));
  if (
    yValuesEqual(before, after) &&
    canonicalJson(identities([...ledger.lineage])) === canonicalJson(identities(lineage))
  ) {
    const receipt = {
      actionId: input.actionId,
      outcome: 'no_change' as const,
      expectedRevision: input.expectedRevision,
      compositionRevision: ledger.compositionRevision,
      message: 'Document unchanged',
      requestDigest,
    };
    return {
      kind: 'no_change',
      ledger: { ...ledger, receipts: [...(ledger.receipts ?? []), receipt] },
      receipt,
    };
  }

  const action: DraftActionRecord = {
    schema: DRAFT_ACTION_SCHEMA,
    actionId: input.actionId,
    sequence: ledger.actions.length + 1,
    channel: input.channel,
    actor: input.actor,
    publishedAt: input.publishedAt,
    ...(input.precondition ? { precondition: input.precondition } : {}),
    ...(input.targetRevision === undefined ? {} : { targetRevision: input.targetRevision }),
    beforeRevision: ledger.compositionRevision,
    afterRevision,
    operations: Object.freeze([...input.operations]),
    operationsDigest: digest,
    requestDigest,
    ...(input.reason ? { reason: input.reason } : {}),
    ...(input.generation ? { generation: input.generation } : {}),
  };
  const next: DraftActionLedger = {
    ...ledger,
    compositionRevision: afterRevision,
    actions: Object.freeze([...ledger.actions, action]),
    lineage,
  };
  return { kind: 'published', ledger: next, action };
}

export function importLegacyDocument(input: {
  base: DraftDocument;
  current: DraftDocument;
  actionId: string;
  publishedAt: string;
  actor: PublishDraftActionInput['actor'];
  reason: string;
}): PublishDraftActionResult {
  if (!isMapping(input.base) || !isMapping(input.current))
    throw new TypeError('Legacy import requires mapping documents');
  return publishDraftAction(createDraftActionLedger(input.base), {
    actionId: input.actionId,
    channel: 'import',
    actor: input.actor,
    operations: stepsBetween(input.base, input.current),
    expectedRevision: 0,
    publishedAt: input.publishedAt,
    reason: input.reason,
  });
}

export function restoreDocumentOperations(base: DraftDocument, historical: DraftDocument): YOp[] {
  if (!isMapping(base) || !isMapping(historical))
    throw new TypeError(
      'Content restore requires mapping documents supported by Workspace authoring'
    );
  const operations = stepsBetween(base, historical);
  const replay = applyDraftYOps(base, operations);
  if (!replay.ok || canonicalJson(replay.doc) !== canonicalJson(historical))
    throw new TypeError('Historical content cannot be replayed exactly in this Draft');
  return operations;
}

/** Only what differs, so that everything else keeps its place and its author. */
const stepsBetween = (base: DraftDocument, current: DraftDocument) =>
  yopsStepsBetween(base as NativeYValue, current as NativeYValue);
