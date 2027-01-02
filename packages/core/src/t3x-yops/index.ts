// ── Tree ↔ YValue conversion ──
// Public so route handlers (e.g. yops-validate) can reuse the engine's
// canonical recursive form instead of reconstructing it inline.
export { treesToYValue, yvalueToTrees } from './convert';
// ── Helpers (public-facing only) ──
export { findNode } from './helpers';
// ── Source provenance ──
export type { HumanEditSurface, HumanSource, LLMSource, Source, TurnRef } from './source';
export { isHumanSource, isLLMSource } from './source';
export type { FailingOp, FailureReason, ValidationResult, ValidationTurn } from './sourceValidator';
// ── Source validator ──
export { normalizeOpTurnHashes, repairOpQuotes, validateSource } from './sourceValidator';
// ── Types ──
export type {
  // New ops in @t3x-dev/yops
  AppendOp,
  AssertOp,
  CloneOp,
  DefineOp,
  DropOp,
  FoldOp,
  MergeOp,
  MoveOp,
  NestOp,
  OmitOp,
  PickOp,
  PopulateOp,
  RenameOp,
  SetOp,
  SortOp,
  SourcedYOp,
  SplitOp,
  UniqueOp,
  UnsetOp,
  YOp,
  YOpsError,
  YOpsResult,
} from './types';
export { SNAKE_CASE_KEY, YOPS_ERRORS } from './types';
