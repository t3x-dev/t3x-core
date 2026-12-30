export { type NativeYOp as DraftYOp, NativeYOpSchema as DraftYOpSchema } from '@t3x-dev/core';
export {
  importLegacyDocument,
  publishDraftAction,
  restoreDocumentOperations,
  restoreNodeToAction,
} from './commands';
export { compileDraftComposition } from './compilation';
export type { WorkspaceDraftSavePath } from './inventory';
export {
  legacyWorkspaceDraftSavePaths,
  WORKSPACE_DRAFT_LEDGER_KEY,
  WORKSPACE_DRAFT_SAVE_PATHS,
} from './inventory';
export { operationPaths } from './lineage';
export { actionMoves, type DraftMove, draftMoves, simplestMoves } from './moves';
export { draftLedgerAtRevision, parseDraftActionLedger } from './persistence';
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
  previewCompensate,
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
  CompensatePreview,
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
