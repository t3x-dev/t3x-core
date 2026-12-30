/**
 * T3X Semantic Module — Tree-Primary API
 *
 * TreeNode + Relation paradigm for structured state representation.
 * Zero dependencies on other @t3x/core modules.
 */

// ── Business Gate (Gate 3) ──
export { BusinessGate, evaluateRule, parseGatesConfig } from './businessGate';

// ── Diff ──
export { diffCommits, diffSlots } from './diff';

// ── Gate (Gate 2 — Semantic) ──
export {
  buildCoveragePrompt,
  buildSemanticGatePrompt,
  parseCoverageResponse,
  parseSemanticGateResponse,
  SemanticGate,
} from './gate';

// ── Gate Runner (Orchestrator) ──
export { GateRunner, type GateRunnerOptions } from './gateRunner';
export { executeMerge, type MergeRules, mergeRelations, prepareMerge } from './merge';
// ── Merge ──
export {
  chooseMerge,
  decisionFromChoices,
  type MergeChange,
  type MergeChoice,
  MergeChoiceError,
  type MergeChoices,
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
export { semanticToPlain, serializeForPrompt } from './serialize';
export { type MergeValue, mergeValues } from './three-way';

// ── Tree utilities ──
export {
  BLOB_TYPES,
  type BlobType,
  flattenTree,
  flattenTrees,
  isBlob,
  unflattenToTree,
  unflattenToTrees,
  validateTreeDepth,
  yamlToTree,
} from './tree';

// ── Types ──
export type {
  BusinessGateResult,
  BusinessRuleConfig,
  CoverageResult,
  DimensionResult,
  GateDimension,
  GateResult,
  MergeDecision,
  MergeResolution,
  MergeResult,
  Relation,
  RelationType,
  SemanticContent,
  SemanticGateResult,
  SemanticIssue,
  SlotConflict,
  SlotDiff,
  SlotValue,
  StructureGateResult,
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
  findValueOrigin,
  type OriginCommit,
  type ValueOrigin,
  type ValuePlace,
  valueAtPlace,
} from './valueOrigin';
