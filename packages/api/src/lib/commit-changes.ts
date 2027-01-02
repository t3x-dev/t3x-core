import {
  AssistantSchemaSettingsViewSchema,
  type WorkspaceCommitChanges,
  type WorkspaceSchemaDefinitionSnapshot,
} from '@t3x-dev/api-client';
import {
  type DraftDocument,
  listDraftActions,
  netDiffCards,
  parseDraftActionLedger,
  replayToRevision,
  selectedActionView,
} from '@t3x-dev/application';
import { describeTransitionObject } from '@t3x-dev/core';
import {
  type AnyDB,
  DraftAuthoringConflictError,
  findTransitionCommitReceipt,
  getRepositoryDecisionAuditByDigest,
  getTransitionProposalMembership,
  getVerifiedTransitionCommitGraph,
  listChangeSources,
  listDraftMoves,
  resolveTransitionProposalGraph,
  withLocalIds,
} from '@t3x-dev/storage';
import { diffYSchemas, normalizeYSchemaObject } from '@t3x-dev/yschema';
import { type FieldOrder, orderSchema, readFieldOrder } from './field-order';
import { savedActionMoves, shownDraftMoves } from './recorded-moves';
import { checkRequestNotes } from './request-notes';
import { ledgerMakesEffect, withReportedSource } from './workspace-authoring';
import {
  frozenWorkspaceSchemaReview,
  recoverCommittedSchema,
  unboundWorkspaceSchema,
} from './workspace-schema-review';

/** Read immutable Commit evidence and the sources reported with it. Never consult the live Workspace. */
export async function readCommitChanges(
  db: AnyDB,
  projectId: string,
  commitDigest: string,
  beforeSequence?: number
): Promise<WorkspaceCommitChanges | null> {
  const committed = await getVerifiedTransitionCommitGraph(db, projectId, commitDigest);
  if (!committed) return null;
  const receipt = await findTransitionCommitReceipt(db, projectId, commitDigest);
  const graph = receipt
    ? await resolveTransitionProposalGraph(db, projectId, receipt.transitionId, false)
    : null;
  if (
    graph &&
    describeTransitionObject(graph.proposal).digest !==
      describeTransitionObject(committed.proposal).digest
  )
    throw new DraftAuthoringConflictError('Commit preparation does not match its Proposal');
  const preparation = graph?.preparation ? JSON.parse(graph.preparation.canonicalJson) : null;
  const ledger =
    preparation?.schema === 't3x.application/workspace-authoring-preparation/v1'
      ? parseDraftActionLedger(preparation.ledger)
      : null;
  if (ledger && !ledgerMakesEffect(ledger, committed.effect))
    throw new DraftAuthoringConflictError('Committed authoring manifest does not match its Effect');
  const actions = ledger
    ? listDraftActions(ledger)
        .filter((action) => beforeSequence === undefined || action.sequence < beforeSequence)
        .slice(0, 20)
    : [];
  // Recorded beside the ledger. Everything else here comes from immutable Commit evidence.
  const membership =
    receipt && ledger
      ? await getTransitionProposalMembership(db, projectId, receipt.transitionId)
      : null;
  const reported = membership
    ? await listChangeSources(
        db,
        { projectId, workspaceId: membership.workspaceId },
        actions.map((action) => action.actionId)
      )
    : new Map();
  const words = await checkRequestNotes(db, projectId, committed.proposal, actions, reported);
  const savedMoves =
    ledger && membership
      ? await listDraftMoves(db, { projectId, workspaceId: membership.workspaceId })
      : new Map();
  let schemaReview = graph ? frozenWorkspaceSchemaReview(graph) : null;
  if (!schemaReview) {
    const recover = async (hash: string, decisionDigest: string) => {
      const audit = await getRepositoryDecisionAuditByDigest(db, projectId, decisionDigest);
      return audit
        ? recoverCommittedSchema(db, projectId, audit.refName, hash, unboundWorkspaceSchema())
        : null;
    };
    const draft = await recover(commitDigest, committed.commit.decision.digest);
    const parentHash = committed.commit.parents[0]?.digest;
    const parent = parentHash
      ? await getVerifiedTransitionCommitGraph(db, projectId, parentHash)
      : null;
    const base =
      parent && describeTransitionObject(parent.state).digest === committed.effect.base.digest
        ? await recover(parentHash!, parent.commit.decision.digest)
        : null;
    if (draft)
      schemaReview = {
        schema: 't3x.application/workspace-schema-review/v1',
        base: base ?? { status: 'unknown', definition: null, schemaHash: null, bindings: [] },
        draft,
        changes:
          base?.definition && draft.definition
            ? diffYSchemas(
                normalizeYSchemaObject(base.definition),
                normalizeYSchemaObject(draft.definition)
              )
            : [],
        actionCount: 0,
        baseContent: committed.base.value,
        draftContent: committed.state.value,
      };
  }
  const order = schemaReview ? await readFieldOrder(db, projectId) : [];
  const generations = await withLocalIds(
    db,
    projectId,
    actions.map(({ generation }) => generation ?? null)
  );
  return {
    projectId,
    commitDigest,
    committedAt: committed.recordedAt,
    source: ledger ? 'authoring' : 'commit_diff',
    base: committed.base.value,
    current: committed.state.value,
    actions: actions.map((action, index) => ({
      action: {
        ...action,
        ...(generations[index] ? { generation: generations[index] } : {}),
        operations: JSON.parse(JSON.stringify(action.operations)),
        ...withReportedSource(reported, action.actionId),
        ...(words.has(action.actionId) ? { words: words.get(action.actionId) } : {}),
      },
      cards: [...selectedActionView(ledger!, action.actionId)!.cards],
      before: replayToRevision(ledger!, action.beforeRevision),
      after: replayToRevision(ledger!, action.afterRevision),
      moves: savedActionMoves(ledger!, action, savedMoves),
    })),
    nextBeforeSequence: actions.length === 20 ? actions.at(-1)!.sequence : null,
    netDiff: ledger
      ? [...netDiffCards(ledger)]
      : [
          {
            nodeId: commitDigest,
            path: '',
            before: committed.base.value,
            after: committed.state.value,
          },
        ],
    moves: ledger
      ? shownDraftMoves(ledger, committed.state.value as DraftDocument, savedMoves)
      : [],
    schemaCards: (preparation?.schemaCards ?? []).map((card: unknown) =>
      AssistantSchemaSettingsViewSchema.parse(card)
    ),
    schemaReview: schemaReview && {
      ...schemaReview,
      base: inWrittenOrder(schemaReview.base, order),
      draft: inWrittenOrder(schemaReview.draft, order),
    },
  };
}

const inWrittenOrder = (
  schema: WorkspaceSchemaDefinitionSnapshot,
  order: FieldOrder
): WorkspaceSchemaDefinitionSnapshot =>
  schema.definition
    ? {
        ...schema,
        definition: orderSchema(
          schema.definition,
          order,
          schema.bindings.map((binding) => binding.rootKey)
        ),
      }
    : schema;
