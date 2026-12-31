import type { WorkspaceAuthoringCapability, WorkspaceMove } from './workspace-authoring';
/**
 * T3X API Client Types
 */

import type {
  ActionCapabilityView,
  ClaimView,
  TransitionGraphViewV1 as CoreTransitionGraphViewV1,
  TreeDiff,
} from '@t3x-dev/core';

// Common types
export interface PaginationParams {
  limit?: number;
  offset?: number;
}

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
}

export interface ApiErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
}

export type ApiResponse<T> = ApiSuccessResponse<T> | ApiErrorResponse;

// Project types
export type ProjectVisibility = 'private' | 'unlisted' | 'public';
export type ProjectPublicReading = 'introduction' | 'values';

export interface Project {
  repository_profile?: import('./repository-profile').RepositoryProfile;
  /** Present on authorized project list and detail responses. */
  can_edit?: boolean;
  can_manage_agent_access?: boolean;
  /** Delete capability returned by authorized project lists. */
  can_delete?: boolean;
  deleted_at?: string | null;
  /** Management capabilities returned by status=deleted lists. */
  can_restore?: boolean;
  can_permanently_delete?: boolean;
  namespace?: string | null;
  namespace_id?: string | null;
  canonical_path?: string | null;
  path_status?: 'ready' | 'pending_migration';
  project_id: string;
  name: string;
  visibility: ProjectVisibility;
  /** What a public project shows without access. */
  public_reading?: ProjectPublicReading;
  /** What this project was copied from. Only on a single project. */
  started_from?: {
    kind: 'template' | 'project';
    /** The address of the source, as `owner/name`. */
    name: string;
    /** A release version, or the commit of a project. */
    version: string;
    title: string;
    with_content: boolean;
    checkpoint_commit: string;
  };
  created_at: string;
  metadata: Record<string, unknown> | null;
  /** The newest commit on any branch, on lists that include counts. */
  /** How many values main holds, on lists that ask for it. Left out for a very large State. */
  fields_count?: number | null;
  last_change?: { message: string | null; at: string } | null;
}

export interface ProjectWithStats extends Project {
  conversations_count: number;
  turns_count: number;
  commits_count: number;
  branches_count: number;
}

export interface CreateProjectInput {
  /** Defaults to private. Only an empty project may be published during creation. */
  visibility?: 'private' | 'public';
  confirm_publication?: boolean;
  public_reading?: ProjectPublicReading;
  initialize_readme?: boolean;
  tags?: string[];
  namespace?: string;
  /** Initialize a private repository with a deterministic, editable PRD; no AI call. */
  starter?: 'prd-v1';
  /** Start from one published Schema, with its finished example or only its structure. */
  template?: { name: string; version: string; hash?: string; with_content: boolean };
  /** Start from a public project that shares its values. */
  copy?: { project_id: string; with_content: boolean };
  name: string;
  metadata?: Record<string, unknown>;
}

export interface UpdateProjectInput {
  repository_profile?: import('./repository-profile').RepositoryProfilePatch;
  name?: string;
  metadata?: Record<string, unknown>;
}

export interface ChangeProjectVisibilityInput {
  expected_visibility: ProjectVisibility;
  visibility: ProjectVisibility;
  confirm_publication?: boolean;
  public_reading?: ProjectPublicReading;
}

export interface ChangeProjectVisibilityResult {
  project: Project;
  changed: boolean;
  evidence_id: string | null;
}

export interface ListProjectsResponse {
  /** Echoed for deleted lists, including empty results. */
  status?: 'deleted';
  projects: Project[];
  limit: number;
  offset: number;
}

export interface ListProjectsParams extends PaginationParams {
  namespace?: string;
  status?: 'active' | 'deleted';
}

// Conversation types
/** 'private': only its owner reads it. 'project': members of the project can too, from a link. */
export type ConversationVisibility = 'project' | 'private';

export interface Conversation {
  conversation_id: string;
  project_id: string;
  title: string | null;
  alias?: string | null;
  parent_commit_hash?: string | null;
  committed_as?: string | null;
  committed_at?: string | null;
  has_pending_changes?: boolean;
  turns_count?: number;
  /** When the newest message was written. Null before the first one. */
  last_message_at?: string | null;
  created_at: string;
  metadata: Record<string, unknown> | null;
  /** Left out by servers older than conversation links. */
  visibility?: ConversationVisibility;
}

export interface UpdateConversationInput {
  title?: string;
  visibility?: ConversationVisibility;
}

export interface CreateConversationInput {
  project_id: string;
  title?: string;
  metadata?: Record<string, unknown>;
}

export interface ListConversationsResponse {
  conversations: Conversation[];
  limit: number;
  offset: number;
}

// Turn types
export type TurnRole = 'user' | 'assistant' | 'system' | 'tool';

export interface Turn {
  turn_hash: string;
  parent_turn_hash: string | null;
  project_id: string;
  conversation_id: string;
  role: TurnRole;
  content: string;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

export interface CreateTurnInput {
  project_id: string;
  conversation_id: string;
  role: TurnRole;
  content: string;
}

export interface ListTurnsResponse {
  turns: Turn[];
  limit: number;
  offset: number;
}

// Repository source/evidence types
export type SourceAvailabilityMode = 'available' | 'partial' | 'unavailable';
export type SourceAvailabilityReason = 'SOURCE_RECORD_MISSING' | 'TURN_PAGE_INCOMPLETE';

export interface ConversationSource {
  type: 'conversation';
  id: string;
  project_id: string;
  title: string | null;
  alias: string | null;
  parent_commit_hash: string | null;
  committed_as: string | null;
  committed_at: string | null;
  created_at: string;
  metadata: Record<string, unknown> | null;
  provider: string | null;
  model: string | null;
}

export interface SourceEvidenceTurn {
  turn_hash: string;
  parent_turn_hash: string | null;
  role: TurnRole;
  content: string;
  language: string | null;
  rings: unknown | null;
  content_blocks: unknown[] | null;
  created_at: string;
}

export interface SourceEvidenceRevision {
  revision_id: string;
  turn_hash: string;
  turn_role: TurnRole;
  action: 'add' | 'edit' | 'delete';
  selected_text: string;
  replacement_text: string;
  content: string;
  spans: Array<{
    id: string;
    action: 'add' | 'edit' | 'delete';
    start: number;
    end: number;
    text: string;
    original_text: string;
  }>;
  base_content_hash: string;
  status: 'saved' | 'patched' | 'no_patch' | 'patch_failed' | 'synced' | 'discarded';
  created_at: string;
  updated_at: string;
}

export interface SourceCommitReference {
  commit_digest: string;
  recorded_at: string;
  intent: string | null;
  evidence_refs: Array<{
    resource: { uri: string; mediaType: string; digest: string };
    locator: { scheme: string; value: unknown };
  }>;
}

export interface ConversationSourceEvidence {
  availability: {
    mode: SourceAvailabilityMode;
    reasons: SourceAvailabilityReason[];
  };
  source: ConversationSource | null;
  turns: {
    items: SourceEvidenceTurn[];
    total: number;
    limit: number;
    offset: number;
    completeness: 'complete' | 'partial';
  };
  revisions: SourceEvidenceRevision[];
  evidence_selection: {
    mode: 'immutable_refs';
    turn_hashes: string[];
  };
  referring_commits: SourceCommitReference[];
}

export interface LegacyYOpsEvidence {
  mode: 'historical_evidence';
  authoritative_for_project_state: false;
  items: Array<{
    id: string;
    conversation_id: string;
    project_id: string;
    source: string;
    turn_hash: string | null;
    topic_id: string | null;
    yops: unknown;
    metadata: unknown | null;
    created_at: string;
    lifecycle: {
      status: 'committed' | 'superseded' | 'legacy_uncommitted';
      superseded_at: string | null;
      committed_by: string[];
    };
  }>;
  page: {
    total: number;
    limit: number;
    offset: number;
  };
}

export interface LegacyYOpsEvidenceParams extends PaginationParams {
  topicId?: string;
  archivedOnly?: boolean;
  order?: 'asc' | 'desc';
}

export interface CommitDescriptorV2 {
  kind: 'commit';
  schema: 't3x/commit/v2';
  digest: string;
}

export interface RepositoryCommitV2 {
  schema: 't3x/commit/v2';
  parents: CommitDescriptorV2[];
  decision: { kind: 'statement'; schema: 't3x/statement/v1'; digest: string };
  result: { kind: 'state'; schema: 't3x/state/v1'; digest: string };
}

export interface CreatedRepositoryCommit {
  digest: string;
  ref_name: string;
  object: RepositoryCommitV2;
}

export interface CommitDisplayFields {
  committed_by?: TransitionActorRef | null;
  decided_by?: TransitionActorRef | null;
  operation_count?: number;
  message?: string | null;
  /** Entries renamed or moved since the first parent, oldest first. */
  moves?: Array<{ from: string; to: string }>;
}

export interface StoredRepositoryCommit extends CommitDisplayFields {
  address_number?: string;
  digest: string;
  recorded_at: string;
  object: RepositoryCommitV2;
}

export interface CommitHistoryProjectionV2 extends CommitDisplayFields {
  address_number?: string;
  format: 'transition_v2';
  id: string;
  schema: 't3x/commit/v2';
  parents: string[];
  recordedAt: string;
  result: {
    mode: 'state_descriptor';
    descriptor: { kind: 'state'; schema: 't3x/state/v1'; digest: string };
  };
  assurance: {
    mode: 'decision_bound';
    decision: { kind: 'statement'; schema: 't3x/statement/v1'; digest: string };
  };
}

export interface CommitRepositoryStateInput {
  project_id: string;
  content: {
    trees: unknown[];
    relations?: unknown[];
  };
  branch?: string;
  expected_head: string | null;
  message?: string;
  source_conversation_id?: string;
}

export interface ListCommitsResponse {
  commits: CommitHistoryProjectionV2[];
}

// Branch types
export interface Branch {
  branch_id: string;
  project_id: string;
  name: string;
  head_commit_hash: string | null;
  description?: string | null;
  created_at: string;
}

export interface CreateBranchInput {
  project_id: string;
  name: string;
  head_commit_hash?: string;
  parent_branch?: string;
  description?: string;
}

export interface ListBranchesResponse {
  branches: Branch[];
  limit: number;
  offset: number;
}

// Diff types
export interface DiffResult {
  changes: DiffChange[];
  stats: {
    added: number;
    removed: number;
    modified: number;
  };
}

export interface DiffChange {
  type: 'added' | 'removed' | 'modified';
  path: string;
  old_value?: unknown;
  new_value?: unknown;
}

interface ComparedCommit {
  digest: string;
  rationale: string | null;
  actor: { kind: 'human' | 'agent' | 'service'; id: string };
  recorded_at: string;
}

export type CommittedStateComparison = { base: ComparedCommit; target: ComparedCommit } & (
  | { diff: TreeDiff }
  | ({ kind: 'document' } & DiffResult)
);

export interface TwoWayDiffInput {
  base_commit_hash: string;
  target_commit_hash: string;
  project_id?: string;
}

// Rename conversation
export interface RenameConversationInput {
  alias: string;
}

export interface RenameConversationResult {
  conversation_id: string;
  alias: string;
}

// Pin types
export interface Pin {
  id: string;
  project_id: string;
  type: 'conversation' | 'conversation_turn' | 'leaf' | 'import';
  ref_id: string;
  selected_assertion_ids: string[];
  pinned_at: string;
}

export interface CreatePinInput {
  type: 'conversation' | 'conversation_turn' | 'import';
  ref_id: string;
  selected_assertion_ids?: string[];
}

export interface ListPinsResponse {
  pins: Pin[];
}

// One project as one file
export interface ImportedProject {
  project_id: string;
  name: string;
  canonical_path: string | null;
  versions: number;
  branches: number;
  conversations: number;
  files: number;
  /** Conversations of other people that the exporter could not take along. */
  conversations_left_out: number;
}

export interface AddedProjectVersions {
  versions: number;
  conversations: number;
  files: number;
  conversations_left_out: number;
  branches: {
    name: string;
    /** `apart`: the versions wait on the branch `kept_as` for a pull request. */
    outcome: 'added' | 'moved' | 'unchanged' | 'apart';
    kept_as: string;
    head: string | null;
  }[];
}

// Health types
export interface HealthResponse {
  status: 'ok' | 'degraded' | 'error';
  version: string;
  uptime: number;
}

// Status types
export interface StatusResponse {
  status: string;
  version: string;
  uptime: number;
  database: string;
  projects_count: string;
}

// Generation types
export type GenerationContentBlock =
  | { type: 'text'; text: string }
  | {
      type: 'image';
      source: {
        type: 'base64';
        media_type: 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';
        data: string;
      };
    };

export interface GenerationMessage {
  role: 'user' | 'assistant' | 'system';
  content: string | GenerationContentBlock[];
}

export interface GenerationRequest {
  messages: GenerationMessage[];
  provider?: string;
  model?: string;
  temperature?: number;
  max_tokens?: number;
  project_id?: string;
  web_search?: boolean;
  thinking?: boolean;
}

export interface GenerationResponse {
  content: string;
  model: string;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
  };
  finish_reason?: string;
}

export interface GenerationProviderCatalog {
  providers: string[];
  default: string;
}

export interface GenerationModelCatalog {
  default_provider: string | null;
  generation_provider_order: string[];
  providers: Array<{
    name: string;
    label: string;
    available: boolean;
    default_model?: string | null;
    models: Array<{
      id: string;
      label: string;
      capabilities: string[];
      max_output_tokens: number;
    }>;
  }>;
}

export interface ProjectSourceMaterial {
  id: string;
  project_id: string;
  source_type: 'document' | 'url' | 'platform' | 'image';
  title: string;
  mime_type: string | null;
  content_hash: string;
  content_excerpt: string;
  archived_at: string | null;
}

export interface ProjectSourceMaterialPage {
  material_id: string;
  page: number;
  page_count: number;
  text: string;
  /** False for a scan or a picture. */
  readable: boolean;
}

export interface SourceThreadMemory {
  text: string;
  token_estimate: number;
  sources: Array<{
    type: 'commit' | 'conversation' | 'leaf' | 'import';
    id: string;
    title?: string;
  }>;
}

export type SourceThread = Conversation;
export type CreateSourceThreadInput = CreateConversationInput;
export type ListSourceThreadsResponse = ListConversationsResponse;
export type RenameSourceThreadInput = RenameConversationInput;
export type RenameSourceThreadResult = RenameConversationResult;
export type SourceThreadTurn = Turn;
export type AppendSourceThreadTurnInput = CreateTurnInput;
export type ListSourceThreadTurnsResponse = ListTurnsResponse;
export type SourceThreadEvidence = ConversationSourceEvidence;

export interface GenerationCapability {
  complete(input: GenerationRequest): Promise<GenerationResponse>;
  providers(): Promise<GenerationProviderCatalog>;
}

export interface SourceThreadCapability {
  list(projectId: string, params?: PaginationParams): Promise<ListSourceThreadsResponse>;
  get(id: string): Promise<SourceThread>;
  create(input: CreateSourceThreadInput): Promise<SourceThread>;
  remove(id: string): Promise<void>;
  rename(id: string, input: RenameSourceThreadInput): Promise<RenameSourceThreadResult>;
  listTurns(
    sourceThreadId: string,
    params?: PaginationParams & { order?: 'asc' | 'desc' }
  ): Promise<ListSourceThreadTurnsResponse>;
  getTurn(hash: string): Promise<SourceThreadTurn>;
  getTurnChain(hash: string): Promise<SourceThreadTurn[]>;
  appendTurn(input: AppendSourceThreadTurnInput): Promise<SourceThreadTurn>;
  memory(id: string): Promise<SourceThreadMemory>;
  evidence(
    projectId: string,
    conversationId: string,
    params?: PaginationParams
  ): Promise<SourceThreadEvidence>;
  legacyYOpsEvidence(
    projectId: string,
    conversationId: string,
    params?: LegacyYOpsEvidenceParams
  ): Promise<LegacyYOpsEvidence>;
}

/** Persisted Repository Review Workspace projection. */
export type RepositoryWorkspace = Record<string, unknown> & {
  id: string;
  projectId: string;
  revision?: number;
};

export interface ListRepositoryWorkspacesResponse {
  workspaces: RepositoryWorkspace[];
}

export interface RepositoryWorkspaceEnvelope {
  candidate_id: string;
  yops_draft_id?: string;
  workspace: RepositoryWorkspace;
}

export interface CreateWorkspaceExtractionProposalInput {
  source: {
    type: 'conversation';
    id: string;
    turn_hashes: string[];
  };
  provider?: string;
  model?: string;
  if_revision?: number;
}

export interface WorkspaceExtractionProposalEnvelope {
  candidate_id: string;
  proposal: Record<string, unknown> & {
    schema: 't3x.dev/workspace-extraction-proposal/v1';
    operations: unknown[];
  };
  workspace: RepositoryWorkspace;
}

export interface WorkspaceTransitionContent {
  trees: unknown[];
  relations?: unknown[];
}

export interface WorkspaceTransitionPrecondition {
  workspace_revision: number;
  ref_head: string | null;
  effect_digest: string;
  proposal_digest: string;
  statement_digests: string[];
  policy_digest: string;
}

export interface ReviewWorkspaceTransitionInput {
  content: WorkspaceTransitionContent;
  why?: string;
  if_revision?: number;
}

export interface DecideWorkspaceTransitionInput {
  transition_id?: string;
  content?: WorkspaceTransitionContent;
  why?: string;
  outcome: 'accepted' | 'overridden' | 'rejected';
  decision_reason?: string;
  precondition: WorkspaceTransitionPrecondition;
}

export interface ReviewSnapshotV1 {
  schema: 't3x.application/review-snapshot/v1';
  version: 1;
  snapshotId: string;
  snapshotDigest: string;
  createdAt: string;
  supersedes?: {
    snapshotId: string;
    snapshotDigest: string;
  };
  projectId: string;
  workspaceId: string;
  transitionId: string;
  request: {
    kind: TransitionControlPlaneView['request_kind'];
    id: string;
    createdAt: string;
  };
  review: {
    digest: string;
    precondition: {
      workspaceRevision: number;
      refName: string;
      refHead: string | null;
      effectDigest: string;
      proposalDigest: string;
      statementDigests: string[];
      policyDigest: string;
    };
  };
  objects: {
    base: TransitionObjectDescriptor;
    result: TransitionObjectDescriptor;
    effect: TransitionObjectDescriptor;
    proposal: TransitionObjectDescriptor;
    statements: TransitionObjectDescriptor[];
    decision?: TransitionObjectDescriptor;
    commit?: TransitionObjectDescriptor;
  };
  transition: TransitionViewV1;
}

export interface ChangeProjectionV1 {
  schema: 't3x.application/change-projection/v1';
  version: 1;
  authoritative: false;
  source: {
    kind: 'review_snapshot';
    snapshotId: string;
    snapshotDigest: string;
    snapshotCreatedAt: string;
  };
  projectId: string;
  workspaceId: string;
  transitionId: string;
  title: string;
  status: 'reviewing' | 'accepted' | 'overridden' | 'rejected' | 'committed';
  review: {
    digest: string;
    refName: string;
    refHead: string | null;
    workspaceRevision: number;
    policyDigest: string;
  };
  objects: ReviewSnapshotV1['objects'];
  checks: TransitionViewV1['checks'];
  actions: TransitionViewV1['capabilities'];
}

export interface WorkspaceTransitionReviewEnvelope {
  transition_id: string;
  transition: TransitionViewV1;
  precondition: WorkspaceTransitionPrecondition;
  review_snapshot: ReviewSnapshotV1;
  change_projection: ChangeProjectionV1;
}

export interface WorkspaceTransitionDecisionEnvelope extends WorkspaceTransitionReviewEnvelope {
  decision_digest: string;
  commit?: TransitionProtocolValue;
  workspace?: Record<string, unknown>;
}

/** One saved edit of the Draft frozen in a Review. */
export interface ReviewedDraftAction {
  action_id: string;
  channel: 'manual' | 'mcp' | 'assistant' | 'import';
  actor: { kind: string; id: string; delegator?: { kind: string; id: string } };
  reason?: string;
  /** The places this edit changed. An older server does not send them. */
  paths?: string[];
  /** The conversation turn that asked for this edit, when T3X recorded one. */
  source?: {
    conversation_id: string;
    turn_hash: string;
    /** The exact words of that turn that the edit rests on. T3X found each of them there. */
    quotes?: string[];
  };
  /** What the author says led to this edit. Not evidence until a person confirms it. */
  reported_source?: {
    quote: string;
    url?: string;
    file?: {
      material_id: string;
      name: string;
      page?: number;
      check: 'found' | 'unreadable';
      added_by_agent: boolean;
      /** The original text on each side of the quote. Only present when T3X found the words. */
      before?: string;
      after?: string;
    };
    confirmation?: { actor_id: string; confirmed_at: string };
  };
  published_at: string;
}

export interface WorkspaceTransitionReviewSnapshotEnvelope {
  address_number?: string;
  /** Repository page of this Review. The URL is present only when the server knows its Web origin. */
  review_path?: string;
  review_url?: string;
  draft_actions?: ReviewedDraftAction[];
  /** What was moved or renamed, in order. An older server does not send them. */
  moves?: WorkspaceMove[];
  can_request_accept?: boolean;
  can_request_reject?: boolean;
  can_request_override?: boolean;
  recorded_outcome?: {
    decision_digest: string;
    outcome: 'accepted' | 'rejected' | 'overridden';
    commit_digest?: string;
  };
  /** What moved since this undecided Review was prepared. A Decision on it is refused. */
  outdated?: 'draft' | 'branch';
  /** With `outdated: 'draft'`: only something around the reviewed changes is new, such as a chat. */
  same_changes?: boolean;
  schema_review?: import('./schema-studio').WorkspaceFullSchemaReview | null;
  snapshot_id: string;
  snapshot_digest: string;
  project_id: string;
  workspace_id: string;
  transition_id: string;
  review_digest: string;
  supersedes_snapshot_id: string | null;
  supersedes_snapshot_digest: string | null;
  snapshot: ReviewSnapshotV1;
  change_projection: ChangeProjectionV1;
  created_at: string;
}

export interface ListWorkspaceTransitionReviewSnapshotsParams {
  transition_id?: string;
  limit?: number;
}

export interface ListWorkspaceTransitionReviewSnapshotsResponse {
  snapshots: WorkspaceTransitionReviewSnapshotEnvelope[];
}

export interface OpenWorkspaceInput {
  ref: string;
  expected_head: string | null;
  request_id: string;
}

export interface OpenWorkspaceResult {
  workspace_id: string;
  workspace_revision: number;
  basis_ref_head: string | null;
  head_commit_hash: string | null;
  created: boolean;
}

/** Authenticated Repository Review Workspace operations. */
export interface RepositoryWorkspaceCapability {
  authoring: WorkspaceAuthoringCapability;
  open(projectId: string, input: OpenWorkspaceInput): Promise<OpenWorkspaceResult>;
  list(projectId: string): Promise<ListRepositoryWorkspacesResponse>;
  get(projectId: string, workspaceId: string): Promise<RepositoryWorkspaceEnvelope>;
  createExtractionProposal(
    projectId: string,
    workspaceId: string,
    input: CreateWorkspaceExtractionProposalInput
  ): Promise<WorkspaceExtractionProposalEnvelope>;
  reviewTransition(
    projectId: string,
    workspaceId: string,
    input: ReviewWorkspaceTransitionInput
  ): Promise<WorkspaceTransitionReviewEnvelope>;
  decideTransition(
    projectId: string,
    workspaceId: string,
    input: DecideWorkspaceTransitionInput
  ): Promise<WorkspaceTransitionDecisionEnvelope>;
  listReviewSnapshots(
    projectId: string,
    workspaceId: string,
    params?: ListWorkspaceTransitionReviewSnapshotsParams
  ): Promise<ListWorkspaceTransitionReviewSnapshotsResponse>;
  getLatestReviewSnapshot(
    projectId: string,
    workspaceId: string,
    params?: Pick<ListWorkspaceTransitionReviewSnapshotsParams, 'transition_id'>
  ): Promise<WorkspaceTransitionReviewSnapshotEnvelope>;
  getReviewSnapshot(
    projectId: string,
    workspaceId: string,
    snapshotId: string,
    options?: { signal?: AbortSignal }
  ): Promise<WorkspaceTransitionReviewSnapshotEnvelope>;
}

/** @deprecated Use GenerationMessage. */
export type ChatMessage = GenerationMessage;
/** @deprecated Use GenerationRequest. */
export type ChatInput = GenerationRequest;
/** @deprecated Use GenerationResponse. */
export type ChatResponse = GenerationResponse;
/** @deprecated Use GenerationProviderCatalog. */
export type ChatProvider = GenerationProviderCatalog;

// Share types
export interface ShareToken {
  id: string;
  token: string;
  entity_type: string;
  entity_id: string;
  project_id: string;
  created_by: string | null;
  created_at: string;
  expires_at: string | null;
  revoked_at: string | null;
}

export interface CreateShareTokenInput {
  entity_type: 'commit';
  entity_id: string;
  project_id: string;
  expires_in_hours?: number;
}

// Webhook types
export interface Webhook {
  webhook_id: string;
  project_id: string | null;
  url: string;
  events: string[];
  /** False when it needs a new secret before it can send. */
  signed: boolean;
  active: boolean;
  created_at: string;
  updated_at: string;
}

/** The secret is readable only in the answer that made it. */
export type WebhookWithSecret = Webhook & { secret: string };

export interface CreateWebhookInput {
  url: string;
  events: string[];
  project_id?: string;
}

export interface UpdateWebhookInput {
  url?: string;
  events?: string[];
  active?: boolean;
}

// Import types
// Backup types
export interface BackupResult {
  project_id: string;
  file_path: string;
}

export interface VerifyResult {
  valid: boolean;
  total: number;
  errors: string[];
}

// Import types (URL, document, platform)
export interface ImportUrlInput {
  url: string;
  project_id: string;
}

export interface ImportUrlPreviewResult {
  paragraphs: Array<{
    text: string;
    type: string;
    index: number;
  }>;
  metadata: Record<string, unknown>;
  estimated_turns: number;
  duplicate_warning?: string;
}

export interface ImportUrlResult {
  project_id: string;
  conversation_id: string;
  turns_imported: number;
  metadata: Record<string, unknown>;
  duplicate_warning?: string;
}

export interface PlatformImportResult {
  project_id: string;
  imported: Array<{
    source_id: string;
    conversation_id: string;
    turns_imported: number;
    title: string;
  }>;
  total_conversations: number;
  total_turns: number;
}

// ============================================
// Integration Verbs
// ============================================

// Check
// Context
export interface ExtractTree {
  key: string;
  slots: Record<string, unknown>;
  children: ExtractTree[];
  source?: string;
}

export interface ContextParams {
  branch?: string;
  format?: 'json' | 'yaml';
}

export interface ContextResult {
  commit_hash: string | null;
  branch: string;
  trees: ExtractTree[];
  yaml?: string;
}

// ============================================
// Transition control plane
// ============================================

export type TransitionProtocolValue =
  | null
  | boolean
  | number
  | string
  | TransitionProtocolValue[]
  | { [key: string]: TransitionProtocolValue };

export interface TransitionActorRef {
  kind: 'human' | 'agent' | 'service';
  id: string;
}

export interface TransitionObjectDescriptor {
  kind: 'state' | 'effect' | 'statement' | 'commit';
  schema: string;
  digest: string;
}

export interface TransitionResourceSelector {
  path: string;
  material_id: string;
  content_hash?: string;
}

export interface TransitionSourceArtifactSelector {
  format: 't3x.dev/workspace-source-artifact/v1';
  root_path: string;
  resources?: TransitionResourceSelector[];
}

export interface TransitionSourceMaterialSelector {
  material_id: string;
  content_hash?: string;
}

export interface TransitionReplaceScalarOperation {
  op: 'replace_scalar';
  path: Array<string | number>;
  expect: string;
  value: string;
}

interface TransitionProposalRequestCommon {
  request_id: string;
  workspace_id: string;
  why?: string;
  if_revision?: number;
}

export type ProposeTransitionInput =
  | (TransitionProposalRequestCommon & {
      kind: 'structured_yops';
      operations: TransitionProtocolValue[];
      extraction_candidate_id?: never;
    })
  | (TransitionProposalRequestCommon & {
      kind: 'structured_yops';
      extraction_candidate_id: string;
      operations?: never;
    })
  | (TransitionProposalRequestCommon & {
      kind: 'exact_source_import';
      artifact: TransitionSourceArtifactSelector;
      root: TransitionSourceMaterialSelector;
    })
  | (TransitionProposalRequestCommon & {
      kind: 'exact_source_edit';
      artifact: TransitionSourceArtifactSelector;
      operations: TransitionReplaceScalarOperation[];
    })
  | (TransitionProposalRequestCommon & {
      kind: 'exact_source_revert';
      commit_id: string;
    });

export type TransitionClaimView = ClaimView;
export type TransitionActionCapabilityView = ActionCapabilityView;
export type TransitionGraphViewV1 = CoreTransitionGraphViewV1;
export type TransitionViewV1 = CoreTransitionGraphViewV1;

export interface TransitionStatementMembershipView {
  digest: string;
  source: string;
  issuer: TransitionActorRef;
  request_id: string;
  created_at: string;
}

export interface TransitionControlPlaneView {
  transition_id: string;
  project_id: string;
  workspace_id: string;
  request_kind:
    | 'structured_yops'
    | 'exact_source_import'
    | 'exact_source_edit'
    | 'exact_source_revert';
  request_id: string;
  created_at: string;
  precondition: {
    workspace_revision: number;
    ref_name: string;
    ref_head: string | null;
    effect_digest: string;
    proposal_digest: string;
    statement_digests: string[];
    policy_digest: string | null;
    review_digest?: string;
  };
  transition: TransitionViewV1;
  statements: TransitionStatementMembershipView[];
}

export interface ProposeTransitionResult {
  transition_id: string;
  reused: boolean;
  view: TransitionControlPlaneView;
}

export interface GenerateWorkspaceProposalInput {
  request_id: string;
  workspace_id: string;
  if_revision: number;
  posture?: 'source_only' | 'guided' | 'recommend';
  instruction: string;
  source_material_ids: string[];
  source_turn_hashes?: string[];
  provider?: string;
  model?: string;
}

export interface InspectTransitionResult {
  transition_id: string;
  view: TransitionControlPlaneView;
}

export interface VerifyTransitionInput {
  request_id: string;
}

export interface VerifyTransitionResult {
  transition_id: string;
  reused: boolean;
  view: TransitionControlPlaneView;
  statements: Array<{
    transitionId: string;
    statementDigest: string;
    source: string;
    issuer: TransitionActorRef;
    requestId: string;
    requestDigest: string;
    createdAt: string;
  }>;
  operational_results: Array<{
    source: string;
    outcome: 'no_statement' | 'failed';
    code: string;
    message: string;
  }>;
}

export interface AttachTransitionStatementInput {
  request_id: string;
  predicate_type: string;
  predicate: TransitionProtocolValue;
  subjects: Array<'effect' | 'result' | 'proposal'>;
}

export interface AttachTransitionStatementResult {
  transition_id: string;
  reused: boolean;
  view: TransitionControlPlaneView;
}

// ============================================
// YSchema Composition Registry
// ============================================

export interface YSchemaArtifactManifest {
  apiVersion:
    | 't3x.dev/yschema-core/v1'
    | 't3x.dev/yschema-module/v1'
    | 't3x.dev/yschema-module/v2'
    | 't3x.dev/yschema-blueprint/v1';
  canonicalName: string;
  version: string;
  family?: 'esphome-device' | 'prd' | 'prompt' | 'skill' | 'open';
  title: string;
  description: string;
  status: 'active' | 'deprecated' | 'draft';
  source: 'community' | 'official' | 'team';
  artifactHash?: string;
  visibility?: 'community' | 'official' | 'private' | 'team';
  ownerProjectId?: string | null;
  [key: string]: unknown;
}

export interface YSchemaArtifactRegistryPage {
  items: YSchemaArtifactManifest[];
  next_cursor: string | null;
  has_more: boolean;
}

export interface ProjectYSchemaVersionHistory {
  items: YSchemaArtifactManifest[];
}

export interface ListYSchemaArtifactsParams {
  projectId?: string;
  family?: 'esphome-device' | 'prd' | 'prompt' | 'skill';
  kind?: 'core' | 'module';
  visibility?: 'community' | 'official' | 'private' | 'team';
  search?: string;
  cursor?: string;
  limit?: number;
}

export interface YSchemaCompositionDraftV1 {
  apiVersion: 't3x.dev/yschema-composition/v1';
  id: string;
  revision: number;
  family: 'esphome-device' | 'prd' | 'prompt' | 'skill';
  status: 'draft';
  core: { canonicalName: string; version: string; hash?: string };
  modules: Array<{
    canonicalName: string;
    version: string;
    order: number;
    slot?: string;
    hash?: string;
  }>;
}

export interface YSchemaCompositionDraftV2 {
  apiVersion: 't3x.dev/yschema-composition/v2';
  id: string;
  revision: number;
  status: 'draft';
  modules: Array<{
    canonicalName: string;
    version: string;
    presentationOrder: number;
    hash?: string;
  }>;
}

export type YSchemaCompositionDraft = YSchemaCompositionDraftV1 | YSchemaCompositionDraftV2;

export type YSchemaCompositionSourceOrigin =
  | { artifact: string; version: string; kind: 'core' | 'module' }
  | { kind: 'local'; contributionId: string; revision: number };

export type YSchemaCompositionOrigin =
  | YSchemaCompositionSourceOrigin
  | { kind: 'derived'; sources: YSchemaCompositionSourceOrigin[] };

export interface YSchemaCompositionPreview {
  schema: Record<string, unknown>;
  renderPlan: Array<{
    artifact: string;
    version: string;
    order: number;
    slot: string;
    nodePaths: string[];
  }>;
  originsByPath: Record<string, YSchemaCompositionOrigin>;
  report: {
    valid: boolean;
    issues: Array<{
      code: string;
      message: string;
      blocking: boolean;
      module?: string;
      path?: string;
    }>;
  };
  compiledSchemaHash: string;
  compositionHash: string;
}

export interface WorkspaceYSchemaCompositionResult {
  composition: YSchemaCompositionDraft | null;
  workspaceRevision: number;
  preview?: YSchemaCompositionPreview;
  binding?: Record<string, unknown>;
  pending?: import('./schema-studio').WorkspaceSchemaPending;
}

export interface PublishWorkspaceYSchemaCompositionInput {
  compositionRevision: number;
  compositionHash: string;
  canonicalName: string;
  version: string;
  title: string;
  description?: string;
  releaseNotes?: string;
  license?: 'Apache-2.0' | 'MIT' | 'BSD-2-Clause' | 'BSD-3-Clause' | 'ISC' | 'CC0-1.0';
  tags?: string[];
}

export interface TransitionReviewPrecondition {
  workspace_revision: number;
  ref_name: string;
  ref_head: string | null;
  effect_digest: string;
  proposal_digest: string;
  statement_digests: string[];
  policy_digest: string;
  review_digest?: string;
}

export interface DecideTransitionInput {
  request_id: string;
  outcome: 'accepted' | 'overridden' | 'rejected';
  rationale?: string;
  precondition: TransitionReviewPrecondition;
}

export interface DecideTransitionResult {
  transition_id: string;
  reused: boolean;
  decision_digest: string;
  review_digest: string;
  decision: TransitionProtocolValue;
  view: TransitionControlPlaneView;
}

export interface CommitTransitionInput {
  request_id: string;
  decision_digest: string;
  expected_head: string | null;
}

export interface CommitTransitionResult {
  transition_id: string;
  reused: boolean;
  commit_digest: string;
  commit: TransitionProtocolValue;
  transition: TransitionViewV1;
  workspace?: Record<string, unknown>;
}

/** Application-owned repository address contracts. */
export interface RepositoryAddress {
  project_id: string;
  name: string;
  namespace: string | null;
  namespace_id?: string | null;
  canonical_path: string | null;
  path_status: 'ready' | 'pending_migration';
  redirect: boolean;
}
export interface RepositoryNameCheck {
  name: string;
  changed: boolean;
  valid: boolean;
  available: boolean;
  code: string | null;
  message: string | null;
  namespace: string;
  canonical_path: string | null;
}
