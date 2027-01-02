// Re-export all generic types
export type {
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
  SplitOp,
  UniqueOp,
  UnsetOp,
  YDocument,
  YOp,
  YOpsError,
  YOpsErrorCode,
  YOpsResult as GenericYOpsResult,
  YValue,
} from '@t3x-dev/yops';
export { YOPS_ERRORS } from '@t3x-dev/yops';

import type { YOp, YOpsError } from '@t3x-dev/yops';
import type { Source } from './source';

/**
 * A YOp together with its mandatory source provenance.
 * The source extraction compiles to it before its edits are written as the five words.
 */
export type SourcedYOp = YOp & { source: Source };

// ── T3X YOps Result (trees + relations, not raw YValue) ──

export interface YOpsResult {
  ok: boolean;
  trees: import('../semantic/types').TreeNode[];
  relations: import('../semantic/types').Relation[];
  applied: number;
  error?: YOpsError;
}

// ── Legacy compat ──
export const SNAKE_CASE_KEY = /^[a-z][a-z0-9_]*$/;
