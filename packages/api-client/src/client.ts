import type { PublicProject, PublicRepository } from './explore';
import { type ProposedPageDesign, ProposedPageDesignSchema } from './page-design';
import type { ProjectIssueDetail, ProjectIssuePage } from './project-issue';
import type { ProjectOriginal } from './project-original';
import type {
  CreatePullRequestInput,
  MergePullRequestInput,
  PullRequestDetail,
  PullRequestMergeReview,
  PullRequestSummary,
} from './pull-request.js';
import type { BranchComments } from './pull-request-comment.js';
import {
  type SchemaCatalogPage,
  SchemaCatalogPageSchema,
  type SchemaReleaseReading,
  SchemaReleaseReadingSchema,
} from './schema-catalog';
import {
  type CommittedSchemaBinding,
  CommittedSchemaBindingSchema,
  type SaveStudioSchemaEditCandidateInput,
  type SchemaPreparationInput,
  type SchemaPreparationPreview,
  SchemaPreparationPreviewSchema,
  type StudioPreview,
  type StudioPreviewInput,
  StudioPreviewSchema,
  type StudioSchemaEditCandidate,
  type StudioSchemaEditCandidateSaveResult,
  StudioSchemaEditCandidateSaveResultSchema,
  StudioSchemaEditCandidateSchema,
} from './schema-studio';
import {
  type SourceIngestionInput,
  type SourceIngestionReceipt,
  SourceIngestionReceiptSchema,
} from './source-ingestion.js';
import { type StateOverview, StateOverviewSchema } from './state-overview';
import {
  StateAuthorRevisionSchema,
  type StatePresentationInput,
  type StatePresentationResult,
  StatePresentationResultSchema,
} from './state-presentation.js';
import type { ListProjectsParams, RepositoryAddress, RepositoryNameCheck } from './types';
/**
 * T3X API Client
 *
 * Type-safe HTTP client for the T3X API.
 */

import { ZodError, type ZodType } from 'zod';
import {
  type AcceptCollaborationInvitationRequest,
  type AcceptCollaborationInvitationResponse,
  AcceptCollaborationInvitationResponseSchema,
  type CollaborationMutationResult,
  CollaborationMutationResultSchema,
  type CreateCollaborationInvitationResponse,
  CreateCollaborationInvitationResponseSchema,
  type CreateNamespaceInvitationRequest,
  type CreateProjectInvitationRequest,
  type ListNamespaceAccountsResponse,
  ListNamespaceAccountsResponseSchema,
  type ListNamespaceInvitationsResponse,
  ListNamespaceInvitationsResponseSchema,
  type ListNamespaceMembersResponse,
  ListNamespaceMembersResponseSchema,
  type ListProjectGuestsResponse,
  ListProjectGuestsResponseSchema,
  type ListProjectInvitationsResponse,
  ListProjectInvitationsResponseSchema,
  type ListReceivedCollaborationInvitationsResponse,
  ListReceivedCollaborationInvitationsResponseSchema,
  type ResolveCollaborationUsersResponse,
  ResolveCollaborationUsersResponseSchema,
  type ResolveProjectActorsResponse,
  ResolveProjectActorsResponseSchema,
  type SearchCollaborationUsersResponse,
  SearchCollaborationUsersResponseSchema,
  type TransferNamespaceOwnershipRequest,
  type TransferProjectRequest,
  type UpsertNamespaceMemberRequest,
  type UpsertNamespaceMemberResponse,
  UpsertNamespaceMemberResponseSchema,
  type UpsertProjectGuestRequest,
  type UpsertProjectGuestResponse,
  UpsertProjectGuestResponseSchema,
} from './collaboration.js';
import {
  type CommitYSchemaRun,
  CommitYSchemaRunSchema,
  type CreateCommitYSchemaRunInput,
} from './commit-yschema-run.js';
import { type CredentialContext, CredentialContextSchema } from './credential-context.js';
import {
  type DeploymentCapabilities,
  DeploymentCapabilitiesSchema,
} from './deployment-capabilities.js';
import {
  type PortableArtifact,
  PortableArtifactSchema,
  type StateExportArtifact,
  StateExportArtifactSchema,
} from './state-export.js';
import { transitionResponseSchemas } from './transition-runtime.js';
import type {
  AddedProjectVersions,
  ApiErrorResponse,
  ApiResponse,
  ApiSuccessResponse,
  AttachTransitionStatementInput,
  AttachTransitionStatementResult,
  Branch,
  ChangeProjectVisibilityInput,
  ChangeProjectVisibilityResult,
  CommitRepositoryStateInput,
  CommitTransitionInput,
  CommitTransitionResult,
  CommittedStateComparison,
  ContextParams,
  ContextResult,
  Conversation,
  ConversationSourceEvidence,
  CreateBranchInput,
  CreateConversationInput,
  CreatedRepositoryCommit,
  CreatePinInput,
  CreateProjectInput,
  CreateShareTokenInput,
  CreateTurnInput,
  CreateWebhookInput,
  CreateWorkspaceExtractionProposalInput,
  DecideTransitionInput,
  DecideTransitionResult,
  DecideWorkspaceTransitionInput,
  DiffResult,
  GenerateWorkspaceProposalInput,
  GenerationCapability,
  GenerationModelCatalog,
  GenerationProviderCatalog,
  GenerationRequest,
  GenerationResponse,
  HealthResponse,
  ImportedProject,
  ImportUrlInput,
  ImportUrlPreviewResult,
  ImportUrlResult,
  InspectTransitionResult,
  LegacyYOpsEvidence,
  LegacyYOpsEvidenceParams,
  ListBranchesResponse,
  ListCommitsResponse,
  ListConversationsResponse,
  ListPinsResponse,
  ListProjectsResponse,
  ListRepositoryWorkspacesResponse,
  ListTurnsResponse,
  ListWorkspaceTransitionReviewSnapshotsParams,
  ListWorkspaceTransitionReviewSnapshotsResponse,
  ListYSchemaArtifactsParams,
  PaginationParams,
  Pin,
  PlatformImportResult,
  Project,
  ProjectSourceMaterial,
  ProjectSourceMaterialPage,
  ProjectWithStats,
  ProjectYSchemaVersionHistory,
  ProposeTransitionInput,
  ProposeTransitionResult,
  PublishWorkspaceYSchemaCompositionInput,
  RenameConversationInput,
  RenameConversationResult,
  RepositoryWorkspaceCapability,
  RepositoryWorkspaceEnvelope,
  ReviewWorkspaceTransitionInput,
  ShareToken,
  SourceThreadCapability,
  SourceThreadMemory,
  StatusResponse,
  StoredRepositoryCommit,
  Turn,
  TwoWayDiffInput,
  UpdateConversationInput,
  UpdateProjectInput,
  UpdateWebhookInput,
  VerifyTransitionInput,
  VerifyTransitionResult,
  Webhook,
  WebhookWithSecret,
  WorkspaceExtractionProposalEnvelope,
  WorkspaceTransitionDecisionEnvelope,
  WorkspaceTransitionReviewEnvelope,
  WorkspaceTransitionReviewSnapshotEnvelope,
  WorkspaceYSchemaCompositionResult,
  YSchemaArtifactManifest,
  YSchemaArtifactRegistryPage,
  YSchemaCompositionDraft,
  YSchemaCompositionPreview,
} from './types.js';

export interface T3xClientConfig {
  baseUrl: string;
  headers?: Record<string, string>;
  fetch?: typeof fetch;
}

export interface T3xRequestOptions {
  signal?: AbortSignal;
}

export class T3xApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
    public details?: Record<string, unknown>,
    public requestId?: string
  ) {
    super(message);
    this.name = 'T3xApiError';
  }
}

function sourceIngestionPath(projectId: string, requestId: string): string {
  return `/v1/projects/${encodeURIComponent(projectId)}/source-ingestions/${encodeURIComponent(requestId)}`;
}

function schemaStudioPath(projectId: string): string {
  return `/v1/projects/${encodeURIComponent(projectId)}/schema-studio`;
}

export class T3xClient {
  private baseUrl: string;
  private headers: Record<string, string>;
  private fetchFn: typeof fetch;

  /** Neutral model-invocation capability. Compatibility routes remain /v1/chat*. */
  readonly generation: GenerationCapability;
  /** Durable source metadata, immutable turns, context, and evidence. */
  readonly sourceThreads: SourceThreadCapability;
  /** Persisted Repository Review Workspace projections. */
  readonly workspaces: RepositoryWorkspaceCapability;

  constructor(config: T3xClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/$/, '');
    this.headers = {
      'Content-Type': 'application/json',
      ...config.headers,
    };
    this.fetchFn = config.fetch ?? fetch;
    this.generation = Object.freeze<GenerationCapability>({
      complete: (input) => this.generate(input),
      providers: () => this.listGenerationProviders(),
    });
    this.sourceThreads = Object.freeze<SourceThreadCapability>({
      list: (projectId, params) => this.listSourceThreads(projectId, params),
      get: (id) => this.getSourceThread(id),
      create: (input) => this.createSourceThread(input),
      remove: (id) => this.deleteSourceThread(id),
      rename: (id, input) => this.renameSourceThread(id, input),
      listTurns: (conversationId, params) => this.listSourceThreadTurns(conversationId, params),
      getTurn: (hash) => this.getSourceThreadTurn(hash),
      getTurnChain: (hash) => this.getSourceThreadTurnChain(hash),
      appendTurn: (input) => this.appendSourceThreadTurn(input),
      memory: (id) => this.getSourceThreadMemory(id),
      evidence: (projectId, conversationId, params) =>
        this.getSourceThreadEvidence(projectId, conversationId, params),
      legacyYOpsEvidence: (projectId, conversationId, params) =>
        this.getLegacyYOpsEvidence(projectId, conversationId, params),
    });
    const authoringPath = (projectId: string, workspaceId: string) =>
      `/v1/projects/${encodeURIComponent(projectId)}/workspaces/${encodeURIComponent(workspaceId)}/authoring`;
    this.workspaces = Object.freeze<RepositoryWorkspaceCapability>({
      authoring: Object.freeze({
        restoreContent: (projectId, workspaceId, input) =>
          this.request('POST', `${authoringPath(projectId, workspaceId)}/content-restores`, input),
        moveToBranch: (projectId, workspaceId, input) =>
          this.request('POST', `${authoringPath(projectId, workspaceId)}/branch`, input),
        reconcile: (projectId, workspaceId, input) =>
          this.request('POST', `${authoringPath(projectId, workspaceId)}/reconciliation`, input),
        prepareReconciliation: (projectId, workspaceId, input) =>
          this.request(
            'POST',
            `${authoringPath(projectId, workspaceId)}/reconciliation/preparations`,
            input
          ),
        decideReconciliation: (projectId, workspaceId, input) =>
          this.request(
            'POST',
            `${authoringPath(projectId, workspaceId)}/reconciliation/decisions`,
            input
          ),
        commit: (projectId, workspaceId, input) =>
          this.request('POST', `${authoringPath(projectId, workspaceId)}/commits`, input),
        prepareReview: (projectId, workspaceId, input) =>
          this.request('POST', `${authoringPath(projectId, workspaceId)}/reviews`, input),
        read: (projectId, workspaceId, query) =>
          this.request(
            'GET',
            authoringPath(projectId, workspaceId),
            undefined,
            query ? { ...query } : undefined
          ),
        initialize: (projectId, workspaceId, input) =>
          this.request('POST', authoringPath(projectId, workspaceId), input),
        publish: (projectId, workspaceId, input) =>
          this.request('POST', `${authoringPath(projectId, workspaceId)}/actions`, input),
        publishSchema: (projectId, workspaceId, input) =>
          this.request('POST', `${authoringPath(projectId, workspaceId)}/schema-actions`, input),
        previewCandidate: (projectId, workspaceId, transitionId, options) =>
          this.request(
            'GET',
            `${authoringPath(projectId, workspaceId)}/candidates/${encodeURIComponent(transitionId)}/preview`,
            undefined,
            undefined,
            options
          ),
        publishCandidate: (projectId, workspaceId, transitionId, input) =>
          this.request(
            'POST',
            `${authoringPath(projectId, workspaceId)}/candidates/${encodeURIComponent(transitionId)}/publication`,
            input
          ),
        confirmSource: (projectId, workspaceId, actionId) =>
          this.request(
            'POST',
            `${authoringPath(projectId, workspaceId)}/actions/${encodeURIComponent(actionId)}/source-confirmation`
          ),
        confirmDeletion: (projectId, workspaceId, actionId, input) =>
          this.request(
            'POST',
            `${authoringPath(projectId, workspaceId)}/actions/${encodeURIComponent(actionId)}/deletion-confirmation`,
            input
          ),
      } satisfies import('./workspace-authoring').WorkspaceAuthoringCapability),
      open: (projectId, input) =>
        this.request('POST', `/v1/projects/${encodeURIComponent(projectId)}/workspaces`, input),
      list: (projectId) => this.listRepositoryWorkspaces(projectId),
      get: (projectId, workspaceId) => this.getRepositoryWorkspace(projectId, workspaceId),
      createExtractionProposal: (projectId, workspaceId, input) =>
        this.createWorkspaceExtractionProposal(projectId, workspaceId, input),
      reviewTransition: (projectId, workspaceId, input) =>
        this.reviewWorkspaceTransition(projectId, workspaceId, input),
      decideTransition: (projectId, workspaceId, input) =>
        this.decideWorkspaceTransition(projectId, workspaceId, input),
      listReviewSnapshots: (projectId, workspaceId, params) =>
        this.listWorkspaceTransitionReviewSnapshots(projectId, workspaceId, params),
      getLatestReviewSnapshot: (projectId, workspaceId, params) =>
        this.getLatestWorkspaceTransitionReviewSnapshot(projectId, workspaceId, params),
      getReviewSnapshot: (projectId, workspaceId, snapshotId, options) =>
        this.getWorkspaceTransitionReviewSnapshot(projectId, workspaceId, snapshotId, options),
    });
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    query?: Record<string, string | number | undefined>,
    options?: T3xRequestOptions,
    responseSchema?: ZodType<unknown>
  ): Promise<T> {
    const url = new URL(`${this.baseUrl}${path}`);

    if (query) {
      Object.entries(query).forEach(([key, value]) => {
        if (value !== undefined) {
          url.searchParams.set(key, String(value));
        }
      });
    }

    const response = await this.fetchFn(url.toString(), {
      method,
      headers: this.headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: options?.signal,
    });

    const requestId = response.headers?.get('X-Request-Id') ?? undefined;
    const data = (await response.json().catch((error: unknown) => {
      if (options?.signal?.aborted) throw error;
      if (error instanceof SyntaxError) return undefined;
      throw new T3xApiError(
        'UPSTREAM_RESPONSE_INTERRUPTED',
        'The API response was interrupted.',
        response.status,
        undefined,
        requestId
      );
    })) as ApiResponse<T> | undefined;

    if (
      data?.success === false &&
      typeof data.error?.code === 'string' &&
      typeof data.error.message === 'string'
    ) {
      const { code, message, details } = data.error;
      throw new T3xApiError(code, message, response.status, details, requestId);
    }
    if (data?.success === true && !response.ok) {
      throw new T3xApiError('UNKNOWN', 'Unknown error', response.status, undefined, requestId);
    }
    if (data?.success !== true) {
      throw new T3xApiError(
        response.ok ? 'INVALID_RESPONSE' : 'UPSTREAM_HTTP_ERROR',
        'API returned an unexpected response.',
        response.status,
        undefined,
        requestId
      );
    }

    const payload = (data as ApiSuccessResponse<T>).data;
    if (responseSchema === undefined) return payload;
    try {
      return responseSchema.parse(payload) as T;
    } catch (error) {
      if (error instanceof ZodError) {
        throw new T3xApiError(
          'INVALID_RESPONSE',
          'API response did not match the client runtime schema',
          response.status,
          { issues: error.issues },
          requestId
        );
      }
      throw error;
    }
  }

  // ============================================
  // Health & Status
  // ============================================

  /** Root URL (strips /api suffix from baseUrl for root-level endpoints) */
  private get rootUrl(): string {
    return this.baseUrl.replace(/\/api$/, '');
  }

  async health(): Promise<HealthResponse> {
    const response = await this.fetchFn(`${this.rootUrl}/health`, {
      headers: this.headers,
    });
    const json = (await response.json()) as
      | HealthResponse
      | ApiSuccessResponse<HealthResponse>
      | ApiErrorResponse;

    if (!response.ok) {
      if ('success' in json && !json.success) {
        throw new T3xApiError(json.error.code, json.error.message, response.status);
      }

      throw new T3xApiError(
        'UNKNOWN',
        response.statusText || 'Health check failed',
        response.status
      );
    }

    if ('success' in json) {
      if (!json.success) {
        throw new T3xApiError(json.error.code, json.error.message, response.status);
      }

      return json.data;
    }

    return json;
  }

  async status(): Promise<StatusResponse> {
    return this.request<StatusResponse>('GET', '/v1/status');
  }

  /** Current credential binding and scopes; capability checks remain per operation. */
  async getCredentialContext(projectId?: string): Promise<CredentialContext> {
    return this.request<CredentialContext>(
      'GET',
      '/v1/auth/me/credential',
      undefined,
      projectId === undefined ? undefined : { project_id: projectId },
      undefined,
      CredentialContextSchema
    );
  }

  /** Public deployment-scoped capabilities; never actor entitlements. */
  async getDeploymentCapabilities(): Promise<DeploymentCapabilities> {
    return this.request<DeploymentCapabilities>(
      'GET',
      '/v1/deployment/capabilities',
      undefined,
      undefined,
      undefined,
      DeploymentCapabilitiesSchema
    );
  }

  // ============================================
  // Namespace collaboration
  // ============================================

  async listNamespaceAccounts(options?: T3xRequestOptions): Promise<ListNamespaceAccountsResponse> {
    return this.request<ListNamespaceAccountsResponse>(
      'GET',
      '/v1/namespaces',
      undefined,
      undefined,
      options,
      ListNamespaceAccountsResponseSchema
    );
  }

  async listNamespaceMembers(
    namespaceId: string,
    options?: T3xRequestOptions
  ): Promise<ListNamespaceMembersResponse> {
    return this.request<ListNamespaceMembersResponse>(
      'GET',
      `/v1/namespaces/${encodeURIComponent(namespaceId)}/members`,
      undefined,
      undefined,
      options,
      ListNamespaceMembersResponseSchema
    );
  }

  async upsertNamespaceMember(
    namespaceId: string,
    input: UpsertNamespaceMemberRequest,
    options?: T3xRequestOptions
  ): Promise<UpsertNamespaceMemberResponse> {
    return this.request<UpsertNamespaceMemberResponse>(
      'PUT',
      `/v1/namespaces/${encodeURIComponent(namespaceId)}/members`,
      input,
      undefined,
      options,
      UpsertNamespaceMemberResponseSchema
    );
  }

  async revokeNamespaceMember(
    namespaceId: string,
    membershipId: string,
    options?: T3xRequestOptions
  ): Promise<CollaborationMutationResult> {
    return this.request<CollaborationMutationResult>(
      'DELETE',
      `/v1/namespaces/${encodeURIComponent(namespaceId)}/members/${encodeURIComponent(
        membershipId
      )}`,
      undefined,
      undefined,
      options,
      CollaborationMutationResultSchema
    );
  }

  async transferNamespaceOwnership(
    namespaceId: string,
    input: TransferNamespaceOwnershipRequest,
    options?: T3xRequestOptions
  ): Promise<CollaborationMutationResult> {
    return this.request<CollaborationMutationResult>(
      'POST',
      `/v1/namespaces/${encodeURIComponent(namespaceId)}/ownership-transfer`,
      input,
      undefined,
      options,
      CollaborationMutationResultSchema
    );
  }

  async listNamespaceInvitations(
    namespaceId: string,
    options?: T3xRequestOptions
  ): Promise<ListNamespaceInvitationsResponse> {
    return this.request<ListNamespaceInvitationsResponse>(
      'GET',
      `/v1/namespaces/${encodeURIComponent(namespaceId)}/invitations`,
      undefined,
      undefined,
      options,
      ListNamespaceInvitationsResponseSchema
    );
  }

  async createNamespaceInvitation(
    namespaceId: string,
    input: CreateNamespaceInvitationRequest,
    options?: T3xRequestOptions
  ): Promise<CreateCollaborationInvitationResponse> {
    return this.request<CreateCollaborationInvitationResponse>(
      'POST',
      `/v1/namespaces/${encodeURIComponent(namespaceId)}/invitations`,
      input,
      undefined,
      options,
      CreateCollaborationInvitationResponseSchema
    );
  }

  // ============================================
  // Project collaboration
  // ============================================

  async listProjectGuests(
    projectId: string,
    options?: T3xRequestOptions
  ): Promise<ListProjectGuestsResponse> {
    return this.request<ListProjectGuestsResponse>(
      'GET',
      `/v1/projects/${encodeURIComponent(projectId)}/guests`,
      undefined,
      undefined,
      options,
      ListProjectGuestsResponseSchema
    );
  }

  async upsertProjectGuest(
    projectId: string,
    input: UpsertProjectGuestRequest,
    options?: T3xRequestOptions
  ): Promise<UpsertProjectGuestResponse> {
    return this.request<UpsertProjectGuestResponse>(
      'PUT',
      `/v1/projects/${encodeURIComponent(projectId)}/guests`,
      input,
      undefined,
      options,
      UpsertProjectGuestResponseSchema
    );
  }

  async revokeProjectGuest(
    projectId: string,
    grantId: string,
    options?: T3xRequestOptions
  ): Promise<CollaborationMutationResult> {
    return this.request<CollaborationMutationResult>(
      'DELETE',
      `/v1/projects/${encodeURIComponent(projectId)}/guests/${encodeURIComponent(grantId)}`,
      undefined,
      undefined,
      options,
      CollaborationMutationResultSchema
    );
  }

  async transferProject(
    projectId: string,
    input: TransferProjectRequest,
    options?: T3xRequestOptions
  ): Promise<CollaborationMutationResult> {
    return this.request<CollaborationMutationResult>(
      'POST',
      `/v1/projects/${encodeURIComponent(projectId)}/transfer`,
      input,
      undefined,
      options,
      CollaborationMutationResultSchema
    );
  }

  async listProjectInvitations(
    projectId: string,
    options?: T3xRequestOptions
  ): Promise<ListProjectInvitationsResponse> {
    return this.request<ListProjectInvitationsResponse>(
      'GET',
      `/v1/projects/${encodeURIComponent(projectId)}/invitations`,
      undefined,
      undefined,
      options,
      ListProjectInvitationsResponseSchema
    );
  }

  async createProjectInvitation(
    projectId: string,
    input: CreateProjectInvitationRequest,
    options?: T3xRequestOptions
  ): Promise<CreateCollaborationInvitationResponse> {
    return this.request<CreateCollaborationInvitationResponse>(
      'POST',
      `/v1/projects/${encodeURIComponent(projectId)}/invitations`,
      input,
      undefined,
      options,
      CreateCollaborationInvitationResponseSchema
    );
  }

  async searchCollaborationUsers(
    query: string,
    options?: T3xRequestOptions
  ): Promise<SearchCollaborationUsersResponse> {
    return this.request<SearchCollaborationUsersResponse>(
      'GET',
      '/v1/users/search',
      undefined,
      { q: query },
      options,
      SearchCollaborationUsersResponseSchema
    );
  }

  async resolveCollaborationUsers(
    ids: string[],
    options?: T3xRequestOptions
  ): Promise<ResolveCollaborationUsersResponse> {
    return this.request<ResolveCollaborationUsersResponse>(
      'POST',
      '/v1/users/resolve',
      { ids },
      undefined,
      options,
      ResolveCollaborationUsersResponseSchema
    );
  }

  /** Names of the agents and services recorded in a project the caller can read. */
  async resolveProjectActors(
    projectId: string,
    ids: string[],
    options?: T3xRequestOptions
  ): Promise<ResolveProjectActorsResponse> {
    return this.request<ResolveProjectActorsResponse>(
      'GET',
      `/v1/projects/${encodeURIComponent(projectId)}/actors`,
      undefined,
      { ids: ids.join(',') },
      options,
      ResolveProjectActorsResponseSchema
    );
  }

  async listReceivedCollaborationInvitations(
    options?: T3xRequestOptions
  ): Promise<ListReceivedCollaborationInvitationsResponse> {
    return this.request<ListReceivedCollaborationInvitationsResponse>(
      'GET',
      '/v1/invitations',
      undefined,
      undefined,
      options,
      ListReceivedCollaborationInvitationsResponseSchema
    );
  }

  async revokeCollaborationInvitation(
    invitationId: string,
    options?: T3xRequestOptions
  ): Promise<CollaborationMutationResult> {
    return this.request<CollaborationMutationResult>(
      'DELETE',
      `/v1/invitations/${encodeURIComponent(invitationId)}`,
      undefined,
      undefined,
      options,
      CollaborationMutationResultSchema
    );
  }

  async acceptCollaborationInvitation(
    input: AcceptCollaborationInvitationRequest,
    options?: T3xRequestOptions
  ): Promise<AcceptCollaborationInvitationResponse> {
    return this.request<AcceptCollaborationInvitationResponse>(
      'POST',
      '/v1/invitations/accept',
      input,
      undefined,
      options,
      AcceptCollaborationInvitationResponseSchema
    );
  }

  async acceptCollaborationInvitationById(
    invitationId: string,
    options?: T3xRequestOptions
  ): Promise<AcceptCollaborationInvitationResponse> {
    return this.request<AcceptCollaborationInvitationResponse>(
      'POST',
      `/v1/invitations/${encodeURIComponent(invitationId)}/accept`,
      undefined,
      undefined,
      options,
      AcceptCollaborationInvitationResponseSchema
    );
  }

  async declineCollaborationInvitation(
    invitationId: string,
    options?: T3xRequestOptions
  ): Promise<CollaborationMutationResult> {
    return this.request<CollaborationMutationResult>(
      'POST',
      `/v1/invitations/${encodeURIComponent(invitationId)}/decline`,
      undefined,
      undefined,
      options,
      CollaborationMutationResultSchema
    );
  }

  // ============================================
  // Projects
  // ============================================

  async listProjects(params?: ListProjectsParams): Promise<ListProjectsResponse> {
    return this.request<ListProjectsResponse>(
      'GET',
      '/v1/projects',
      undefined,
      params as Record<string, string | number | undefined>
    );
  }

  async getProject(id: string): Promise<ProjectWithStats> {
    return this.request<ProjectWithStats>('GET', `/v1/projects/${id}`);
  }

  async resolveRepository(owner: string, name: string): Promise<RepositoryAddress> {
    return this.request(
      'GET',
      `/v1/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`
    );
  }

  async checkRepositoryName(
    namespace: string,
    name: string,
    projectId?: string
  ): Promise<RepositoryNameCheck> {
    const query = new URLSearchParams({ namespace, name });
    if (projectId) query.set('project_id', projectId);
    return this.request('GET', `/v1/repository-name?${query.toString()}`);
  }

  async createProject(input: CreateProjectInput): Promise<Project> {
    return this.request<Project>('POST', '/v1/projects', input);
  }

  async updateProject(id: string, input: UpdateProjectInput): Promise<Project> {
    return this.request<Project>('PUT', `/v1/projects/${encodeURIComponent(id)}`, input);
  }

  async changeProjectVisibility(
    id: string,
    input: ChangeProjectVisibilityInput
  ): Promise<ChangeProjectVisibilityResult> {
    return this.request<ChangeProjectVisibilityResult>(
      'PUT',
      `/v1/projects/${id}/visibility`,
      input
    );
  }

  async deleteProject(
    id: string,
    options?: { permanent?: boolean; onlyIfDeleted?: boolean }
  ): Promise<void> {
    await this.request<void>(
      'DELETE',
      `/v1/projects/${id}`,
      undefined,
      options?.permanent
        ? { permanent: 'true', ...(options.onlyIfDeleted ? { only_if_deleted: 'true' } : {}) }
        : undefined
    );
  }

  async restoreProject(id: string): Promise<Project> {
    return this.request<Project>('POST', `/v1/projects/${id}/restore`);
  }

  // ============================================
  // Source Threads
  // ============================================

  async listSourceThreads(
    projectId: string,
    params?: PaginationParams
  ): Promise<ListConversationsResponse> {
    return this.request<ListConversationsResponse>('GET', '/v1/conversations', undefined, {
      project_id: projectId,
      ...params,
    });
  }

  async getSourceThread(id: string): Promise<Conversation> {
    return this.request<Conversation>('GET', `/v1/conversations/${id}`);
  }

  async createSourceThread(input: CreateConversationInput): Promise<Conversation> {
    return this.request<Conversation>('POST', '/v1/conversations', input);
  }

  /** Rename a conversation you started, or choose who can read it. */
  async updateConversation(id: string, input: UpdateConversationInput): Promise<Conversation> {
    return this.request<Conversation>('PUT', `/v1/conversations/${encodeURIComponent(id)}`, input);
  }

  async deleteSourceThread(id: string): Promise<void> {
    await this.request<void>('DELETE', `/v1/conversations/${id}`);
  }

  async renameSourceThread(
    id: string,
    input: RenameConversationInput
  ): Promise<RenameConversationResult> {
    return this.request<RenameConversationResult>('PATCH', `/v1/conversations/${id}/rename`, input);
  }

  async getSourceThreadMemory(id: string): Promise<SourceThreadMemory> {
    return this.request<SourceThreadMemory>('GET', `/v1/conversations/${id}/memory`);
  }

  async getSourceThreadEvidence(
    projectId: string,
    conversationId: string,
    params?: PaginationParams
  ): Promise<ConversationSourceEvidence> {
    return this.request<ConversationSourceEvidence>(
      'GET',
      `/v1/projects/${encodeURIComponent(projectId)}/sources/conversations/${encodeURIComponent(
        conversationId
      )}`,
      undefined,
      {
        limit: params?.limit,
        offset: params?.offset,
      }
    );
  }

  async getSourceIngestionReceipt(
    projectId: string,
    requestId: string
  ): Promise<SourceIngestionReceipt> {
    return this.request(
      'GET',
      sourceIngestionPath(projectId, requestId),
      undefined,
      undefined,
      undefined,
      SourceIngestionReceiptSchema
    );
  }

  async ingestSource(
    projectId: string,
    requestId: string,
    input: SourceIngestionInput
  ): Promise<SourceIngestionReceipt> {
    return this.request(
      'POST',
      sourceIngestionPath(projectId, requestId),
      input,
      undefined,
      undefined,
      SourceIngestionReceiptSchema
    );
  }

  async listProjectSourceMaterials(projectId: string): Promise<ProjectSourceMaterial[]> {
    return this.request('GET', `/v1/projects/${encodeURIComponent(projectId)}/materials`);
  }

  async getProjectSourceMaterial(projectId: string, materialId: string) {
    return this.request<ProjectSourceMaterial & { content_text: string }>(
      'GET',
      `/v1/projects/${encodeURIComponent(projectId)}/materials/${encodeURIComponent(materialId)}`
    );
  }

  async getProjectSourceMaterialPage(projectId: string, materialId: string, page: number) {
    return this.request<ProjectSourceMaterialPage>(
      'GET',
      `/v1/projects/${encodeURIComponent(projectId)}/materials/${encodeURIComponent(materialId)}/pages/${page}`
    );
  }

  /** A small part of a repository, for a reader that cannot take all of it at once. */
  async readRepository(
    projectId: string,
    view: 'content' | 'schema' | 'search' | 'commits' | 'commit' | 'compare' | 'files',
    query: {
      at?: string;
      to?: string;
      path?: string;
      query?: string;
      material_id?: string;
      from?: number;
    } = {}
  ): Promise<Record<string, unknown>> {
    return this.request(
      'GET',
      `/v1/projects/${encodeURIComponent(projectId)}/reading/${view}`,
      undefined,
      query
    );
  }

  async getLegacyYOpsEvidence(
    projectId: string,
    conversationId: string,
    params?: LegacyYOpsEvidenceParams
  ): Promise<LegacyYOpsEvidence> {
    return this.request<LegacyYOpsEvidence>(
      'GET',
      `/v1/projects/${encodeURIComponent(projectId)}/sources/conversations/${encodeURIComponent(
        conversationId
      )}/legacy-yops`,
      undefined,
      {
        limit: params?.limit,
        offset: params?.offset,
        topic_id: params?.topicId,
        archived_only: params?.archivedOnly === undefined ? undefined : String(params.archivedOnly),
        order: params?.order,
      }
    );
  }

  // ============================================
  // Source Thread Turns
  // ============================================

  async listSourceThreadTurns(
    conversationId: string,
    params?: PaginationParams & { order?: 'asc' | 'desc' }
  ): Promise<ListTurnsResponse> {
    return this.request<ListTurnsResponse>('GET', '/v1/turns', undefined, {
      conversation_id: conversationId,
      ...params,
    });
  }

  async getSourceThreadTurn(hash: string): Promise<Turn> {
    return this.request<Turn>('GET', `/v1/turns/${hash}`);
  }

  async getSourceThreadTurnChain(hash: string): Promise<Turn[]> {
    return this.request<Turn[]>('GET', `/v1/turns/${hash}/chain`);
  }

  async appendSourceThreadTurn(input: CreateTurnInput): Promise<Turn> {
    return this.request<Turn>('POST', '/v1/turns', input);
  }

  /** @deprecated Use sourceThreads.list() or listSourceThreads(). */
  async listConversations(
    projectId: string,
    params?: PaginationParams
  ): Promise<ListConversationsResponse> {
    return this.listSourceThreads(projectId, params);
  }

  /** @deprecated Use sourceThreads.get() or getSourceThread(). */
  async getConversation(id: string): Promise<Conversation> {
    return this.getSourceThread(id);
  }

  /** @deprecated Use sourceThreads.create() or createSourceThread(). */
  async createConversation(input: CreateConversationInput): Promise<Conversation> {
    return this.createSourceThread(input);
  }

  /** @deprecated Use sourceThreads.remove() or deleteSourceThread(). */
  async deleteConversation(id: string): Promise<void> {
    await this.deleteSourceThread(id);
  }

  /** @deprecated Use sourceThreads.rename() or renameSourceThread(). */
  async renameConversation(
    id: string,
    input: RenameConversationInput
  ): Promise<RenameConversationResult> {
    return this.renameSourceThread(id, input);
  }

  /** @deprecated Use sourceThreads.evidence() or getSourceThreadEvidence(). */
  async getConversationSourceEvidence(
    projectId: string,
    conversationId: string,
    params?: PaginationParams
  ): Promise<ConversationSourceEvidence> {
    return this.getSourceThreadEvidence(projectId, conversationId, params);
  }

  /** @deprecated Use sourceThreads.listTurns() or listSourceThreadTurns(). */
  async listTurns(conversationId: string, params?: PaginationParams): Promise<ListTurnsResponse> {
    return this.listSourceThreadTurns(conversationId, params);
  }

  /** @deprecated Use sourceThreads.getTurn() or getSourceThreadTurn(). */
  async getTurn(hash: string): Promise<Turn> {
    return this.getSourceThreadTurn(hash);
  }

  /** @deprecated Use sourceThreads.getTurnChain() or getSourceThreadTurnChain(). */
  async getTurnChain(hash: string): Promise<Turn[]> {
    return this.getSourceThreadTurnChain(hash);
  }

  /** @deprecated Use sourceThreads.appendTurn() or appendSourceThreadTurn(). */
  async createTurn(input: CreateTurnInput): Promise<Turn> {
    return this.appendSourceThreadTurn(input);
  }

  // ============================================
  // Commits
  // ============================================

  async listCommits(projectId: string, params?: PaginationParams): Promise<ListCommitsResponse> {
    return this.request<ListCommitsResponse>(
      'GET',
      `/v1/projects/${projectId}/commits`,
      undefined,
      { ...params }
    );
  }

  async getCommit(projectId: string, digest: string): Promise<StoredRepositoryCommit> {
    return this.request<StoredRepositoryCommit>(
      'GET',
      `/v1/commits/${encodeURIComponent(digest)}`,
      undefined,
      { project_id: projectId }
    );
  }

  async getCommitForTransition(
    projectId: string,
    digest: string,
    transitionId: string
  ): Promise<StoredRepositoryCommit> {
    const { commit } = await this.request<{ commit: StoredRepositoryCommit }>(
      'GET',
      `/v1/commits/${encodeURIComponent(digest)}`,
      undefined,
      { project_id: projectId, transition_id: transitionId }
    );
    return commit;
  }

  async createCommitYSchemaRun(
    projectId: string,
    input: CreateCommitYSchemaRunInput
  ): Promise<CommitYSchemaRun> {
    return this.request(
      'POST',
      `/v1/projects/${encodeURIComponent(projectId)}/yschema-validation/runs`,
      input,
      undefined,
      undefined,
      CommitYSchemaRunSchema
    );
  }

  async getCommitYSchemaRun(runId: string): Promise<CommitYSchemaRun> {
    return this.request(
      'GET',
      `/v1/yschema-validation-runs/${encodeURIComponent(runId)}`,
      undefined,
      undefined,
      undefined,
      CommitYSchemaRunSchema
    );
  }

  async getCommittedSchemaBinding(
    projectId: string,
    commitDigest: string
  ): Promise<CommittedSchemaBinding> {
    return this.request(
      'GET',
      `/v1/projects/${encodeURIComponent(projectId)}/commits/${encodeURIComponent(commitDigest)}/schema-binding`,
      undefined,
      undefined,
      undefined,
      CommittedSchemaBindingSchema
    );
  }

  async getStateOverview(
    projectId: string,
    commitDigest: string,
    options: { stateDigest?: string; presentationDigest?: string } = {}
  ): Promise<StateOverview> {
    return this.request(
      'GET',
      `/v1/projects/${encodeURIComponent(projectId)}/commits/${encodeURIComponent(commitDigest)}/overview`,
      undefined,
      { state_digest: options.stateDigest, presentation_digest: options.presentationDigest },
      undefined,
      StateOverviewSchema
    );
  }

  async getStatePresentation(
    projectId: string,
    commitDigest: string,
    presentationDigest?: string
  ): Promise<StatePresentationResult> {
    const suffix = presentationDigest
      ? `?presentation_digest=${encodeURIComponent(presentationDigest)}`
      : '';
    return this.request(
      'GET',
      `/v1/projects/${encodeURIComponent(projectId)}/commits/${encodeURIComponent(commitDigest)}/presentation${suffix}`,
      undefined,
      undefined,
      undefined,
      StatePresentationResultSchema
    );
  }
  async reviseStatePresentation(
    projectId: string,
    refName: string,
    expectedHead: string,
    presentation: StatePresentationInput
  ) {
    return this.request(
      'POST',
      `/v1/projects/${encodeURIComponent(projectId)}/refs/${encodeURIComponent(refName)}/presentation-revisions`,
      { expectedHead, presentation },
      undefined,
      undefined,
      StateAuthorRevisionSchema
    );
  }

  /** Offer an HTML design that T3X fills from this commit. Only a person can approve it. */
  async proposePageDesign(
    projectId: string,
    commit: string,
    source: string
  ): Promise<ProposedPageDesign> {
    return this.request(
      'PUT',
      `/v1/projects/${encodeURIComponent(projectId)}/page-designs/proposed`,
      { commit, source },
      undefined,
      undefined,
      ProposedPageDesignSchema
    );
  }

  async publishStatePresentation(
    projectId: string,
    commitDigest: string,
    input: StatePresentationInput
  ): Promise<StatePresentationResult> {
    return this.request(
      'POST',
      `/v1/projects/${encodeURIComponent(projectId)}/commits/${encodeURIComponent(commitDigest)}/presentation`,
      input,
      undefined,
      undefined,
      StatePresentationResultSchema
    );
  }

  async exportCommitState(
    projectId: string,
    digest: string,
    format: StateExportArtifact['format'],
    expectedStateDigest?: string,
    options?: T3xRequestOptions,
    scope?: StateExportArtifact['scope']
  ): Promise<StateExportArtifact> {
    return this.request<StateExportArtifact>(
      'GET',
      `/v1/commits/${encodeURIComponent(digest)}/export`,
      undefined,
      { project_id: projectId, format, state_digest: expectedStateDigest, scope },
      options,
      StateExportArtifactSchema
    );
  }

  /** One version with the Schema it was committed under, as a single JSON file. */
  async exportCommitBundle(
    projectId: string,
    digest: string,
    options?: T3xRequestOptions
  ): Promise<PortableArtifact> {
    return this.request<PortableArtifact>(
      'GET',
      `/v1/commits/${encodeURIComponent(digest)}/export`,
      undefined,
      { project_id: projectId, format: 'bundle' },
      options,
      PortableArtifactSchema
    );
  }

  async commitRepositoryState(input: CommitRepositoryStateInput): Promise<CreatedRepositoryCommit> {
    return this.request<CreatedRepositoryCommit>('POST', '/v1/commits', input);
  }

  // ============================================
  // Branches
  // ============================================

  async listBranches(
    projectId: string,
    params?: PaginationParams & { initialize_main?: '0' }
  ): Promise<ListBranchesResponse> {
    return this.request<ListBranchesResponse>('GET', '/v1/branches', undefined, {
      project_id: projectId,
      ...params,
    });
  }

  async getCurrentBranch(projectId: string): Promise<Branch> {
    return this.request<Branch>('GET', '/v1/branches/current', undefined, {
      project_id: projectId,
    });
  }

  async createBranch(input: CreateBranchInput): Promise<Branch> {
    return this.request<Branch>('POST', '/v1/branches', input);
  }

  /** The comments that still wait on the open pull requests of a branch, oldest first. */
  async listBranchComments(projectId: string, branch: string): Promise<BranchComments> {
    return this.request<BranchComments>(
      'GET',
      `/v1/projects/${encodeURIComponent(projectId)}/pull-request-comments`,
      undefined,
      { branch }
    );
  }

  private pullRequests(projectId: string, rest = '') {
    return `/v1/projects/${encodeURIComponent(projectId)}/pull-requests${rest}`;
  }

  async listPullRequests(projectId: string): Promise<{ pull_requests: PullRequestSummary[] }> {
    return this.request('GET', this.pullRequests(projectId));
  }

  /** One page, newest first. `active` covers every pull request that is not merged or closed. */
  async listPullRequestPage(
    projectId: string,
    query: {
      status?: 'active' | 'merged' | 'all';
      state?: 'merged' | 'closed';
      limit?: number;
      before?: number;
    }
  ): Promise<{
    pull_requests: PullRequestSummary[];
    page: {
      next_before: number | null;
      state_counts: { open: number; merged: number; closed: number };
    };
  }> {
    return this.request('GET', this.pullRequests(projectId), undefined, { limit: 20, ...query });
  }

  async listIssues(
    projectId: string,
    query: { status?: 'open' | 'closed'; limit?: number; before?: number } = {}
  ): Promise<ProjectIssuePage> {
    const path = `/v1/projects/${encodeURIComponent(projectId)}/issues`;
    return this.request('GET', path, undefined, query);
  }

  async getIssue(projectId: string, number: number): Promise<ProjectIssueDetail> {
    return this.request('GET', `/v1/projects/${encodeURIComponent(projectId)}/issues/${number}`);
  }

  /** What a public repository shares with anyone: values, Schema and history of one branch. */
  async readPublicRepository(
    owner: string,
    name: string,
    query: { values?: 'false'; branch?: string } = {}
  ): Promise<PublicRepository> {
    const path = `/v1/public/explore/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
    return this.request('GET', path, undefined, query);
  }

  async findPublicProjects(query: { q?: string; limit?: number; cursor?: string } = {}): Promise<{
    items: PublicProject[];
    next_cursor: string | null;
  }> {
    return this.request('GET', '/v1/public/explore/projects', undefined, query);
  }

  /** What a visitor of a public project does. Reading needs no account, writing needs a person. */
  private visiting(projectId: string, path: string) {
    return `explore/projects/${encodeURIComponent(projectId)}/${path}`;
  }

  async listPublicIssues(
    projectId: string,
    query: { status?: 'open' | 'closed'; limit?: number; before?: number } = {}
  ): Promise<ProjectIssuePage> {
    return this.request(
      'GET',
      `/v1/public/${this.visiting(projectId, 'issues')}`,
      undefined,
      query
    );
  }

  async getPublicIssue(projectId: string, number: number): Promise<ProjectIssueDetail> {
    return this.request('GET', `/v1/public/${this.visiting(projectId, `issues/${number}`)}`);
  }

  async raisePublicIssue(
    projectId: string,
    issue: { title: string; body?: string; about?: { path: string; branch?: string } }
  ): Promise<ProjectIssueDetail> {
    return this.request('POST', `/v1/${this.visiting(projectId, 'issues')}`, issue);
  }

  async changePublicIssue(
    projectId: string,
    number: number,
    event: { kind: 'answer' | 'closed' | 'reopened'; body?: string }
  ): Promise<ProjectIssueDetail> {
    return this.request(
      'POST',
      `/v1/${this.visiting(projectId, `issues/${number}/events`)}`,
      event
    );
  }

  async listPublicPullRequests(
    projectId: string,
    query: { state?: 'open' | 'done'; limit?: number; before?: number } = {}
  ): Promise<unknown> {
    const path = `/v1/public/${this.visiting(projectId, 'pull-requests')}`;
    return this.request('GET', path, undefined, query);
  }

  async getPublicPullRequest(projectId: string, number: number): Promise<unknown> {
    return this.request('GET', `/v1/public/${this.visiting(projectId, `pull-requests/${number}`)}`);
  }

  async commentOnPublicPullRequest(
    projectId: string,
    number: number,
    body: string
  ): Promise<unknown> {
    const path = this.visiting(projectId, `pull-requests/${number}/comments`);
    return this.request('POST', `/v1/${path}`, { body });
  }

  /** What a copy changed since it was made. Null when its original takes no changes. */
  async getProjectOriginal(projectId: string, branch: string): Promise<ProjectOriginal | null> {
    const path = `/v1/projects/${encodeURIComponent(projectId)}/original`;
    return this.request('GET', path, undefined, { branch });
  }

  /** Send the changes of a copy to the project it came from, as a pull request into its main. */
  async sendToOriginal(
    projectId: string,
    changes: {
      branch: string;
      expected_commit: string;
      new_branch?: string;
      title: string;
      description?: string;
    }
  ): Promise<{ name: string; number: number }> {
    const path = `/v1/projects/${encodeURIComponent(projectId)}/original/pull-requests`;
    return this.request('POST', path, changes);
  }

  /** Raise an issue about one entry, or about the whole project. */
  async raiseIssue(
    projectId: string,
    issue: { title: string; body?: string; about?: { path: string; branch?: string } }
  ): Promise<ProjectIssueDetail> {
    return this.request('POST', `/v1/projects/${encodeURIComponent(projectId)}/issues`, issue);
  }

  /** Answer, close or reopen an issue. */
  async changeIssue(
    projectId: string,
    number: number,
    event: { kind: 'answer' | 'closed' | 'reopened'; body?: string }
  ): Promise<ProjectIssueDetail> {
    const path = `/v1/projects/${encodeURIComponent(projectId)}/issues/${number}/events`;
    return this.request('POST', path, event);
  }

  async commentOnPullRequest(
    projectId: string,
    number: number,
    comment: { body: string; change_id?: string }
  ): Promise<PullRequestDetail> {
    return this.request('POST', this.pullRequests(projectId, `/${number}/comments`), comment);
  }

  async resolvePullRequestComment(
    projectId: string,
    number: number,
    commentId: string,
    resolved = true
  ): Promise<PullRequestDetail> {
    const path = `/${number}/comments/${encodeURIComponent(commentId)}/resolution`;
    return this.request('POST', this.pullRequests(projectId, path), { resolved });
  }

  async editPullRequest(
    projectId: string,
    number: number,
    words: { title?: string; description?: string }
  ): Promise<PullRequestDetail> {
    return this.request('PATCH', this.pullRequests(projectId, `/${number}`), words);
  }

  async closePullRequest(projectId: string, number: number): Promise<unknown> {
    return this.request('POST', this.pullRequests(projectId, `/${number}/close`));
  }

  async reopenPullRequest(projectId: string, number: number): Promise<PullRequestDetail> {
    return this.request('POST', this.pullRequests(projectId, `/${number}/reopen`));
  }

  /** Delete a branch and keep its commits. Stops when commits are on no other branch. */
  async deleteBranch(
    projectId: string,
    name: string,
    expectedHead: string | null
  ): Promise<{ name: string; head_commit_hash: string | null; parent_branch: string | null }> {
    return this.request('DELETE', '/v1/branches', {
      project_id: projectId,
      name,
      expected_head: expectedHead,
    });
  }

  async getPullRequest(projectId: string, number: number): Promise<PullRequestDetail> {
    return this.request('GET', this.pullRequests(projectId, `/${number}`));
  }

  async getPullRequestMergeReview(
    projectId: string,
    number: number
  ): Promise<PullRequestMergeReview> {
    return this.request('GET', this.pullRequests(projectId, `/${number}/merge-review`));
  }

  async createPullRequest(
    projectId: string,
    input: CreatePullRequestInput
  ): Promise<PullRequestDetail> {
    return this.request('POST', this.pullRequests(projectId), input);
  }

  async rerunPullRequestChecks(projectId: string, number: number): Promise<PullRequestDetail> {
    return this.request('POST', this.pullRequests(projectId, `/${number}/checks/rerun`));
  }

  /** Merge the target branch into the branch of the pull request. */
  async updatePullRequestBranch(projectId: string, number: number): Promise<PullRequestDetail> {
    return this.request('POST', this.pullRequests(projectId, `/${number}/update-branch`));
  }

  async mergePullRequest(
    projectId: string,
    number: number,
    input: MergePullRequestInput
  ): Promise<PullRequestDetail> {
    return this.request('POST', this.pullRequests(projectId, `/${number}/merge`), input);
  }

  async switchBranch(projectId: string, branchName: string): Promise<Branch> {
    return this.request<Branch>('POST', '/v1/branches/switch', {
      project_id: projectId,
      branch_name: branchName,
    });
  }

  // ============================================
  // Diff
  // ============================================

  async compareCommittedStates(input: TwoWayDiffInput): Promise<CommittedStateComparison> {
    return this.request('POST', '/v1/diff/two-way', { ...input, representation: 'auto' });
  }

  async twoWayDiff(input: TwoWayDiffInput): Promise<DiffResult> {
    return this.request<DiffResult>('POST', '/v1/diff/two-way', input);
  }

  // ============================================
  // Generation
  // ============================================

  async generate(input: GenerationRequest): Promise<GenerationResponse> {
    return this.request<GenerationResponse>('POST', '/v1/chat', input);
  }

  async listGenerationProviders(): Promise<GenerationProviderCatalog> {
    return this.request<GenerationProviderCatalog>('GET', '/v1/chat/providers');
  }

  async listGenerationModels(): Promise<GenerationModelCatalog> {
    return this.request('GET', '/v1/llm/models');
  }

  /** @deprecated Use generation.complete() or generate(). */
  async chat(input: GenerationRequest): Promise<GenerationResponse> {
    return this.generate(input);
  }

  /** @deprecated Use generation.providers() or listGenerationProviders(). */
  async listChatProviders(): Promise<GenerationProviderCatalog> {
    return this.listGenerationProviders();
  }

  // ============================================
  // Pins
  // ============================================

  async listPins(projectId: string): Promise<ListPinsResponse> {
    return this.request<ListPinsResponse>('GET', `/v1/projects/${projectId}/pins`);
  }

  async createPin(projectId: string, input: CreatePinInput): Promise<Pin> {
    return this.request<Pin>('POST', `/v1/projects/${projectId}/pins`, input);
  }

  async getPin(id: string): Promise<Pin> {
    return this.request<Pin>('GET', `/v1/pins/${id}`);
  }

  async deletePin(id: string): Promise<{ deleted: boolean }> {
    return this.request<{ deleted: boolean }>('DELETE', `/v1/pins/${id}`);
  }

  // ============================================
  // Share Tokens
  // ============================================

  async createShareToken(input: CreateShareTokenInput): Promise<ShareToken> {
    return this.request<ShareToken>('POST', '/v1/share', input);
  }

  async listShareTokensByEntity(entityType: string, entityId: string): Promise<ShareToken[]> {
    return this.request<ShareToken[]>('GET', `/v1/share/entity/${entityType}/${entityId}`);
  }

  async revokeShareToken(id: string): Promise<void> {
    await this.request<void>('DELETE', `/v1/share/${id}`);
  }

  // ============================================
  // Webhooks
  // ============================================

  async listWebhooks(projectId?: string): Promise<Webhook[]> {
    return this.request<Webhook[]>('GET', '/v1/webhooks', undefined, {
      project_id: projectId,
    });
  }

  async createWebhook(input: CreateWebhookInput): Promise<WebhookWithSecret> {
    return this.request<WebhookWithSecret>('POST', '/v1/webhooks', input);
  }

  async updateWebhook(id: string, input: UpdateWebhookInput): Promise<Webhook> {
    return this.request<Webhook>('PATCH', `/v1/webhooks/${id}`, input);
  }

  async renewWebhookSecret(id: string): Promise<WebhookWithSecret> {
    return this.request<WebhookWithSecret>('POST', `/v1/webhooks/${id}/secret`);
  }

  async deleteWebhook(id: string): Promise<void> {
    await this.request<void>('DELETE', `/v1/webhooks/${id}`);
  }

  async testWebhook(id: string): Promise<{ ok: boolean }> {
    return this.request<{ ok: boolean }>('POST', `/v1/webhooks/${id}/test`);
  }

  // ============================================
  // Import
  // ============================================

  async previewUrl(input: ImportUrlInput): Promise<ImportUrlPreviewResult> {
    return this.request<ImportUrlPreviewResult>('POST', '/v1/import/url/preview', input);
  }

  async importUrl(input: ImportUrlInput): Promise<ImportUrlResult> {
    return this.request<ImportUrlResult>('POST', '/v1/import/url', input);
  }

  async importDocument(projectId: string, file: Blob, filename: string): Promise<ImportUrlResult> {
    return this.sendForm<ImportUrlResult>('/v1/import/document', file, filename, {
      project_id: projectId,
    });
  }

  /** One project as one file, for another T3X. */
  async exportProject(projectId: string): Promise<Blob> {
    const query = new URLSearchParams({ project_id: projectId });
    const response = await this.fetchFn(`${this.baseUrl}/v1/export/project?${query}`, {
      headers: this.headers,
    });
    if (!response.ok) await this.readForm(response);
    return response.blob();
  }

  /** Make a new private project from such a file. */
  async importProject(
    file: Blob,
    options: { name?: string; namespace?: string } = {}
  ): Promise<ImportedProject> {
    return this.sendForm<ImportedProject>('/v1/import/project', file, 'project.t3x', options);
  }

  /** Bring in what a file has and a copy of the same project does not have yet. */
  async addVersionsFromFile(projectId: string, file: Blob): Promise<AddedProjectVersions> {
    return this.sendForm<AddedProjectVersions>(
      `/v1/projects/${encodeURIComponent(projectId)}/import`,
      file,
      'project.t3x'
    );
  }

  private async sendForm<T>(
    path: string,
    file: Blob,
    filename: string,
    fields: Record<string, string | undefined> = {}
  ): Promise<T> {
    const body = new FormData();
    body.append('file', file, filename);
    for (const [name, value] of Object.entries(fields))
      if (value !== undefined) body.append(name, value);
    // Without a Content-Type, fetch sets the multipart boundary.
    const { 'Content-Type': _type, ...headers } = this.headers;
    return this.readForm<T>(
      await this.fetchFn(`${this.baseUrl}${path}`, { method: 'POST', headers, body })
    );
  }

  private async readForm<T>(response: Response): Promise<T> {
    const data = (await response.json()) as ApiResponse<T>;
    if (!response.ok || !data.success) {
      const error = !data.success ? data.error : { code: 'UNKNOWN', message: 'Unknown error' };
      throw new T3xApiError(error.code, error.message, response.status);
    }
    return (data as ApiSuccessResponse<T>).data;
  }

  async importPlatform(
    projectId: string,
    platformData: string,
    conversationIds?: string[]
  ): Promise<PlatformImportResult> {
    return this.request<PlatformImportResult>('POST', '/v1/import/platform', {
      project_id: projectId,
      platform_data: platformData,
      conversation_ids: conversationIds,
    });
  }

  // ============================================
  // Integration Verbs
  // ============================================

  async listRepositoryWorkspaces(projectId: string): Promise<ListRepositoryWorkspacesResponse> {
    return this.request<ListRepositoryWorkspacesResponse>(
      'GET',
      `/v1/projects/${encodeURIComponent(projectId)}/workspaces`
    );
  }

  async getRepositoryWorkspace(
    projectId: string,
    workspaceId: string
  ): Promise<RepositoryWorkspaceEnvelope> {
    return this.request<RepositoryWorkspaceEnvelope>(
      'GET',
      `/v1/projects/${encodeURIComponent(projectId)}/workspaces/${encodeURIComponent(workspaceId)}`
    );
  }

  async createWorkspaceExtractionProposal(
    projectId: string,
    workspaceId: string,
    input: CreateWorkspaceExtractionProposalInput
  ): Promise<WorkspaceExtractionProposalEnvelope> {
    return this.request<WorkspaceExtractionProposalEnvelope>(
      'POST',
      `/v1/projects/${encodeURIComponent(projectId)}/workspaces/${encodeURIComponent(workspaceId)}/extraction-proposals`,
      input
    );
  }

  async reviewWorkspaceTransition(
    projectId: string,
    workspaceId: string,
    input: ReviewWorkspaceTransitionInput
  ): Promise<WorkspaceTransitionReviewEnvelope> {
    return this.request<WorkspaceTransitionReviewEnvelope>(
      'POST',
      `/v1/projects/${encodeURIComponent(projectId)}/workspaces/${encodeURIComponent(workspaceId)}/transition/review`,
      input
    );
  }

  async decideWorkspaceTransition(
    projectId: string,
    workspaceId: string,
    input: DecideWorkspaceTransitionInput
  ): Promise<WorkspaceTransitionDecisionEnvelope> {
    return this.request<WorkspaceTransitionDecisionEnvelope>(
      'POST',
      `/v1/projects/${encodeURIComponent(projectId)}/workspaces/${encodeURIComponent(workspaceId)}/transition/decide`,
      input
    );
  }

  async listWorkspaceTransitionReviewSnapshots(
    projectId: string,
    workspaceId: string,
    params?: ListWorkspaceTransitionReviewSnapshotsParams
  ): Promise<ListWorkspaceTransitionReviewSnapshotsResponse> {
    return this.request<ListWorkspaceTransitionReviewSnapshotsResponse>(
      'GET',
      `/v1/projects/${encodeURIComponent(projectId)}/workspaces/${encodeURIComponent(workspaceId)}/transition/review-snapshots`,
      undefined,
      params
        ? {
            transition_id: params.transition_id,
            limit: params.limit,
          }
        : undefined
    );
  }

  async getLatestWorkspaceTransitionReviewSnapshot(
    projectId: string,
    workspaceId: string,
    params?: Pick<ListWorkspaceTransitionReviewSnapshotsParams, 'transition_id'>
  ): Promise<WorkspaceTransitionReviewSnapshotEnvelope> {
    return this.request<WorkspaceTransitionReviewSnapshotEnvelope>(
      'GET',
      `/v1/projects/${encodeURIComponent(projectId)}/workspaces/${encodeURIComponent(workspaceId)}/transition/review-snapshots/latest`,
      undefined,
      params ? { transition_id: params.transition_id } : undefined
    );
  }

  async getWorkspaceTransitionReviewSnapshot(
    projectId: string,
    workspaceId: string,
    snapshotId: string,
    options?: T3xRequestOptions
  ): Promise<WorkspaceTransitionReviewSnapshotEnvelope> {
    return this.request<WorkspaceTransitionReviewSnapshotEnvelope>(
      'GET',
      `/v1/projects/${encodeURIComponent(projectId)}/workspaces/${encodeURIComponent(workspaceId)}/transition/review-snapshots/${encodeURIComponent(snapshotId)}`,
      undefined,
      undefined,
      options
    );
  }

  async context(projectId: string, params?: ContextParams): Promise<ContextResult> {
    return this.request<ContextResult>(
      'GET',
      `/v1/projects/${projectId}/context`,
      undefined,
      params as Record<string, string | number | undefined>
    );
  }

  // ============================================
  // Transition control plane
  // ============================================

  async proposeTransition(
    projectId: string,
    input: ProposeTransitionInput
  ): Promise<ProposeTransitionResult> {
    return this.request<ProposeTransitionResult>(
      'POST',
      `/v1/projects/${encodeURIComponent(projectId)}/transitions`,
      input,
      undefined,
      undefined,
      transitionResponseSchemas.propose
    );
  }

  async generateWorkspaceProposal(
    projectId: string,
    input: GenerateWorkspaceProposalInput
  ): Promise<ProposeTransitionResult> {
    return this.request<ProposeTransitionResult>(
      'POST',
      `/v1/projects/${encodeURIComponent(projectId)}/proposal-generations`,
      input,
      undefined,
      undefined,
      transitionResponseSchemas.propose
    );
  }

  async inspectTransition(
    projectId: string,
    transitionId: string,
    options?: T3xRequestOptions
  ): Promise<InspectTransitionResult> {
    return this.request<InspectTransitionResult>(
      'GET',
      `/v1/projects/${encodeURIComponent(projectId)}/transitions/${encodeURIComponent(transitionId)}`,
      undefined,
      undefined,
      options,
      transitionResponseSchemas.inspect
    );
  }

  async verifyTransition(
    projectId: string,
    transitionId: string,
    input: VerifyTransitionInput
  ): Promise<VerifyTransitionResult> {
    return this.request<VerifyTransitionResult>(
      'POST',
      `/v1/projects/${encodeURIComponent(projectId)}/transitions/${encodeURIComponent(transitionId)}/verify`,
      input,
      undefined,
      undefined,
      transitionResponseSchemas.verify
    );
  }

  async attachTransitionStatement(
    projectId: string,
    transitionId: string,
    input: AttachTransitionStatementInput
  ): Promise<AttachTransitionStatementResult> {
    return this.request<AttachTransitionStatementResult>(
      'POST',
      `/v1/projects/${encodeURIComponent(projectId)}/transitions/${encodeURIComponent(transitionId)}/statements`,
      input,
      undefined,
      undefined,
      transitionResponseSchemas.attachStatement
    );
  }

  async decideTransition(
    projectId: string,
    transitionId: string,
    input: DecideTransitionInput
  ): Promise<DecideTransitionResult> {
    return this.request<DecideTransitionResult>(
      'POST',
      `/v1/projects/${encodeURIComponent(projectId)}/transitions/${encodeURIComponent(transitionId)}/decisions`,
      input,
      undefined,
      undefined,
      transitionResponseSchemas.decide
    );
  }

  async commitTransition(
    projectId: string,
    transitionId: string,
    input: CommitTransitionInput
  ): Promise<CommitTransitionResult> {
    return this.request<CommitTransitionResult>(
      'POST',
      `/v1/projects/${encodeURIComponent(projectId)}/transitions/${encodeURIComponent(transitionId)}/commits`,
      input,
      undefined,
      undefined,
      transitionResponseSchemas.commit
    );
  }

  // ============================================
  // YSchema Composition Registry
  // ============================================

  async listSchemaCatalog(
    params: {
      projectId?: string;
      canonical_name?: string;
      q?: string;
      cursor?: string;
      limit?: number;
    } = {}
  ): Promise<SchemaCatalogPage> {
    const { projectId, ...query } = params;
    const path = projectId
      ? `/v1/projects/${encodeURIComponent(projectId)}/yschema/catalog`
      : '/v1/yschema/catalog';
    return this.request('GET', path, undefined, query, undefined, SchemaCatalogPageSchema);
  }

  async readSchemaRegistryRelease(params: {
    projectId?: string;
    sourceProjectId?: string;
    canonicalName: string;
    version: string;
    expectedHash: string;
  }): Promise<SchemaReleaseReading> {
    const { projectId, ...query } = params;
    const path = projectId
      ? `/v1/projects/${encodeURIComponent(projectId)}/schema-studio/source`
      : '/v1/explore/schema-release';
    return this.request('GET', path, undefined, query, undefined, SchemaReleaseReadingSchema);
  }

  async listYSchemaArtifacts(
    params: ListYSchemaArtifactsParams = {}
  ): Promise<YSchemaArtifactRegistryPage> {
    const { projectId, ...query } = params;
    const path = projectId
      ? `/v1/projects/${encodeURIComponent(projectId)}/yschema/artifacts`
      : '/v1/yschema/artifacts';
    return this.request<YSchemaArtifactRegistryPage>(
      'GET',
      path,
      undefined,
      query as Record<string, string | number | undefined>
    );
  }

  async listProjectYSchemaVersions(
    projectId: string,
    family?: 'esphome-device' | 'prd' | 'prompt' | 'skill'
  ): Promise<ProjectYSchemaVersionHistory> {
    return this.request<ProjectYSchemaVersionHistory>(
      'GET',
      `/v1/projects/${encodeURIComponent(projectId)}/yschema/versions`,
      undefined,
      { family }
    );
  }

  async readStudioSchemaEditCandidate(projectId: string, workspaceId: string) {
    return this.request<StudioSchemaEditCandidate>(
      'GET',
      `${schemaStudioPath(projectId)}/edit-candidates/${encodeURIComponent(workspaceId)}`,
      undefined,
      undefined,
      undefined,
      StudioSchemaEditCandidateSchema
    );
  }

  async saveStudioSchemaEditCandidate(
    projectId: string,
    input: SaveStudioSchemaEditCandidateInput
  ) {
    return this.request<StudioSchemaEditCandidateSaveResult>(
      'PUT',
      `${schemaStudioPath(projectId)}/edit-candidates/${encodeURIComponent(input.workspaceId)}`,
      input,
      undefined,
      undefined,
      StudioSchemaEditCandidateSaveResultSchema
    );
  }

  async previewStudioSchema(projectId: string, input: StudioPreviewInput) {
    return this.request<StudioPreview>(
      'POST',
      `${schemaStudioPath(projectId)}/preview`,
      input,
      undefined,
      undefined,
      StudioPreviewSchema
    );
  }

  async previewStudioSchemaPreparation(
    projectId: string,
    workspaceId: string,
    input: SchemaPreparationInput
  ) {
    return this.request<SchemaPreparationPreview>(
      'POST',
      `${schemaStudioPath(projectId)}/preparation/${encodeURIComponent(workspaceId)}/preview`,
      input,
      undefined,
      undefined,
      SchemaPreparationPreviewSchema
    );
  }

  async previewYSchemaComposition(
    composition: YSchemaCompositionDraft,
    projectId?: string
  ): Promise<YSchemaCompositionPreview> {
    const path = projectId
      ? `/v1/projects/${encodeURIComponent(projectId)}/yschema/compositions/preview`
      : '/v1/yschema/compositions/preview';
    return this.request<YSchemaCompositionPreview>('POST', path, composition);
  }

  async getWorkspaceYSchemaComposition(
    projectId: string,
    workspaceId: string
  ): Promise<WorkspaceYSchemaCompositionResult> {
    return this.request<WorkspaceYSchemaCompositionResult>(
      'GET',
      `/v1/projects/${encodeURIComponent(projectId)}/workspaces/${encodeURIComponent(
        workspaceId
      )}/schema-composition`
    );
  }

  async saveWorkspaceYSchemaComposition(
    projectId: string,
    workspaceId: string,
    composition: YSchemaCompositionDraft,
    workspaceRevision: number
  ): Promise<WorkspaceYSchemaCompositionResult> {
    return this.request<WorkspaceYSchemaCompositionResult>(
      'PUT',
      `/v1/projects/${encodeURIComponent(projectId)}/workspaces/${encodeURIComponent(
        workspaceId
      )}/schema-composition`,
      { composition, if_revision: workspaceRevision }
    );
  }

  async applyWorkspaceYSchemaComposition(
    projectId: string,
    workspaceId: string,
    input: { workspaceRevision: number; compositionRevision: number; compositionHash: string }
  ): Promise<WorkspaceYSchemaCompositionResult> {
    return this.request<WorkspaceYSchemaCompositionResult>(
      'POST',
      `/v1/projects/${encodeURIComponent(projectId)}/workspaces/${encodeURIComponent(
        workspaceId
      )}/schema-composition/apply`,
      {
        if_revision: input.workspaceRevision,
        composition_revision: input.compositionRevision,
        composition_hash: input.compositionHash,
      }
    );
  }

  async publishWorkspaceYSchemaComposition(
    projectId: string,
    workspaceId: string,
    input: PublishWorkspaceYSchemaCompositionInput
  ): Promise<YSchemaArtifactManifest> {
    return this.request<YSchemaArtifactManifest>(
      'POST',
      `/v1/projects/${encodeURIComponent(projectId)}/workspaces/${encodeURIComponent(
        workspaceId
      )}/schema-composition/publish`,
      {
        visibility: 'community',
        composition_revision: input.compositionRevision,
        composition_hash: input.compositionHash,
        canonical_name: input.canonicalName,
        version: input.version,
        title: input.title,
        ...(input.description ? { description: input.description } : {}),
        ...(input.releaseNotes ? { release_notes: input.releaseNotes } : {}),
        ...(input.license ? { license: input.license } : {}),
        ...(input.tags?.length ? { tags: input.tags } : {}),
      }
    );
  }

  // ============================================
  // Readiness
  // ============================================

  async ready(): Promise<{ status: string; checks: { database: string } }> {
    const response = await this.fetchFn(`${this.rootUrl}/ready`, {
      headers: this.headers,
    });
    const json = (await response.json()) as ApiResponse<{
      status: string;
      checks: { database: string };
    }>;
    if (!response.ok || !json.success) {
      const err = !json.success ? json.error : { code: 'NOT_READY', message: 'Service not ready' };
      throw new T3xApiError(err.code, err.message, response.status);
    }
    return (json as ApiSuccessResponse<{ status: string; checks: { database: string } }>).data;
  }
}

/**
 * Create a T3X API client
 */
export function createClient(config: T3xClientConfig): T3xClient {
  return new T3xClient(config);
}
