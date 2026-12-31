/**
 * Shared API types — neutral re-export surface so components reference
 * domain types without importing from the L1 adapter layer
 * (`@/infrastructure/*`) directly.
 *
 * Adding new types here is cheap; it keeps the biome-enforced L4→L1 ban
 * strict while still letting components type their props. The per-domain
 * ban is defined in biome.json under `overrides`.
 */

export type { Citation } from '@/infrastructure/chat';
export type {
  ApiCommit,
  ApiCommitOperation,
  ApiCommitOperationsResponse,
} from '@/infrastructure/commits';
export { ApiError } from '@/infrastructure/core';
export type { DeployAgent } from '@/infrastructure/deploy';
// Export-format unions (re-exported so components consume types
// without touching @/infrastructure — Phase F boundary).
export type {
  Material,
  MaterialDetail,
  MaterialParseQuality,
  MaterialSegment,
} from '@/infrastructure/materials';
export type {
  CreateWebhookInput,
  ProviderInfo,
  RoleAssignment,
  ShareLink,
  UpdateWebhookInput,
  WebhookData,
} from '@/infrastructure/misc';
export type {
  CreateYSchemaValidationRunPayload,
  LatestYSchemaValidationRunOptions,
  SkillArtifact,
  SkillArtifactCheck,
  SkillArtifactFile,
  SkillArtifactIssue,
  VerifyResult,
  YSchemaValidationRun,
  YSchemaValidationRunStatus,
} from '@/infrastructure/projects';
export type {
  CreateRecipeInput,
  Recipe,
  RecipeStep,
  RecipeTrigger,
  UpdateRecipeInput,
} from '@/infrastructure/recipes';
export type { Relation, RelationType } from '@/infrastructure/relations';
export type { EngineRun } from '@/infrastructure/runner';
export type { CommitMeta, DiffResponse } from '@/infrastructure/treeDiff';
export type {
  Branch,
  Conversation,
  LLMProviderInfo,
  Project,
  ProjectDetail,
  ProjectVisibility,
  Turn,
} from '@/infrastructure/types';
