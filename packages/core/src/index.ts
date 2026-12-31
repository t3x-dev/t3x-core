/**
 * @t3x-dev/core
 *
 * T3X Core - Deterministic semantic extraction, diff, and merge engine.
 *
 * This package provides:
 * - Tree-primary semantic extraction (TreeNode + Relation)
 * - Semantic diff (two-way)
 * - Two-way merge for combining commits
 * - Provider interfaces (NLP, Embedding, LLM)
 *
 * All operations are deterministic and do not depend on LLMs.
 */

// ═══════════════════════════════════════════════════════════════════════════
// Autopilot (auto-commit evaluator)
// ═══════════════════════════════════════════════════════════════════════════
export {
  type AdaptiveConfig,
  type AdaptiveFeedbackStats,
  type AdaptiveFeedbackTypeStats,
  type AutopilotConfig,
  computeAdaptiveConfig,
  DEFAULT_AUTOPILOT_CONFIG,
} from './autopilot';
// ═══════════════════════════════════════════════════════════════════════════
// Commit
// ═══════════════════════════════════════════════════════════════════════════
export type {
  Author,
  Provenance,
} from './commit';
// ═══════════════════════════════════════════════════════════════════════════
// Common utilities
// ═══════════════════════════════════════════════════════════════════════════
export { sha256 } from './common';
export { toPlainLetters } from './common/plain-letters';
// Context Builder
// @see docs/specification/memory-pin-system-design.md
// ═══════════════════════════════════════════════════════════════════════════
export {
  buildConversationContext,
  type ContextBuildInput,
  type ConversationData,
  estimateTokens,
  filterActivePins,
} from './context';
// ═══════════════════════════════════════════════════════════════════════════
// Emitters (deterministic output generators)
// ═══════════════════════════════════════════════════════════════════════════
export * from './emitters/index';
// ═══════════════════════════════════════════════════════════════════════════
// Extractors
// ═══════════════════════════════════════════════════════════════════════════
export {
  // Anchor types
  type AnchorCandidate,
  type AnchorSource,
  type AnchorType,
  type BuildExtractionTargetCatalogInput,
  type BuildExtractionTargetCatalogResult,
  buildExtractionTargetCatalog,
  buildOpenAIChatCompletionBody,
  type CompiledMutationPlan,
  type CompileInput,
  canonicalizeMultiValueScalar,
  canonicalizeMultiValueScalarsInRecord,
  compileExtractionDraft,
  createExtractionFailure,
  type DroppedExtractionItem,
  EXTRACTION_DRAFT_SCHEMA,
  EXTRACTION_FAILURE_CODES,
  EXTRACTION_MODES,
  type ExtractAndApplyInput,
  type ExtractAndApplyResult,
  type ExtractionDraft,
  type ExtractionDraftItem,
  type ExtractionFailure,
  type ExtractionFailureCode,
  type ExtractionMode,
  type ExtractionSchema,
  type ExtractionTarget,
  type ExtractionTargetCatalog,
  type ExtractionTargetValueType,
  type ExtractionWarning,
  extractAndApply,
  getRetryStrategy,
  PROVIDER_EXTRACTION_DRAFT_SCHEMA,
  type PromptTurn,
  type PromptTurnInput,
  type ProviderExtractionDraft,
  ProviderExtractionDraftSchema,
  runExtractionV2Pipeline,
} from './extractors';
// Extraction Style Config
export {
  type ExtractionStyleConfig,
  type Granularity,
  matchPreset,
  PRESETS,
  type PresetName,
  type QuoteLength,
  type Tier3Behavior,
  type UpdateStance,
} from './extractors/extractionStyleConfig';
export { buildTargetedReaskPrompt } from './extractors/v2/pipeline';
export { mapProviderErrorToExtractionFailure } from './extractors/v2/providerAdapters';
// ═══════════════════════════════════════════════════════════════════════════
// Demo fixtures (no-key replay + e2e datasets)
// ═══════════════════════════════════════════════════════════════════════════
export {
  DEMO_WORKSPACE_FIXTURE,
  type DemoFlatNode,
  type DemoWorkspaceFixture,
} from './fixtures/demo-workspace';
// ═══════════════════════════════════════════════════════════════════════════
// Leaf Module (Generation + Validation)
// ═══════════════════════════════════════════════════════════════════════════
export {
  // Default templates
  DEFAULT_TEMPLATES,
  generateAssertionId,
  getAllDefaultTemplates,
  getDefaultTemplate,
  type LeafTemplate,
} from './leaf';
// ═══════════════════════════════════════════════════════════════════════════
// LLM Provider (interface)
// ═══════════════════════════════════════════════════════════════════════════
export {
  type Capability,
  createProviderForModel,
  DEFAULT_OPENAI_MODEL,
  GENERATION_RUNTIME_PROVIDER_ID_BY_PUBLIC_PROVIDER,
  GENERATION_RUNTIME_PROVIDER_IDS,
  type GenerationProviderAlias,
  type GenerationRuntimeProviderId,
  getAllModels,
  getCanonicalModelId,
  getModelInfo,
  getModelsByProvider,
  imageDataUrl,
  isGenerationRuntimeProviderId,
  isPromptImageBlock,
  type LLMBasicGenerateOptions,
  type LLMGenerateOptions,
  type LLMPrompt,
  type LLMProvider,
  LLMProviderError,
  type LLMResult,
  type LocalGenerationProviderId,
  MODEL_CATALOG,
  type ModelInfo,
  normalizeLocalProviderId,
  normalizeModelId,
  normalizeRuntimeProviderId,
  type PromptImageBlock,
  type PromptPart,
  type ProviderName,
  PUBLIC_PROVIDER_ID_BY_RUNTIME_PROVIDER,
  PUBLIC_PROVIDER_LABELS,
  promptImageBlock,
  promptTextLength,
  publicProviderIdForRuntime,
  runtimeProviderIdForPublic,
  type StructuredResult,
  textAndImageParts,
} from './llm';
// ═══════════════════════════════════════════════════════════════════════════
// Multimodal content blocks for turns
// ═══════════════════════════════════════════════════════════════════════════
export {
  type AudioBlock,
  type ContentBlock,
  type FileBlock,
  type ImageBlock,
  type TextBlock,
  textFromBlocks,
} from './multimodal';
// ═══════════════════════════════════════════════════════════════════════════
// Ops (Operation types + runOperation pipeline runner)
// ═══════════════════════════════════════════════════════════════════════════
export type { Operation, OpsPipelineContext, PipelineEvent } from './ops';
export { collectResult, runOperation } from './ops';
// ═══════════════════════════════════════════════════════════════════════════
// Portable Prompt policy and deterministic compiler
// ═══════════════════════════════════════════════════════════════════════════
export * from './prompt';
// ═══════════════════════════════════════════════════════════════════════════
// Provider interfaces and implementations
// ═══════════════════════════════════════════════════════════════════════════
export {
  AllProvidersFailedError,
  type AnyProvider,
  // LLM Provider (implementations)
  ClaudeProvider,
  type ClaudeProviderConfig,
  cosineSimilarity,
  createClaudeProvider,
  createDefaultProviderRegistry,
  createGeminiProvider,
  createGoogleAIEmbeddingProvider,
  createOllamaEmbeddingProvider,
  createOpenAIEmbeddingProvider,
  createOpenAIProvider,
  // Provider Registry
  createProviderRegistry,
  type DefaultProviderRegistryOptions,
  // Embedding Provider (interface)
  type EmbeddingProvider,
  EmbeddingProviderError,
  GeminiProvider,
  type GeminiProviderConfig,
  type GoogleAIEmbeddingConfig,
  // Embedding Provider (implementations)
  GoogleAIEmbeddingProvider,
  type OllamaEmbeddingConfig,
  OllamaEmbeddingProvider,
  type OpenAIEmbeddingConfig,
  OpenAIEmbeddingProvider,
  OpenAIProvider,
  type OpenAIProviderConfig,
  type ProviderEntry,
  ProviderRegistry,
  type ProviderRole,
  type RegistryConfig,
  type ResolvedConfig,
  type RoleAssignment,
  registerDefaultProviders,
  type TestConnectionResult,
} from './providers';
// Semantic types (re-exported for convenience)
// Re-export RelationType from semantic (tree-primary relation types)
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
  ValidationError as SemanticValidationError,
  ValidationResult as SemanticValidationResult,
  ValidationWarning as SemanticValidationWarning,
  WordDiffFn,
  YOpsLogEntry,
  YOpsSource,
} from './semantic';
// ═══════════════════════════════════════════════════════════════════════════
// Semantic Module (Tree-Primary: TreeNode + Relation + Diff + Merge)
// ═══════════════════════════════════════════════════════════════════════════
export {
  BLOB_TYPES,
  // Business Gate
  BusinessGate,
  buildCoveragePrompt,
  buildSemanticGatePrompt,
  // Validation
  checkRelationSanity,
  // Merge
  chooseMerge,
  decisionFromChoices,
  // Diff
  diffCommits,
  diffSlots,
  evaluateRule,
  executeMerge,
  flattenTree,
  flattenTrees,
  // Gate
  GateRunner,
  type GateRunnerOptions,
  isBlob,
  LegacyRelationSchema,
  LegacySemanticContentSchema,
  type MergeChange,
  type MergeChoice,
  MergeChoiceError,
  type MergeChoices,
  type MergeRules,
  type MergeValue,
  mergeRelations,
  mergeValues,
  parseCoverageResponse,
  parseSemanticGateResponse,
  prepareMerge,
  // Constants
  RELATION_TYPES,
  RelationSchema,
  RelationTypeSchema,
  SemanticContentSchema,
  SemanticGate,
  SlotValueSchema,
  // Serialization
  serializeForPrompt,
  TreeNodeSchema,
  unflattenToTree,
  unflattenToTrees,
  validateIntegrity,
  yamlToTree,
} from './semantic';
// JSON Schema export (Zod v4 native)
export {
  getSemanticContentJsonSchema,
  getTreeNodeJsonSchema,
} from './semantic/jsonSchema';
// ═══════════════════════════════════════════════════════════════════════════
// Portable Skill schema policy and deterministic artifact compiler
// ═══════════════════════════════════════════════════════════════════════════
export * from './skill';
// ═══════════════════════════════════════════════════════════════════════════
// Storage (types + pure utils only)
// For CRUD operations, use @t3x-dev/storage package
// ═══════════════════════════════════════════════════════════════════════════
export * from './storage';
export type {
  CloneOp,
  DefineOp,
  DropOp,
  FailingOp,
  FailureReason,
  FoldOp,
  HumanEditSurface,
  HumanSource,
  LLMSource,
  MergeOp,
  MoveOp,
  NestOp,
  PopulateOp,
  RelateOp,
  RenameOp,
  ReplayInput,
  ReplayResult,
  SetOp,
  Source,
  SourcedYOp,
  SplitOp,
  TurnRef,
  UnrelateOp,
  UnsetOp,
  ValidationTurn,
  YOp,
  YOpCategory,
  YOpsError,
  YOpsResult,
} from './t3x-yops';
// ═══════════════════════════════════════════════════════════════════════════
// YOps — YAML Operations for Knowledge Trees
// ═══════════════════════════════════════════════════════════════════════════
export {
  applySourcedYOps,
  applyYOps,
  classifyYOp,
  extractOpsFromEntries,
  findNode,
  formatYOpsLog,
  isHumanSource,
  isLLMSource,
  normalizeOpTurnHashes,
  parseYOpsYaml,
  repairOpQuotes,
  replayYOps,
  SNAKE_CASE_KEY,
  treesToYValue,
  validateSource,
  YOPS_ERRORS,
  YOpSchema,
  yvalueToTrees,
} from './t3x-yops';
// ═══════════════════════════════════════════════════════════════════════════
// Transition adapters — one-way integration; native engines stay autonomous
// ═══════════════════════════════════════════════════════════════════════════
export * from './transition-adapters';
export * from './transition-adapters/schemaAuthoring';
export {
  applyNativeYOps,
  canonicalNativeYValue,
  compileNativeYOpsToPrimitives,
  type NativeYOp,
  NativeYOpSchema,
  type NativeYValue,
  parseNativeYOpsPath,
  resolveNativeYOpsPath,
} from './transition-adapters/yopsAuthoring';
export * from './transition-commits';
export * from './transition-decisions';
export * from './transition-projection';
export * from './transition-proposals';
export * from './transition-statements';
// ═══════════════════════════════════════════════════════════════════════════
// Architecture Types
// @see docs/specification/semantic-layer-architecture.md
// @see docs/specification/memory-pin-system-design.md
// ═══════════════════════════════════════════════════════════════════════════
export {
  // User (authentication)
  type Account,
  ALL_LEAF_TYPES,
  // Leaf (owns constraints)
  type AnyLeafType,
  API_KEY_PRINCIPAL_KINDS,
  API_KEY_VALUE_PREFIX,
  // API Key
  type ApiKey,
  type ApiKeyPrincipalKind,
  // Assertion
  type Assertion,
  // Built Context
  type BuiltContext,
  type CommitAuthor,
  // Constraint (now belongs to Leaf)
  type Constraint,
  type ConstraintSourceNode,
  type ContextSource,
  // Conversation Context
  type ConversationContext,
  CREDENTIAL_KINDS,
  // Draft (Workbench)
  type CreateDraftInput,
  type CreateLeafInput,
  type CreateMaterialInput,
  type CreatePinInput,
  type CredentialKind,
  DEPLOY_TYPES,
  type Draft,
  type DraftConstraint,
  type DraftStatus,
  type ExcludeConstraint,
  // ID Prefixes
  ID_PREFIXES,
  isApiKeyPrincipalKind,
  isCredentialKind,
  isTransitionScope,
  LEAF_TYPES,
  type Leaf,
  type LeafConfig,
  type LeafSemanticPointOverride,
  type LeafSemanticPointState,
  type LeafType,
  type Material,
  type MaterialSourceType,
  // Merge summary
  type MergeSummaryData,
  // Pin (source selection)
  type Pin,
  type PinType,
  // Relation types — re-exported from semantic layer
  RELATION_TYPE_VALUES,
  type RequireConstraint,
  // Share Token
  type ShareToken,
  TRANSITION_SCOPES,
  type TransitionScope,
  type User,
} from './types';
export type {
  LintConfig,
  LintResult,
  LintWarning,
  ValidateTreeOptions,
  ValidateTreeResult,
} from './ylint';
// ═══════════════════════════════════════════════════════════════════════════
// YLint — Knowledge Tree Validation
// ═══════════════════════════════════════════════════════════════════════════
export { DEFAULT_LINT_CONFIG, validateTree, ylint } from './ylint';
