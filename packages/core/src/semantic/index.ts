/**
 * T3X Semantic Module — Tree-Primary API
 *
 * TreeNode + Relation paradigm for structured state representation.
 * Zero dependencies on other @t3x/core modules.
 */

// ── Diff ──
export { diffCommits, diffSlots } from './diff';

export { executeMerge, type MergeRules, mergeRelations, prepareMerge } from './merge';
// ── Merge ──
export {
  chooseMerge,
  decisionFromChoices,
  type ItemField,
  type MergeChange,
  type MergeChoice,
  MergeChoiceError,
  type MergeChoices,
  type MergeConflictReason,
  mergeDocuments,
} from './merge-choices';
// ── Zod Schemas (public) ──
export {
  LegacyRelationSchema,
  LegacySemanticContentSchema,
  RelationSchema,
  RelationTypeSchema,
  SemanticContentSchema,
  SlotValueSchema,
  TreeNodeSchema,
} from './schema';
// ── Serialization ──
export { serializeForPrompt } from './serialize';
export type { MergeValue } from './three-way';

// ── Tree utilities ──
export {
  BLOB_TYPES,
  flattenTree,
  flattenTrees,
  isBlob,
  unflattenToTree,
  unflattenToTrees,
  yamlToTree,
} from './tree';

// ── Types ──
export type {
  MergeDecision,
  MergeResolution,
  MergeResult,
  Relation,
  RelationType,
  SemanticContent,
  SlotConflict,
  SlotDiff,
  SlotValue,
  TreeDiff,
  TreeNode,
  ValidationError,
  ValidationResult,
  ValidationWarning,
  WordDiffFn,
  YOpsLogEntry,
  YOpsSource,
} from './types';
export { RELATION_TYPES } from './types';

// ── Validation ──
export { checkRelationSanity, validateIntegrity } from './validate';

// ── Value origin ──
export {
  earlierPlace,
  findValueOrigin,
  type OriginCommit,
  type ValueOrigin,
  type ValuePlace,
  valueAtPlace,
} from './valueOrigin';
