/**
 * Queries Module
 *
 * CRUD operations using Drizzle ORM.
 * All functions take a database instance as first parameter.
 */

// Closing and erasing an account
export {
  closeAccount,
  DELETION_GRACE_DAYS,
  deletionCutoff,
  eraseAccount,
  eraseDeletedProjects,
  findAccountsToErase,
  isAccountClosed,
  reopenAccount,
} from './account-closure';
export {
  type AgentDraftStatus,
  type CreateAgentDraftInput,
  findAgentDraftById,
  findAgentDraftsByProject,
  insertAgentDraft,
  type ListAgentDraftsOptions,
} from './agent-drafts';
// API Keys
export {
  type CreateApiKeyInput,
  createApiKey,
  findApiKeyById,
  findApiKeyByValue,
  isAppConnectionKey,
  listApiKeys,
  revokeApiKey,
  touchLastUsed,
} from './api-keys';
export * from './automations';
// Autopilot
export {
  type AutopilotConfigOutput,
  getAutopilotConfig,
  updateAutopilotConfig,
} from './autopilot';
// Branches
export {
  type CreateBranchInput,
  deleteBranch,
  ensureMainBranch,
  findBranchByName,
  findBranchesByProject,
  findBranchLike,
  findCurrentBranch,
  insertBranch,
  isCommitOnAnotherBranch,
  type ListBranchesOptions,
  listDraftsOfDeletedBranch,
  lockBranch,
  reopenDrafts,
  switchBranch,
} from './branches';
// Business Rules
export {
  type BusinessRuleConfig,
  getBusinessRules,
  putBusinessRules,
} from './business-rules';
export {
  assertSameChangeSource,
  type ChangeSource,
  ChangeSourceConflictError,
  confirmChangeSource,
  insertChangeSource,
  listChangeSources,
  type QuoteCheck,
  type QuoteContext,
  type ReportedSourceInput,
} from './change-sources';
export * from './check-counts';
// Collaboration lifecycle
export {
  CollaborationStorageError,
  type CollaborationStorageErrorCode,
  createPostgresCollaborationLifecycleUnitOfWork,
  lockCollaborationNamespace,
  type PostgresCollaborationLifecycleTransaction,
  type PostgresCollaborationLifecycleUnitOfWork,
  type StoredCollaborationInvitationDto,
  type StoredCollaborationInvitationInsert,
  type StoredCollaborationInvitationTarget,
  type StoredCollaborationPrincipalDto,
  type StoredCollaborationPrincipalKind,
  type StoredInvitationStatus,
  type StoredMembershipStatus,
  type StoredNamespaceMemberRole,
  type StoredNamespaceMembershipDto,
  type StoredNamespaceOwnershipTransferPlan,
  type StoredNamespaceRole,
  type StoredProjectGrantDto,
  type StoredProjectGrantRole,
  type StoredProjectInvitationRole,
  type StoredProjectTransferPlan,
} from './collaboration-lifecycle';
export {
  findCollaborationInvitationViewById,
  findCollaborationInvitationViewByTokenHash,
  listNamespaceAccountFacts,
  listNamespaceInvitationViews,
  listNamespaceMemberViews,
  listProjectGrantViews,
  listProjectInvitationViews,
  listReceivedInvitationViews,
  type StoredNamespaceAccountFacts,
  type StoredNamespaceMemberView,
  type StoredPrincipalProfile,
  type StoredProjectGrantView,
  type StoredReceivedInvitationView,
} from './collaboration-reads';
// Comparisons (saved A/B comparison snapshots)
export {
  type CreateComparisonInput,
  createComparison,
  deleteComparison,
  getComparison,
  type ListComparisonsOptions,
  listComparisons,
} from './comparisons';
export * from './connected-app-requests';
export * from './content-snapshots';
// Conversation Contexts (per-conversation context customization)
export { getConversationContext, setConversationContext } from './conversation-contexts';
// Conversations
export {
  ConversationHistoryReferencedError,
  type ConversationReader,
  type CreateConversationInput,
  deleteConversation,
  deleteConversationAndUnlinkSources,
  findConversationById,
  findConversationsByProject,
  findWithheldConversation,
  getConversationActivity,
  getConversationTurnCount,
  insertConversation,
  isConversationOwner,
  type ListConversationsOptions,
  markConversationCommitted,
  markProjectConversationsCommitted,
  ownConversations,
  renameConversation,
  setAliasIfNull,
  type UpdateConversationInput,
  updateConversation,
} from './conversations';
// Deploy Agents (for Deploy page, different from agent layer)
export {
  type CreateDeployAgentInput,
  deleteDeployAgent,
  findDeployAgentById,
  findDeployAgents,
  insertDeployAgent,
  type ListDeployAgentsOptions,
  type UpdateDeployAgentInput,
  updateDeployAgent,
} from './deployAgents';
export { copyDraftRecords, insertDraftMoves, listDraftMoves } from './draft-moves';
// Drafts (Workbench)
export {
  advanceCleanWorkspaceAfterMerge,
  ConflictError,
  commitDraft,
  DraftAuthoringConflictError,
  deleteDraft,
  findDraftById,
  findSchemaStartupWorkspace,
  findWorkspaceDraft,
  findWorkspaceDraftForOwner,
  findWorkspaceDraftOwner,
  insertDraft,
  type ListDraftOptions,
  listDraftsByProject,
  listOpenWorkspaceDrafts,
  listWorkspaceDrafts,
  listWorkspaceDraftsForOwner,
  listWorkspaceSummaries,
  NotFoundError,
  renewWorkspaceAuthoring,
  saveWorkspaceSchemaPreparation,
  sealWorkspaceAuthoring,
  transactWorkspaceAuthoring,
  transactWorkspaceReconciliation,
  type UpdateDraftInput,
  updateDraft,
  upsertWorkspaceDraft,
  type WorkspaceDraftInput,
  type WorkspaceOwner,
} from './drafts';
export * from './explore-activity';
// Agent Drafts (formerly drafts_v2)
export {
  listPublicCatalogTagSuggestions,
  type PublicCatalogTagKind,
} from './explore-tag-suggestions';
// Extraction Feedback (Anchoring L4)
export { type AdaptiveFeedbackStats, getAdaptiveFeedbackStats } from './extraction-feedback';
export * from './field-order';
// Global Settings (key-value config store)
export { deleteGlobalSetting, getGlobalSetting, setGlobalSetting } from './global-settings';
export * from './last-seen-versions';
// Leaf History (generation history for leaves)
// Leaf Output Edits (Item 17 — Constraint Reverse Learning)
// Leaves (owns constraints, output, validation)
export {
  createLeaf,
  findLeafById,
  findLeavesByCommit,
  findLeavesByProject,
  type ListLeavesOptions,
  type UpdateLeafInput,
  updateLeaf,
  updateLeafOutput,
} from './leaves';
export {
  findMaterialFile,
  hasMaterialFile,
  type MaterialFile,
  MaterialFileConflictError,
  saveMaterialFile,
} from './material-files';
// Materials (raw imported source objects)
export {
  archiveMaterial,
  createMaterial,
  deleteMaterial,
  findMaterialById,
  findMaterialByProjectHash,
  findMaterialsByIds,
  findMaterialsByProject,
  type ListMaterialsOptions,
  lockMaterialsForAuthoring,
  restoreArchivedMaterial,
} from './materials';
// Merge Drafts (Pending merge operations)
export {
  type CreateMergeDraftInput,
  commitMergeDraft,
  createMergeDraft,
  getMergeDraft,
  type MergeDraftStatus,
  type UpdateMergeDraftInput,
  updateMergeDraft,
} from './merge-drafts';
// Observable Metrics (event tracking)
export {
  findNamespaceMembershipForPrincipal,
  findProjectAuthorityFacts,
  findProjectsAuthorityFacts,
  type StoredAuthorityPrincipal,
  type StoredPrincipalKind,
  type StoredProjectAuthorityFacts,
} from './namespace-authority';
// Namespaces
export {
  DEFAULT_ORGANIZATION_NAMESPACE_ID,
  DEFAULT_ORGANIZATION_NAMESPACE_SLUG,
  findNamespaceById,
  findNamespaceBySlug,
  findPersonalNamespaceByOwner,
  insertPersonalNamespace,
} from './namespaces';
// Node Modifications (audit trail)
export * from './page-designs';
// Cursor Pagination
export { type CursorPage, decodeCursor, encodeCursor, toCursorPage } from './pagination';
// Pins (source selection for commits and context)
export {
  createPin,
  deletePin,
  findPinById,
  findPinsByProject,
  findPinsByType,
  type ListPinsOptions,
  updatePinAssertions,
} from './pins';
export * from './project-check-records';
export { listProjectsWithSeveralEditors, SHARED_MAIN_POLICY_URI } from './project-editors';
export { withLocalIds } from './project-import-ids';
export * from './project-issues';
export { findProjectLogo, type ProjectLogo, saveProjectLogo } from './project-logos';
export * from './project-origins';
export * from './project-reviews';
export {
  type ChangeProjectVisibilityInput,
  type ChangeProjectVisibilityResult,
  changeProjectVisibility,
  listProjectVisibilityEvents,
  type ProjectPublicReading,
  type ProjectVisibility,
  type ProjectVisibilityActorKind,
  ProjectVisibilityConflictError,
} from './project-visibility';
// Projects
export {
  type CreateProjectInput,
  claimUnownedProjects,
  deleteProject,
  findMainStateDocuments,
  findProjectById,
  findProjectByIdIncludingDeleted,
  findProjectListCounts,
  findProjectListDetails,
  findProjects,
  findProjectWithStats,
  findUnownedProjects,
  insertProject,
  type ListProjectsOptions,
  type ProjectStats,
  type ProjectWithStats,
  permanentDeleteProject,
  restoreProject,
  updateProject,
} from './projects';
// Local provider credentials (provider-family settings stored in global_settings)
export {
  deleteProviderCredential,
  getProviderCredentialBundle,
  type LocalProviderId,
  type ProviderCredentialBundle,
  type UpdateProviderCredentialTestResultInput,
  type UpsertProviderCredentialInput,
  updateProviderCredentialTestResult,
  upsertProviderCredential,
} from './provider-credentials';
// Pull Requests
export {
  type AddPullRequestActivityInput,
  acquirePullRequestLock,
  addPullRequestActivity,
  type CreatePullRequestInput,
  createPullRequest,
  findActivePullRequestByBranches,
  findPullRequestByNumber,
  listActivePullRequestsFromBranch,
  listPullRequestActivity,
  listPullRequestChecks,
  listPullRequestPage,
  listPullRequestsByProject,
  type PullRequestActivityType,
  type PullRequestCheckKind,
  type PullRequestCheckStatus,
  type PullRequestDiffSummary,
  type PullRequestStatus,
  type ReplacePullRequestCheckInput,
  replacePullRequestChecks,
  type UpdatePullRequestInput,
  updatePullRequest,
} from './pull-requests';
// Persistent distributed rate-limit counters
export {
  type ConsumeRateLimitInput,
  type ConsumeRateLimitResult,
  cleanupExpiredRateLimitBuckets,
  consumeRateLimit,
} from './rate-limits';
// Recipes (workflow automation)
export {
  type CreateRecipeInput,
  createRecipe,
  deleteRecipe,
  findRecipeById,
  findRecipesByEvent,
  listRecipesByProject,
  type RecipeOutput,
  type UpdateRecipeInput,
  updateRecipe,
} from './recipes';
export * from './repository-agent-delegations';
export * from './repository-object-addresses';
export * from './repository-paths';
// Runs (Engine → Runner → n8n flow)
export {
  acknowledgeRepositoryRun,
  type ConfigurationStats,
  type CreateRunInput,
  deleteRun,
  getConfigurationStats,
  getRun,
  getRunByRunnerRunId,
  getRunFilterOptions,
  getTimedOutRuns,
  insertRun,
  type ListRunsOptions,
  listRuns,
  markRunAsTimeout,
  type RunStatus,
  reserveRepositoryRun,
  type UpdateRunInput,
  updateRun,
} from './runs';
export * from './schema-studio';
// Demo workspace seed (fresh-install no-key replay)
export {
  type DemoWorkspaceSeedMarker,
  getDemoWorkspaceSeedKey,
  type SeedDemoWorkspaceOptions,
  type SeedDemoWorkspaceResult,
  seedDemoWorkspace,
} from './seed-demo-workspace';
// Segment Embeddings
export {
  bufferToFloat32Array,
  type CreateSegmentEmbeddingInput,
  type CreateSegmentEmbeddingsBatchInput,
} from './segmentEmbeddings';
// Browser sessions
export {
  type CreateSessionInput,
  createSession,
  deleteExpiredSessions,
  findActiveSessionByToken,
  findSessionById,
  listActiveSessions,
  revokeSession,
  revokeUserSessions,
  type SessionAuthMethod,
  touchSessionLastSeen,
  type WebSession,
} from './sessions';
// Share Tokens
export {
  type CreateShareTokenInput,
  createShareToken,
  findShareTokenById,
  findShareTokenByToken,
  findShareTokensByEntity,
  revokeShareToken,
} from './share-tokens';
// Repository-owned source/evidence read projection
export {
  type ConversationSourceEvidenceRecord,
  type GetConversationSourceEvidenceInput,
  getConversationSourceEvidence,
} from './source-evidence';
export {
  type ConversationSourceCommitReference,
  hasConversationSourceCommitReferences,
  listConversationCommitReferences,
} from './source-evidence-references';
export * from './source-ingestion';
// Source Text Revisions
export {
  findLatestSourceTextRevisionByTurn,
  findSourceTextRevisionById,
  hashSourceText,
  type InsertSourceTextRevisionInput,
  insertSourceTextRevision,
  listSourceTextRevisionsByConversation,
  type SourceTextRevisionAction,
  type SourceTextRevisionSpan,
  type SourceTextRevisionStatus,
  type SourceTextRevisionTurnRole,
  type UpdateSourceTextRevisionInput,
  updateSourceTextRevision,
} from './source-text-revisions';
export * from './state-presentations';
export * from './stored-bytes';
// Templates (reusable prompt templates)
export {
  type CreateTemplateInput,
  createTemplate,
  deleteTemplate,
  findTemplateById,
  type ListTemplatesOptions,
  listTemplateAudit,
  listTemplates,
  type TemplateAuditActor,
  type TemplateProvenance,
} from './templates';
// Token Usage (LLM token metering)
export {
  estimateCost,
  getUsageByEndpoint,
  getUsageByModel,
  getUsageByProject,
  getUsageSummary,
  getUsageTotal,
  type RecordUsageInput,
  recordUsage,
  type TokenUsageOutput,
  type UsageByEndpointRow,
  type UsageByModelRow,
  type UsageByProjectRow,
  type UsageSummaryOptions,
  type UsageSummaryRow,
  type UsageTotal,
  type UsageTotalOptions,
} from './token-usage';
// Transition Decision/Commit command idempotency receipts
export * from './transition-command-receipts';
// CommitV2 repository path
export {
  type CreatedTransitionCommit,
  type CreateTransitionCommitInput,
  createTransitionCommit,
  DecisionAuthorizationConflictError,
  DecisionNotAuthorizedError,
  DecisionRecordConflictError,
  DecisionRecordIntegrityError,
  getRepositoryDecisionAudit,
  getRepositoryDecisionAuditByDigest,
  getTransitionCommit,
  getTransitionRefHead,
  getTransitionViewForCommit,
  getVerifiedTransitionCommitGraph,
  importedActorId,
  listCommitHistory,
  listRepositoryDecisionAudit,
  listTransitionCommitProjectIds,
  listTransitionCommits,
  type RepositoryDecisionAuditEntry,
  recordRepositoryDecision,
  recordRepositoryDecisionAuthorization,
  SupersededYOpsLogIdsError,
  TransitionCommitGraphIntegrityError,
  TransitionHeadConflictError,
  TransitionParentHeadMismatchError,
  TransitionParentProjectMembershipError,
  TransitionProjectionAuthorizationInvalidError,
  type TransitionRefHead,
  TransitionRefHeadIntegrityError,
  TransitionRefNotFoundError,
  TransitionYOpsLogAlreadyConsumedError,
  TransitionYOpsLogMembershipError,
  type VerifiedTransitionCommitGraph,
} from './transition-commits';
// Transition history pages
export { TransitionHistoryReader, type TransitionHistoryRow } from './transition-history';
// Transition Proposal and Statement project memberships
export * from './transition-memberships';
// Transition AcceptancePolicy bindings
export {
  type BindTransitionPolicyInput,
  bindTransitionPolicy,
  getTransitionPolicyBinding,
  listTransitionPolicyBindings,
  type TransitionPolicyBinding,
  TransitionPolicyBindingIntegrityError,
  TransitionPolicyResourceConflictError,
  unbindTransitionPolicy,
} from './transition-policy-bindings';
export {
  acquireTransitionPolicyBindingLock,
  acquireTransitionReviewLock,
  type TransitionReviewLockResult,
} from './transition-review-lock';
export * from './transition-review-snapshots';
export * from './transition-verification-receipts';
// Tree State (source-of-truth for current trees)
// Turns
export {
  type CreateTurnInput,
  findLastTurnInConversation,
  findTurnByHash,
  findTurnChain,
  findTurnsByConversation,
  findTurnsByHashes,
  insertTurn,
  type ListTurnsOptions,
  lockTurnsForAuthoring,
  TurnWindowError,
} from './turns';
// Users & Accounts (multi-provider authentication)
export {
  type CreateLocalUserInput,
  type CreateUserInput,
  createAccount,
  createLocalUser,
  createUser,
  DELETED_USER,
  findAccountByProvider,
  findAccountsByUser,
  findOrCreateUser,
  findUserByEmail,
  findUserById,
  findUserByUsername,
  findUserProfilesByIds,
  normalizeEmail,
  normalizeUsername,
  searchUserProfiles,
  type UnlinkAccountResult,
  type UserSearchProfile,
  unlinkAccount,
  updateUser,
} from './users';
// Workspace Validation Runs
export {
  type CreateValidationFindingInput,
  type CreateValidationRunInput,
  type CreateValidationStepRunInput,
  createValidationFinding,
  createValidationRun,
  createValidationStepRun,
  findLatestValidationRunByWorkspace,
  findValidationRunDetailsById,
  findValidationRunProjectId,
  type ValidationFindingOutput,
  type ValidationFindingSeverity,
  type ValidationGateStatus,
  type ValidationRunDetailsOutput,
  type ValidationRunOutput,
  type ValidationRunStatus,
  type ValidationStepRunOutput,
  type ValidationStepRunStatus,
} from './validation-runs';
// Webhooks (event subscriptions)
export {
  type CreateWebhookInput as CreateWebhookStorageInput,
  createWebhook,
  deleteWebhook,
  findWebhookById,
  findWebhooksByEvent,
  listWebhooks,
  type UpdateWebhookInput as UpdateWebhookStorageInput,
  updateWebhook,
  type WebhookOutput,
} from './webhooks';
export * from './workspace-deliveries';
// YOps Log (Phase 2 — semantic yops tracking)
export {
  acquireProjectSupersedeLock,
  archiveYOpsLogEntryForUndo,
  deleteYOpsLogEntry,
  findCommitHashesByYOpsLogIds,
  getYOpsForTransitionCommit,
  getYOpsLogEntry,
  type InsertYOpsLogInput,
  insertYOpsLogEntry,
  listActiveYOpsLogByConversation,
  listLegacyYOpsEvidencePage,
  listYOpsLogByConversation,
  supersedeActiveLLMSuggestions,
  supersedeActiveUncommittedYOpsLogEntries,
  supersedeYOpsLogEntryForRepair,
} from './yops-log';
export {
  type ListYSchemaCatalogOptions,
  listYSchemaCatalogReleases,
  type YSchemaCatalogRelease,
} from './yschema-catalog';
export {
  type FindYSchemaArtifactVersionInput,
  findImportedLibrarySchema,
  findProjectFieldOrder,
  findPublicYSchemaIdentity,
  findYSchemaArtifactVersion,
  findYSchemaCompositionSnapshot,
  IMPORTED_LIBRARY_SCHEMA,
  type ListProjectYSchemaVersionHistoryOptions,
  type ListYSchemaArtifactsOptions,
  listProjectYSchemaVersionHistory,
  listPublicYSchemaArtifactVersionRefs,
  listYSchemaArtifactVersions,
  type PublishYSchemaArtifactVersionInput,
  publishYSchemaArtifactVersion,
  type SaveYSchemaCompositionSnapshotInput,
  saveYSchemaCompositionSnapshot,
  type UpdateYSchemaArtifactIdentityInput,
  type UpsertYSchemaArtifactVersionInput,
  updateYSchemaArtifactIdentity,
  upsertYSchemaArtifactVersion,
  type YSchemaArtifactVersionView,
  type YSchemaArtifactVisibility,
} from './yschema-registry';
// YSchema Validation Runs
export {
  type CreateYSchemaValidationRunInput,
  createYSchemaValidationRun,
  findLatestYSchemaValidationRun,
  findYSchemaValidationRunById,
  type YSchemaValidationRunOutput,
  type YSchemaValidationRunStatus,
} from './yschema-validation-runs';
