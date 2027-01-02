export { type NativeYOp as DraftYOp, NativeYOpSchema as DraftYOpSchema } from '@t3x-dev/core';
export {
  importLegacyDocument,
  publishDraftAction,
  restoreDocumentOperations,
} from './commands';
export { compileDraftComposition } from './compilation';
export { operationPaths } from './lineage';
export { actionMoves, type DraftMove, draftMoves, simplestMoves } from './moves';
export {
  draftLedgerAtRevision,
  parseDraftActionLedger,
  withActionGenerations,
} from './persistence';
export {
  assertNoHiddenEdit,
  DraftPlacementError,
  type PlacedMove,
  placeDraftEdits,
  placeDraftOperations,
  type WrittenChange,
  writtenChanges,
  writtenDocument,
} from './placement';
export {
  listDraftActions,
  netDiffCards,
  nodeHistory,
  selectedActionView,
} from './projections';
export {
  actionById,
  createDraftActionLedger,
  currentComposition,
  nodeIdForPath,
  replayRevisionWindow,
  replayToRevision,
} from './replay';
export type {
  DraftActionActor,
  DraftActionChannel,
  DraftActionGeneration,
  DraftActionLedger,
  DraftActionRecord,
  DraftActionView,
  DraftDocument,
  DraftNodeCard,
  DraftNodeHistoryEntry,
  DraftNodeHistoryView,
  PublishDraftActionInput,
  PublishDraftActionResult,
} from './types';
export {
  DRAFT_ACTION_LEDGER_SCHEMA,
  DRAFT_ACTION_SCHEMA,
} from './types';
