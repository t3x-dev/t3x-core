/**
 * T3X API Application Factory
 *
 * Assembles the Hono app with all routes and middleware.
 * Exported as a factory function so the cloud repo can extend it
 * (e.g., inject auth middleware, add SaaS-specific routes).
 *
 * Usage (open-source):
 *   const app = createApp();
 *
 * Usage (cloud):
 *   const app = createApp({
 *     middleware: [authMiddleware],
 *     routes: (api) => { api.route('/', authCallbackRoutes); },
 *   });
 */

import { OpenAPIHono } from '@hono/zod-openapi';
import { apiReference } from '@scalar/hono-api-reference';
import type { Context, MiddlewareHandler } from 'hono';
import { Hono } from 'hono';
import {
  createDeploymentCapabilitiesMiddleware,
  type DeploymentCapabilitiesSource,
} from './lib/deployment-capabilities';
import { unexpectedErrorResponse } from './lib/errors';
import type { GuestPolicy } from './lib/guest-policy';
import {
  createInferenceRuntime,
  createInferenceRuntimeMiddleware,
  type InferenceRuntime,
  type InferenceRuntimeOptions,
} from './lib/inference';
import type { ProjectLifecyclePolicy } from './lib/project-lifecycle-policy';
import type { ProjectVisibilityPolicy } from './lib/project-visibility-policy';
import {
  createGenerationProviderRuntimeMiddleware,
  defaultGenerationProviderRuntime,
  type GenerationProviderRuntime,
} from './lib/provider-runtime';
import { repositoryReadTimingMiddleware } from './lib/repository-read-timing';
import type { TransitionControlPlaneOptions } from './lib/transition-control-plane';
import { connectedAppUsageMiddleware, recordInferenceUsage } from './lib/usage-tracking';
import {
  createWorkspaceSourceRunnerProvider,
  type WorkspaceSourceTransitionCapabilities,
} from './lib/workspace-source-transition';
import { setupWebSocket } from './lib/ws';
import { authMiddleware, type BearerTokenVerifier } from './middleware/auth';
import { conversationAccessMiddleware } from './middleware/conversation-access';
import { corsMiddleware } from './middleware/cors';
import { loggerMiddleware } from './middleware/logger';
import { projectAccessMiddleware } from './middleware/project-access';
import {
  createRateLimitL1,
  createRateLimitL2,
  databaseRateLimitStore,
  type RateLimitStore,
} from './middleware/rate-limit';
import { repositoryDelegationMiddleware } from './middleware/repository-delegation';
import { requestIdMiddleware } from './middleware/request-id';
import { responseCachePolicyMiddleware } from './middleware/response-cache-policy';
import { workspaceAccessMiddleware } from './middleware/workspace-access';
import {
  apiKeysRoutes,
  authLocalRoutes,
  authLogoutRoutes,
  authMeRoutes,
  automationsRoutes,
  autopilotRoutes,
  branchRoutes,
  collaborationCommandRoutes,
  collaborationInvitationRoutes,
  collaborationReadRoutes,
  commitRoutes,
  comparisonsRoutes,
  configuredRunsRoutes,
  contentSnapshotPreviewRoutes,
  contentSnapshotRoutes,
  contextRoutes,
  conversationRoutes,
  createExploreEditorPicksRoutes,
  createProjectVisibilityRoutes,
  createTransitionControlPlaneRoutes,
  createWorkspaceSourceTransitionRoutes,
  curateRoutes,
  deployAgentRoutes,
  deploymentCapabilitiesRoutes,
  diffRoutes,
  docsYopsRoutes,
  exploreRoutes,
  exploreShowcaseRoutes,
  gateRoutes,
  generationRoutes,
  githubRoutes,
  healthRoutes,
  importRoutes,
  ingestRoutes,
  llmRoutes,
  localConfigRoutes,
  materialsRoutes,
  namespaceRoutes,
  pageDesignRoutes,
  pinsRoutes,
  projectChecksRoutes,
  projectIssueRoutes,
  projectLogoRoutes,
  projectReviewsRoutes,
  projectRoutes,
  projectTransferRoutes,
  promptCompileRoutes,
  providersRoutes,
  pullRequestRoutes,
  recipesRoutes,
  relationsRoutes,
  runnerRoutes,
  runsRoutes,
  schemaStudioRoutes,
  shareRoutes,
  skillArtifactRoutes,
  sourceChatDraftReplyRoutes,
  sourceEvidenceRoutes,
  sourceIngestionRoutes,
  sourceTextRevisionRoutes,
  stateSinceRoutes,
  statusRoutes,
  templatesRoutes,
  transitionPolicyBindingRoutes,
  turnRoutes,
  usageRoutes,
  webhooksRoutes,
  workspaceAssistantRoutes,
  workspaceAuthoringRoutes,
  workspaceExtractionProposalRoutes,
  workspaceRoutes,
  workspaceValidationRoutes,
  yopsValidateRoutes,
  yschemaCompositionRoutes,
  yschemaValidationRoutes,
} from './routes';
import { mcpDelegationRoutes } from './routes/mcp-delegations.openapi';
import { projectFileRoutes } from './routes/project-files.openapi';
import { repositoryObjectAddressRoutes } from './routes/repository-object-addresses.openapi';
import { repositoryPathRoutes } from './routes/repository-paths.openapi';
import { createWsRoute } from './routes/ws';
import type { AppEnv } from './types';

export interface CreateAppOptions {
  /** Shared rate-limit backend. Defaults to persistent PostgreSQL counters. */
  rateLimitStore?: RateLimitStore;
  /** Expose successful repository-read durations on diagnostic deployments. */
  repositoryReadTiming?: boolean;
  /** Skip built-in local auth (username/password). Set true for SaaS with OAuth. */
  skipLocalAuth?: boolean;
  /** Skip built-in API Key auth middleware. Set true when cloud repo provides its own auth. */
  skipBuiltinAuth?: boolean;
  /** Enable machine-local config routes that read/write ~/.t3x state for standalone local apps only. */
  enableLocalConfigRoutes?: boolean;
  /** Additional middleware inserted between rateLimitL1 and rateLimitL2 (e.g., auth) */
  middleware?: MiddlewareHandler[];
  /** Additional routes mounted on the OpenAPI router (e.g., auth callback) */
  routes?: (api: OpenAPIHono) => void;
  /** Raw-token verifier for WebSocket upgrades. Defaults to persisted API keys. */
  websocketTokenVerifier?: BearerTokenVerifier;
  /** Server-owned exact-source secret and Runner capabilities. */
  workspaceSourceTransition?: WorkspaceSourceTransitionCapabilities;
  /** Server-owned Transition verification providers and external predicate allowlist. */
  transitionControlPlane?: TransitionControlPlaneOptions;
  /** Provider-neutral execution gateway and admission policy. Defaults preserve OSS behavior. */
  inference?: InferenceRuntimeOptions;
  /** Provider-neutral model composition. Defaults adapt the direct OSS registry. */
  providerRuntime?: GenerationProviderRuntime;
  /** Public deployment-scoped capabilities. Dynamic sources fail closed per request. */
  deploymentCapabilities?: DeploymentCapabilitiesSource;
  /** Host-owned publication and private-project capacity orchestration. */
  projectVisibilityPolicy?: ProjectVisibilityPolicy;
  /** Host-owned admission policy for create, import, restore, transfer, and clone operations. */
  projectLifecyclePolicy?: ProjectLifecyclePolicy;
  /** Host-owned limit on the people whom a namespace shares private repositories with. */
  guestPolicy?: GuestPolicy;
}

export interface CreateAppResult {
  app: Hono;
  /** Provider-neutral model authority composed for this application instance. */
  providerRuntime: GenerationProviderRuntime;
  /** Provider-neutral inference boundary composed for this application. */
  inferenceRuntime: InferenceRuntime;
  /** Pass to the `websocket` option of @hono/node-server v2 `serve()`. */
  websocket: ReturnType<typeof setupWebSocket>['websocket'];
}

export function createApp(options?: CreateAppOptions): CreateAppResult {
  const app = new Hono();
  const rateLimitStore = options?.rateLimitStore ?? databaseRateLimitStore;
  const providerRuntime = options?.providerRuntime ?? defaultGenerationProviderRuntime;
  const inferenceRuntime = createInferenceRuntime(options?.inference);
  const transitionControlPlane =
    options?.workspaceSourceTransition?.runner === undefined
      ? options?.transitionControlPlane
      : {
          ...options.transitionControlPlane,
          nativeProviders: [
            ...(options.transitionControlPlane?.nativeProviders ?? []),
            createWorkspaceSourceRunnerProvider(options.workspaceSourceTransition),
          ],
        };

  // Global middleware (order: RequestId → CORS → Logger → Response Cache Policy
  // → L1 Rate Limit → Auth/[extensions] → L2 Rate Limit). The cache policy wraps
  // auth so it can apply headers after either built-in or Cloud auth completes.
  app.use('*', requestIdMiddleware);
  app.use('*', createDeploymentCapabilitiesMiddleware(options?.deploymentCapabilities));
  app.use('*', createGenerationProviderRuntimeMiddleware(providerRuntime));
  app.use('*', createInferenceRuntimeMiddleware(inferenceRuntime, recordInferenceUsage));
  app.use('*', corsMiddleware);
  app.use('*', loggerMiddleware);
  if (options?.repositoryReadTiming) app.use('*', repositoryReadTimingMiddleware);
  app.use('*', responseCachePolicyMiddleware);
  app.use('*', createRateLimitL1(rateLimitStore));

  // Auth middleware: validates Bearer API key (built-in, used by OSS self-hosted)
  // Cloud repo skips this and provides its own auth middleware via options.middleware
  if (!options?.skipBuiltinAuth) {
    app.use('*', authMiddleware);
  }

  // Extension point: additional middleware (e.g., extra SaaS middleware from cloud repo)
  if (options?.middleware) {
    for (const mw of options.middleware) {
      app.use('*', mw);
    }
  }

  app.use('*', createRateLimitL2(rateLimitStore));
  app.use('*', repositoryDelegationMiddleware);
  app.use('*', connectedAppUsageMiddleware);

  // Health check at root (not under /api)
  app.route('/', healthRoutes);

  // Create OpenAPI-enabled API router for all v1 routes
  const api = new OpenAPIHono({
    defaultHook: (result, c) => {
      if (!result.success) {
        return c.json(
          {
            success: false,
            error: {
              code: 'INVALID_REQUEST',
              message: result.error.issues
                .map((i) => `${i.path.join('.')}: ${i.message}`)
                .join('; '),
            },
          },
          400
        );
      }
    },
  });

  if (options?.projectLifecyclePolicy || options?.projectVisibilityPolicy || options?.guestPolicy) {
    api.use('*', async (c, next) => {
      const context = c as Context<AppEnv>;
      context.set('projectLifecyclePolicy', options.projectLifecyclePolicy);
      context.set('projectVisibilityPolicy', options.projectVisibilityPolicy);
      context.set('guestPolicy', options.guestPolicy);
      return next();
    });
  }

  api.use('/v1/*', conversationAccessMiddleware);
  // Project-level access control: gate all /v1/projects/:projectId/* sub-routes
  api.use('/v1/projects/:projectId/*', projectAccessMiddleware);
  api.use('/v1/projects/:projectId/*', workspaceAccessMiddleware);

  // Mount routes
  api.route('/', statusRoutes);
  api.route('/', deploymentCapabilitiesRoutes);
  api.route('/', namespaceRoutes);
  api.route('/', collaborationReadRoutes);
  api.route('/', collaborationCommandRoutes);
  api.route('/', collaborationInvitationRoutes);
  api.route('/', repositoryPathRoutes);
  api.route('/', projectFileRoutes);
  api.route('/', repositoryObjectAddressRoutes);
  api.route('/', projectRoutes);
  api.route('/', createProjectVisibilityRoutes(options?.projectVisibilityPolicy));
  api.route('/', pullRequestRoutes);
  api.route('/', conversationRoutes);
  api.route('/', turnRoutes);
  api.route('/', commitRoutes);
  api.route('/', branchRoutes);
  api.route('/', generationRoutes);
  api.route('/', curateRoutes);
  api.route('/', diffRoutes);
  api.route('/', runnerRoutes);
  api.route('/', deployAgentRoutes);
  api.route('/', gateRoutes); // /v1/gate/check
  api.route('/', yopsValidateRoutes); // /v1/yops/validate
  api.route('/', yschemaValidationRoutes); // /v1/projects/:projectId/yschema-validation/*
  api.route('/', schemaStudioRoutes);
  api.route('/', contentSnapshotPreviewRoutes);
  api.route('/', contentSnapshotRoutes);
  api.route('/', createExploreEditorPicksRoutes());
  api.route('/', exploreRoutes);
  api.route('/', exploreShowcaseRoutes);
  api.route('/', yschemaCompositionRoutes); // /v1/yschema/artifacts and /v1/yschema/compositions/preview
  api.route('/', promptCompileRoutes); // /v1/prompts/compile-preview
  api.route('/', skillArtifactRoutes); // /v1/projects/:projectId/commits/:commitHash/artifacts/skill
  api.route('/', docsYopsRoutes); // /v1/docs/yops
  api.route('/', configuredRunsRoutes);
  api.route('/', runsRoutes);
  api.route('/', pinsRoutes);
  api.route('/', apiKeysRoutes);
  api.route('/', mcpDelegationRoutes);
  api.route('/', transitionPolicyBindingRoutes);
  api.route('/', createTransitionControlPlaneRoutes(transitionControlPlane));
  api.route('/', shareRoutes);
  api.route('/', sourceChatDraftReplyRoutes);
  api.route('/', sourceTextRevisionRoutes);
  api.route('/', sourceEvidenceRoutes);
  api.route('/', sourceIngestionRoutes);
  api.route('/', comparisonsRoutes);
  api.route('/', templatesRoutes);
  api.route('/', webhooksRoutes);
  api.route('/', recipesRoutes);
  api.route('/', automationsRoutes);
  api.route('/', projectTransferRoutes);
  api.route('/', importRoutes);
  api.route('/', materialsRoutes);
  api.route('/', ingestRoutes);
  api.route('/', providersRoutes);
  api.route('/', llmRoutes);
  if (options?.enableLocalConfigRoutes) {
    api.route('/', localConfigRoutes);
  }
  api.route('/', autopilotRoutes);
  api.route('/', projectChecksRoutes);
  api.route('/', projectLogoRoutes);
  api.route('/', pageDesignRoutes);
  api.route('/', projectIssueRoutes);
  api.route('/', projectReviewsRoutes);
  api.route('/', stateSinceRoutes);
  api.route('/', contextRoutes);
  api.route('/', relationsRoutes);
  api.route('/', workspaceValidationRoutes);
  api.route('/', createWorkspaceSourceTransitionRoutes(options?.workspaceSourceTransition));
  api.route('/', workspaceExtractionProposalRoutes);
  api.route('/', workspaceRoutes);
  api.route('/', workspaceAuthoringRoutes);
  api.route('/', workspaceAssistantRoutes);

  // Auth /me route (always available — works with any auth provider)
  api.route('/', authMeRoutes);
  api.route('/', authLogoutRoutes);
  api.route('/', githubRoutes);

  // Token usage metering
  api.route('/', usageRoutes);

  // Local auth routes (username/password register + login)
  // Skipped when SaaS provides its own OAuth auth
  if (!options?.skipLocalAuth) {
    api.route('/', authLocalRoutes);
  }

  // Extension point: additional routes from cloud repo (e.g., OAuth auth callback)
  if (options?.routes) {
    options.routes(api);
  }

  // OpenAPI spec endpoint
  api.doc('/openapi.json', {
    openapi: '3.1.0',
    info: {
      title: 'T3X API',
      version: '1.0.0',
      description: 'Version control for schema-backed YAML state.',
      license: {
        name: 'Apache-2.0',
        url: 'https://www.apache.org/licenses/LICENSE-2.0',
      },
    },
    servers: [{ url: 'http://localhost:8000/api', description: 'Local development' }],
    tags: [
      { name: 'Deployment', description: 'Public deployment capability discovery' },
      { name: 'Health', description: 'Health check endpoints' },
      { name: 'Projects', description: 'Project management' },
      { name: 'Repositories', description: 'Repository object addresses' },
      { name: 'Checks', description: 'Project checks and verification records' },
      { name: 'Explore', description: 'Public project, schema, and content discovery' },
      { name: 'Content', description: 'Content snapshot previews, publication, and withdrawal' },
      { name: 'Namespaces', description: 'Personal and organization namespaces' },
      {
        name: 'Collaboration',
        description: 'Namespace membership, project guest, and invitation management',
      },
      { name: 'Conversations', description: 'Conversation management' },
      { name: 'Turns', description: 'Turn (message) management' },
      { name: 'Sources', description: 'Repository-owned source and evidence reads' },
      { name: 'Workspaces', description: 'Workspace review and YOps handoff workflows' },
      {
        name: 'Workspace Validation',
        description: 'Workspace validation profiles, runs, and results',
      },
      { name: 'Artifacts', description: 'Generated and stored workspace artifacts' },
      { name: 'Commits', description: 'Version control commits' },
      { name: 'Branches', description: 'Branch management' },
      { name: 'Drafts', description: 'Draft management' },
      { name: 'YSchema', description: 'YSchema validation workflows' },
      { name: 'Prompts', description: 'Deterministic Prompt validation and compilation previews' },
      { name: 'YOps', description: 'YOps validation and mutation operations' },
      { name: 'YOps Log', description: 'Structured-state change log (incremental tree changes)' },
      { name: 'Diff', description: 'Structured diff operations' },
      { name: 'Extract', description: 'LLM-based structured extraction from conversations' },
      { name: 'Extraction', description: 'Extraction workflows and generated YOps plans' },
      { name: 'Curation', description: 'Source selection and curation previews' },
      { name: 'Gate', description: 'Quality gate checks (structure, semantic, business)' },
      { name: 'Issues', description: 'Questions about a value or a whole project' },
      { name: 'Pull requests', description: 'Branch review and deterministic merge workflows' },
      { name: 'Reviews', description: 'Prepared drafts and pull requests by decision status' },
      { name: 'Export', description: 'Export operations' },
      { name: 'Generation', description: 'Model generation and provider discovery' },
      { name: 'Runner', description: 'Grey-box agent evaluation' },
      {
        name: 'Transition',
        description: 'Transition control plane, authority, and policy administration',
      },
      { name: 'Deploy Agents', description: 'Deploy agent management (register, run, evaluate)' },
      { name: 'Auth', description: 'Authentication callbacks (OAuth user creation)' },
      { name: 'MCP authorization', description: 'OAuth consent and repository Agent access' },
      { name: 'API Keys', description: 'API key management (create, list, revoke)' },
      { name: 'Share', description: 'Share link management (create, resolve, revoke)' },
      { name: 'Comparisons', description: 'Saved A/B comparison snapshots' },
      { name: 'Templates', description: 'Reusable prompt templates for leaf generation' },
      { name: 'Pins', description: 'Pin management (source selection for commits and context)' },
      { name: 'Webhooks', description: 'Webhook event subscriptions' },
      { name: 'Automations', description: 'Webhooks and recipes of every repository' },
      {
        name: 'Recipes',
        description: 'Workflow recipe automation (event-triggered action pipelines)',
      },
      { name: 'Import', description: 'Import project data from archives' },
      { name: 'Materials', description: 'Imported materials and source documents' },
      { name: 'Ingest', description: 'External content ingestion' },
      { name: 'Providers', description: 'LLM provider configuration and status' },
      { name: 'Usage', description: 'Token and request usage metering' },
      { name: 'Topics', description: 'Topic extraction and project topic management' },
      { name: 'Relations', description: 'Semantic relation management' },
      { name: 'Source Text Revisions', description: 'Source text revision history' },
      { name: 'Reference', description: 'Reference documentation endpoints' },
      { name: 'Integration', description: 'Integration endpoints for external clients' },
      { name: 'Local Config', description: 'Machine-local standalone app configuration' },
      { name: 'Autopilot', description: 'Autopilot planning and execution helpers' },
    ],
  });

  // Scalar API Reference UI
  api.get(
    '/docs',
    apiReference({
      theme: 'kepler',
      url: '/api/openapi.json',
      pageTitle: 'T3X API Reference',
    })
  );

  // Mount API routes under /api prefix
  app.route('/api', api);

  // WebSocket — real-time event push (mounted at root, not under /api)
  const { upgradeWebSocket, websocket } = setupWebSocket();
  app.route('/', createWsRoute(upgradeWebSocket, options?.websocketTokenVerifier));

  // 404 handler
  app.notFound((c) => {
    return c.json(
      {
        success: false,
        error: {
          code: 'NOT_FOUND',
          message: `Route ${c.req.method} ${c.req.path} not found`,
        },
      },
      404
    );
  });

  // Error handler
  app.onError(unexpectedErrorResponse);

  return { app, providerRuntime, inferenceRuntime, websocket };
}

// ── Re-exports for cloud repo (`import { ... } from '@t3x-dev/api'`) ──

// Database
export { closeDB, getDB } from './lib/db';
// Error utilities
export { createError, errorResponse, zodErrorHook } from './lib/errors';
// Real-time event bus
export { eventBus, type RealtimeEvent, type RealtimeEventType } from './lib/event-bus';
export { roomManager } from './lib/room-manager';

// Background tasks
export { startTimeoutChecker, stopTimeoutChecker } from './lib/timeout-checker';
// Logger
export { pinoLogger } from './middleware/logger';

// Common OpenAPI schemas
export { ErrorResponseSchema, SuccessResponseSchema } from './schemas/common';
// Type definitions
export type { AppEnv } from './types';
