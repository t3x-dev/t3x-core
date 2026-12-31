// Types
export type {
  AnchorCandidate,
  AnchorSource,
  AnchorType,
} from './types';
export {
  type CompileResult,
  compileExtractionDraft,
} from './v2/compiler';
export {
  type ExtractAndApplyInput,
  type ExtractAndApplyResult,
  extractAndApply,
} from './v2/extract-and-apply';
export {
  createExtractionFailure,
  EXTRACTION_FAILURE_CODES,
  type ExtractionFailure,
  type ExtractionFailureCode,
  getRetryStrategy,
  type RetryDecision,
  type RetryStrategy,
} from './v2/failures';
export {
  buildPromptTurnMap,
  canonicalizeMultiValueScalar,
  canonicalizeMultiValueScalarsInRecord,
  normalizeExtractionText,
  type PromptTurn,
  type PromptTurnInput,
} from './v2/normalization';
export type {
  DroppedExtractionItem,
  ExtractionWarning,
} from './v2/outcome';
export {
  type ExtractionV2PipelineInput,
  type ExtractionV2PipelineResult,
  runExtractionV2Pipeline,
} from './v2/pipeline';
export {
  buildOpenAIChatCompletionBody,
  mapProviderErrorToExtractionFailure,
  type OpenAIChatCompletionBodyInput,
  type OpenAIChatMessage,
} from './v2/providerAdapters';
export {
  liftProviderDraftToExtractionDraft,
  PROVIDER_EXTRACTION_DRAFT_SCHEMA,
  ProviderDraftCandidateSchema,
  ProviderDraftEvidenceSchema,
  ProviderDraftTargetRefSchema,
  type ProviderExtractionDraft,
  ProviderExtractionDraftItemSchema,
  ProviderExtractionDraftSchema,
} from './v2/providerDraft';
export type { ExtractionSchema } from './v2/schemaPaths';
export {
  type BuildExtractionTargetCatalogInput,
  type BuildExtractionTargetCatalogResult,
  buildExtractionTargetCatalog,
  type ExtractionTarget,
  type ExtractionTargetCatalog,
  type ExtractionTargetValueType,
} from './v2/targetCatalog';
export {
  type CompiledMutationPlan,
  type CompileInput,
  type DraftEvidence,
  DraftEvidenceSchema,
  DraftIntentSchema,
  EvidenceRoleSchema,
  EXTRACTION_DRAFT_SCHEMA,
  EXTRACTION_MODES,
  type ExtractionDraft,
  type ExtractionDraftItem,
  ExtractionDraftItemSchema,
  ExtractionDraftSchema,
  type ExtractionMode,
  ExtractionModeSchema,
  ReasoningTypeSchema,
  TurnTagSchema,
} from './v2/types';
