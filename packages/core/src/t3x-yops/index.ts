// ── Engine ──

// ── Format (from @t3x-dev/yops, with backward-compat alias) ──
// ── Classify ──
export {
  classifyYOp,
  formatYOps as formatYOpsLog,
  parseYOpsYaml,
  type YOpCategory,
} from '@t3x-dev/yops';
// ── Tree ↔ YValue conversion ──
// Public so route handlers (e.g. yops-validate) can reuse the engine's
// canonical recursive form instead of reconstructing it inline.
export { treesToYValue, yvalueToTrees } from './convert';
export { applySourcedYOps, applyYOps } from './engine';
// ── Helpers (public-facing only) ──
export { findNode } from './helpers';
export type { ReplayInput, ReplayResult } from './replay';
// ── Replay ──
export { extractOpsFromEntries, replayYOps } from './replay';
// ── Schema ──
export { YOpSchema } from './schema';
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
  RelateOp,
  RenameOp,
  SetOp,
  SortOp,
  SourcedYOp,
  SplitOp,
  UniqueOp,
  UnrelateOp,
  UnsetOp,
  YOp,
  YOpsError,
  YOpsResult,
} from './types';
export { SNAKE_CASE_KEY, YOPS_ERRORS } from './types';
