import { isDeepStrictEqual } from 'node:util';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  BranchCommentsSchema,
  type MergeWorkspaceDecision,
  type PullRequestComment,
  PullRequestCommentSchema,
} from '@t3x-dev/api-client';
import { MergePathError, uniqueMergePaths, validateMergePaths } from '@t3x-dev/application';
import {
  collectResult,
  type MergeDecision,
  type MergeResult,
  mergeRelations,
  runOperation,
} from '@t3x-dev/core';
import {
  type AnyDB,
  acquirePullRequestLock,
  addPullRequestActivity,
  type Branch,
  closeFixedIssues,
  commitMergeDraft,
  createMergeDraft,
  createPullRequest,
  ensureMainBranch,
  findActivePullRequestByBranches,
  findBranchByName,
  findBranchesByProject,
  findPullRequestByNumber,
  fixedIssueNumbers,
  getMergeDraft,
  getRepositoryAddresses,
  getTransitionPolicyBinding,
  listPullRequestActivity,
  listPullRequestChecks,
  listPullRequestPage,
  listPullRequestsByProject,
  listRepositoryObjectAddresses,
  type PullRequestStatus,
  recordPullRequestCheckRun,
  replacePullRequestChecks,
  type PullRequest as StoredPullRequest,
  type PullRequestActivity as StoredPullRequestActivity,
  type PullRequestCheck as StoredPullRequestCheck,
  TransitionHeadConflictError,
  updateMergeDraft,
  updatePullRequest,
} from '@t3x-dev/storage';
import type { ActorRef } from '@t3x-dev/transition';
import type { Context } from 'hono';
import { getAuthorFromContext } from '../lib/auth';
import { commitDistances } from '../lib/commit-distances';
import { listCommitsAhead } from '../lib/commit-reading';
import { getDB } from '../lib/db';
import { zodErrorHook } from '../lib/errors';
import { readMergeDraftDecision, type StoredMergeDecision } from '../lib/merge-draft-decisions';
import { isOwnProposal } from '../lib/own-proposal';
import { assertProjectAccess, assertProjectEditAndRead } from '../lib/project-access';
import { openBranchComments, pullRequestComments } from '../lib/pull-request-comments';
import {
  buildCompareCandidates,
  loadRepositoryCommit,
  PullRequestCompareCandidateSchema,
  type RepositoryCommitView,
  summarizeBranchChanges,
} from '../lib/pull-request-comparison';
import { answersBesideConflicts, takesAsItIs } from '../lib/pull-request-review';
import { timeRepositoryRead } from '../lib/repository-read-timing';
import {
  RepositorySchemaEvidenceError,
  RepositorySchemaMergeError,
  RepositorySchemaMigrationRequiredError,
} from '../lib/repository-schema-merge';
import {
  decideRepositoryYOpsMerge,
  getRepositoryMergeCommit,
  getRepositorySemanticCommit,
  inspectRepositoryYOpsMergeSchema,
  RepositoryMergeCommitNotFoundError,
  RepositoryMergeInvalidError,
  RepositoryStateDecisionDeniedError,
  RepositoryStateDomainUnsupportedError,
  reviewRepositoryYOpsMerge,
  TransitionReviewStaleError,
} from '../lib/repository-state-transition';
import { requestAuthor } from '../lib/request-person';
import { getRequestPrincipal } from '../lib/request-principal';
import { pullRequestPage } from '../lib/review-page';
import {
  deriveTrustedTransitionPrincipal,
  resolveCompatibilityTransitionAuthority,
  resolveCompatibilityTransitionWriteAuthority,
  TransitionPolicyBindingRequiredError,
  TransitionProjectScopeDeniedError,
  TransitionScopeDeniedError,
  toTrustedTransitionAuthor,
  transitionApiKey,
} from '../lib/transition-authority';
import { webhookDispatcher } from '../lib/webhook-dispatcher';
import { synchronizeCleanBranchWorkspaces } from '../lib/workspace-reconciliation';
import { pinoLogger } from '../middleware/logger';
import { buildPipelineContext } from '../ops/context';
import { MergeError, mapMergeServiceError, mergeExecuteOp, mergePrepareOp } from '../ops/merge';
import { ErrorResponseSchema, SuccessResponseSchema } from '../schemas/common';
import {
  MergeChangeSchema,
  type MergeDecisionRequest,
  MergeDecisionRequestSchema,
} from '../schemas/merge';
import { CommitHistoryProjectionSchema } from './commits.openapi';

export const pullRequestRoutes = new OpenAPIHono({ defaultHook: zodErrorHook });

const ACTIVE_STATUSES: PullRequestStatus[] = ['draft', 'open', 'checking', 'ready', 'blocked'];
const FINISHED_STATUSES: PullRequestStatus[] = ['merged', 'closed'];

const PullRequestStatusSchema = z.enum([
  'draft',
  'open',
  'checking',
  'ready',
  'blocked',
  'merged',
  'closed',
]);
const PullRequestCheckStatusSchema = z.enum([
  'pending',
  'running',
  'passed',
  'warning',
  'blocked',
  'failed',
]);

const PullRequestSchema = z.object({
  id: z.string(),
  number: z.number().int().positive(),
  project_id: z.string(),
  title: z.string(),
  description: z.string(),
  source_branch: z.string(),
  target_branch: z.string(),
  source_commit_id: z.string(),
  target_base_commit_id: z.string(),
  merge_draft_id: z.string().nullable(),
  merge_commit_id: z.string().nullable(),
  status: PullRequestStatusSchema,
  readiness_current: z.boolean().optional(),
  author_id: z.string(),
  author_kind: z.enum(['human', 'agent', 'service']),
  author_delegator_id: z.string().nullable(),
  steward_id: z.string().nullable(),
  review_owner_id: z.string().nullable(),
  workspace_id: z.string().nullable(),
  release_lane_id: z.string().nullable(),
  linked_work: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
  merged_at: z.string().nullable(),
  closed_at: z.string().nullable(),
});

const PullRequestCheckSchema = z.object({
  id: z.string(),
  pull_request_id: z.string(),
  kind: z.enum([
    'source_commit',
    'target_commit',
    'base_freshness',
    'schema_compatibility',
    'merge_simulation',
    'conflict_resolution',
    'output_impact',
    'review_requirement',
    'permission',
  ]),
  status: PullRequestCheckStatusSchema,
  title: z.string(),
  message: z.string().nullable(),
  started_at: z.string().nullable(),
  completed_at: z.string().nullable(),
});

const PullRequestActivitySchema = z.object({
  id: z.string(),
  pull_request_id: z.string(),
  actor_id: z.string(),
  type: z.enum([
    'created',
    'description_updated',
    'status_changed',
    'checks_reran',
    'commented',
    'comment_answered',
    'copy_sent',
    'comment_resolved',
    'comment_reopened',
    'base_updated',
    'merged',
    'closed',
  ]),
  message: z.string(),
  details: z.record(z.string(), z.unknown()).nullable(),
  created_at: z.string(),
});

const PullRequestDiffSummarySchema = z.object({
  changed_nodes: z.number().int().nonnegative(),
  yops_operations: z.number().int().nonnegative(),
  output_impacts: z.number().int().nonnegative(),
  source_refs: z.number().int().nonnegative(),
});

const PullRequestDetailSchema = PullRequestSchema.extend({
  page_path: z.string().optional(),
  page_url: z.string().optional(),
  current_heads: z.object({
    source_commit_id: z.string().nullable(),
    target_commit_id: z.string().nullable(),
  }),
  diff_summary: PullRequestDiffSummarySchema,
  checks: z.array(PullRequestCheckSchema),
  activity: z.array(PullRequestActivitySchema),
  comments: z.array(PullRequestCommentSchema),
  required_action: z.object({ kind: z.literal('schema_migration'), branch: z.string() }).nullable(),
  /** The target branch asks for another reviewer, and the person who reads this is the author. */
  needs_another_reviewer: z.boolean(),
  /** The target branch has commits that the source branch does not have yet. */
  can_update_branch: z.boolean(),
});

const PullRequestListResponseSchema = z.object({
  pull_requests: z.array(
    PullRequestSchema.extend({
      check_states: z
        .array(z.object({ kind: z.string(), status: PullRequestCheckStatusSchema }))
        .optional(),
    })
  ),
  counts: z.object({
    active: z.number().int().nonnegative(),
    merged: z.number().int().nonnegative(),
  }),
  page: z
    .object({
      next_before: z.number().int().positive().nullable(),
      total: z.number().int().nonnegative(),
      state_counts: z.object({
        open: z.number().int().nonnegative(),
        merged: z.number().int().nonnegative(),
        closed: z.number().int().nonnegative(),
      }),
    })
    .optional(),
});

const PullRequestCompareResponseSchema = z.object({
  base_branches: z.array(z.string()),
  compare_branches: z.array(PullRequestCompareCandidateSchema),
});

type ApiPullRequest = z.infer<typeof PullRequestSchema>;
type ApiPullRequestCheck = z.infer<typeof PullRequestCheckSchema>;
type ApiPullRequestActivity = z.infer<typeof PullRequestActivitySchema>;

function toApiPullRequest(pullRequest: StoredPullRequest): ApiPullRequest {
  return {
    id: pullRequest.pullRequestId,
    number: pullRequest.number,
    project_id: pullRequest.projectId,
    title: pullRequest.title,
    description: pullRequest.description,
    source_branch: pullRequest.sourceBranch,
    target_branch: pullRequest.targetBranch,
    source_commit_id: pullRequest.sourceCommitHash,
    target_base_commit_id: pullRequest.targetBaseCommitHash,
    merge_draft_id: pullRequest.mergeDraftId,
    merge_commit_id: pullRequest.mergeCommitHash,
    status: pullRequest.status as ApiPullRequest['status'],
    author_id: pullRequest.authorId,
    author_kind: pullRequest.authorKind as ApiPullRequest['author_kind'],
    author_delegator_id: pullRequest.authorDelegatorId,
    steward_id: null,
    review_owner_id: pullRequest.reviewOwnerId,
    workspace_id: null,
    release_lane_id: null,
    linked_work: pullRequest.linkedWork,
    created_at: pullRequest.createdAt.toISOString(),
    updated_at: pullRequest.updatedAt.toISOString(),
    merged_at: pullRequest.mergedAt?.toISOString() ?? null,
    closed_at: pullRequest.closedAt?.toISOString() ?? null,
  };
}

function toApiCheck(check: StoredPullRequestCheck): ApiPullRequestCheck {
  return {
    id: check.checkId,
    pull_request_id: check.pullRequestId,
    kind: check.kind as ApiPullRequestCheck['kind'],
    status: check.status as ApiPullRequestCheck['status'],
    title: check.title,
    message: check.message,
    started_at: check.startedAt?.toISOString() ?? null,
    completed_at: check.completedAt?.toISOString() ?? null,
  };
}

function toApiActivity(activity: StoredPullRequestActivity): ApiPullRequestActivity {
  return {
    id: activity.activityId,
    pull_request_id: activity.pullRequestId,
    actor_id: activity.actorId,
    type: activity.type as ApiPullRequestActivity['type'],
    message: activity.message,
    details: activity.details,
    created_at: activity.createdAt.toISOString(),
  };
}

type Db = Awaited<ReturnType<typeof getDB>>;

const readerOf = (c: Context) => deriveTrustedTransitionPrincipal(getRequestPrincipal(c)).actor;

async function toApiDetail(db: AnyDB, pullRequest: StoredPullRequest, reader: ActorRef) {
  const [checks, activity, source, target, rule, addresses] = await Promise.all([
    listPullRequestChecks(db, pullRequest.pullRequestId),
    listPullRequestActivity(db, pullRequest.pullRequestId),
    findBranchByName(db, pullRequest.projectId, pullRequest.sourceBranch),
    findBranchByName(db, pullRequest.projectId, pullRequest.targetBranch),
    getTransitionPolicyBinding(db, pullRequest.projectId, pullRequest.targetBranch),
    getRepositoryAddresses(db, [pullRequest.projectId]),
  ]);
  const author = pullRequestAuthorActor(pullRequest);
  const latestRerun = [...activity].reverse().find((item) => item.type === 'checks_reran');
  const action = latestRerun?.details?.required_action;
  const readinessCurrent =
    source?.headCommitHash === pullRequest.sourceCommitHash &&
    target?.headCommitHash === pullRequest.targetBaseCommitHash;
  const canUpdateBranch =
    !FINISHED_STATUSES.includes(pullRequest.status as PullRequestStatus) &&
    pullRequest.sourceBranch !== 'main' &&
    // The copy writes this branch. It sends its own commits.
    !activity.some((item) => item.type === 'copy_sent') &&
    !!source?.headCommitHash &&
    !!target?.headCommitHash &&
    (await commitDistances(db, pullRequest.projectId, source.headCommitHash, target.headCommitHash))
      .behind > 0;
  return {
    ...toApiPullRequest(pullRequest),
    ...pullRequestPage(addresses.get(pullRequest.projectId)?.canonical_path, pullRequest.number),
    readiness_current: readinessCurrent,
    current_heads: {
      source_commit_id: source?.headCommitHash ?? null,
      target_commit_id: target?.headCommitHash ?? null,
    },
    diff_summary: pullRequest.diffSummary,
    checks: checks.map(toApiCheck),
    activity: activity.map(toApiActivity),
    comments: pullRequestComments(pullRequest, activity),
    required_action:
      pullRequest.status === 'blocked' &&
      readinessCurrent &&
      latestRerun?.details?.source_commit_id === pullRequest.sourceCommitHash &&
      latestRerun.details.target_commit_id === pullRequest.targetBaseCommitHash &&
      action &&
      typeof action === 'object' &&
      'kind' in action &&
      action.kind === 'schema_migration' &&
      'branch' in action &&
      typeof action.branch === 'string'
        ? { kind: 'schema_migration' as const, branch: action.branch }
        : null,
    needs_another_reviewer:
      rule !== null &&
      (await isOwnProposal(db, {
        projectId: pullRequest.projectId,
        refName: pullRequest.targetBranch,
        proposer: author,
        decider: reader,
        policy: rule.policy,
      })),
    can_update_branch: canUpdateBranch,
  };
}

function errorBody(code: string, message: string, details?: Record<string, unknown>) {
  return {
    success: false as const,
    error: { code, message, ...(details === undefined ? {} : { details }) },
  };
}

function mergePathErrorBody(error: MergePathError) {
  return errorBody(error.code, error.message, error.path ? { path: error.path } : undefined);
}

function actorAudit(
  actor: ActorRef & { delegator?: { kind: 'human'; id: string } }
): Record<string, unknown> {
  return {
    actor: {
      kind: actor.kind,
      id: actor.id,
      ...(actor.delegator === undefined ? {} : { delegator: actor.delegator }),
    },
  };
}

function pullRequestAuthorActor(
  pullRequest: StoredPullRequest
): ActorRef & { delegator?: { kind: 'human'; id: string } } {
  return {
    kind: pullRequest.authorKind as ActorRef['kind'],
    id: pullRequest.authorId,
    ...(pullRequest.authorDelegatorId
      ? { delegator: { kind: 'human' as const, id: pullRequest.authorDelegatorId } }
      : {}),
  };
}

function matchesReview(
  pr: StoredPullRequest,
  draft: NonNullable<Awaited<ReturnType<typeof getMergeDraft>>>
) {
  return (
    draft.draftId === pr.mergeDraftId &&
    draft.projectId === pr.projectId &&
    draft.sourceBranch === pr.sourceBranch &&
    draft.targetBranch === pr.targetBranch &&
    draft.sourceHash === pr.sourceCommitHash &&
    draft.targetHash === pr.targetBaseCommitHash
  );
}

async function requireProject(c: Parameters<typeof assertProjectAccess>[0], projectId: string) {
  const db = await getDB();
  const access = await assertProjectAccess(c, db, projectId);
  return { access, db };
}

function toPullRequestListItem(
  item: StoredPullRequest,
  branchesByName: ReadonlyMap<string, Branch>
) {
  return {
    ...toApiPullRequest(item),
    readiness_current:
      branchesByName.get(item.sourceBranch)?.headCommitHash === item.sourceCommitHash &&
      branchesByName.get(item.targetBranch)?.headCommitHash === item.targetBaseCommitHash,
  };
}

const listPullRequestsRoute = createRoute({
  method: 'get',
  path: '/v1/projects/{projectId}/pull-requests',
  tags: ['Pull requests'],
  summary: 'List project pull requests',
  request: {
    params: z.object({ projectId: z.string().min(1) }),
    query: z.object({
      status: z.enum(['active', 'merged', 'all']).default('active'),
      query: z.string().optional(),
      state: z
        .enum(['draft', 'open', 'checking', 'ready', 'blocked', 'merged', 'closed'])
        .optional(),
      limit: z.coerce.number().int().min(1).max(100).optional(),
      before: z.coerce.number().int().min(1).max(2147483647).optional(),
    }),
  },
  responses: {
    200: {
      description: 'Project pull requests',
      content: {
        'application/json': { schema: SuccessResponseSchema(PullRequestListResponseSchema) },
      },
    },
    404: {
      description: 'Project not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

// @ts-expect-error - OpenAPI handler return type
pullRequestRoutes.openapi(listPullRequestsRoute, async (c) => {
  const { projectId } = c.req.valid('param');
  const { query, status, state, limit, before } = c.req.valid('query');
  const { access, db } = await timeRepositoryRead(c, 'project_access', () =>
    requireProject(c, projectId)
  );
  if (access instanceof Response) return access;

  if (limit !== undefined || before !== undefined || state !== undefined) {
    const statuses = state
      ? [state]
      : status === 'all'
        ? undefined
        : status === 'merged'
          ? FINISHED_STATUSES
          : ACTIVE_STATUSES;
    const result = await timeRepositoryRead(c, 'pr_query', () =>
      listPullRequestPage(db, projectId, {
        statuses,
        query,
        before,
        limit: limit ?? 20,
      })
    );
    const branchesByName = result.items.length
      ? new Map(
          (await findBranchesByProject(db, { projectId })).map((branch) => [branch.name, branch])
        )
      : new Map<string, Branch>();
    return c.json(
      {
        success: true as const,
        data: {
          pull_requests: result.items.map((item) => ({
            ...toPullRequestListItem(item, branchesByName),
            check_states: item.checkStates,
          })),
          counts: {
            active: result.stateCounts.open,
            merged: result.stateCounts.merged + result.stateCounts.closed,
          },
          page: {
            next_before: result.nextBefore,
            total: result.total,
            state_counts: result.stateCounts,
          },
        },
      },
      200
    );
  }

  const all = await timeRepositoryRead(c, 'pr_query', () =>
    listPullRequestsByProject(db, projectId)
  );
  const active = all.filter((item) => ACTIVE_STATUSES.includes(item.status as PullRequestStatus));
  const finished = all.filter((item) =>
    FINISHED_STATUSES.includes(item.status as PullRequestStatus)
  );
  const scoped = status === 'merged' ? finished : status === 'all' ? all : active;
  const normalizedQuery = query?.trim().toLowerCase();
  const filtered = normalizedQuery
    ? scoped.filter((item) =>
        [
          item.title,
          item.description,
          item.sourceBranch,
          item.targetBranch,
          item.authorId,
          item.reviewOwnerId,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(normalizedQuery)
      )
    : scoped;
  const branchesByName = new Map(
    (await findBranchesByProject(db, { projectId })).map((branch) => [branch.name, branch])
  );

  return c.json(
    {
      success: true as const,
      data: {
        pull_requests: filtered.map((item) => toPullRequestListItem(item, branchesByName)),
        counts: { active: active.length, merged: finished.length },
      },
    },
    200
  );
});

const comparePullRequestsRoute = createRoute({
  method: 'get',
  path: '/v1/projects/{projectId}/pull-requests/compare',
  tags: ['Pull requests'],
  summary: 'List real branch comparisons available for pull request creation',
  request: {
    params: z.object({ projectId: z.string().min(1) }),
    query: z.object({ base: z.string().default('main') }),
  },
  responses: {
    200: {
      description: 'Comparable project branches',
      content: {
        'application/json': { schema: SuccessResponseSchema(PullRequestCompareResponseSchema) },
      },
    },
    400: {
      description: 'Base branch has no commit',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Project or base branch not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

// @ts-expect-error - OpenAPI handler return type
pullRequestRoutes.openapi(comparePullRequestsRoute, async (c) => {
  const { projectId } = c.req.valid('param');
  const { base } = c.req.valid('query');
  const { access, db } = await requireProject(c, projectId);
  if (access instanceof Response) return access;
  await ensureMainBranch(db, projectId);
  const branches = await findBranchesByProject(db, { projectId });
  const baseBranch = branches.find((branch) => branch.name === base);
  if (!baseBranch)
    return c.json(errorBody('BASE_BRANCH_NOT_FOUND', `Branch ${base} not found.`), 404);
  const active = await listPullRequestsByProject(db, projectId, ACTIVE_STATUSES);
  const candidates = await buildCompareCandidates(db, projectId, baseBranch, branches, active);
  const addresses = await listRepositoryObjectAddresses(
    db,
    projectId,
    'commit',
    candidates
      .flatMap((candidate) => [
        candidate.head_commit_id,
        candidate.base_commit_id,
        candidate.merge_base_commit_id,
      ])
      .filter((id): id is string => id !== null)
  );
  return c.json(
    {
      success: true as const,
      data: {
        base_branches: branches.map((branch) => branch.name),
        compare_branches: candidates.map((candidate) => ({
          ...candidate,
          head_commit_number: addresses.get(candidate.head_commit_id),
          base_commit_number: candidate.base_commit_id
            ? addresses.get(candidate.base_commit_id)
            : undefined,
          merge_base_commit_number: candidate.merge_base_commit_id
            ? addresses.get(candidate.merge_base_commit_id)
            : undefined,
        })),
      },
    },
    200
  );
});

/** Writes a pull request with its first checks. The caller has compared the two commits. */
export async function recordPullRequest(
  db: AnyDB,
  input: {
    projectId: string;
    title: string;
    description: string;
    source: { branch: string; commit: RepositoryCommitView };
    target: { branch: string; commit: RepositoryCommitView };
    actor: Parameters<typeof actorAudit>[0];
    changedNodes: number;
    draft?: boolean;
    reviewOwnerId?: string;
    linkedWork?: string;
  }
) {
  const { projectId, source, target, actor } = input;
  const sourceCommit = source.commit;
  const targetCommit = target.commit;
  const pullRequest = await createPullRequest(db, {
    projectId,
    title: input.title,
    description: input.description,
    sourceBranch: source.branch,
    targetBranch: target.branch,
    sourceCommitHash: sourceCommit.hash,
    targetBaseCommitHash: targetCommit.hash,
    status: input.draft ? 'draft' : 'open',
    authorId: actor.id,
    authorKind: actor.kind,
    ...(actor.delegator === undefined ? {} : { authorDelegatorId: actor.delegator.id }),
    reviewOwnerId: input.reviewOwnerId,
    linkedWork: input.linkedWork,
    diffSummary: {
      changed_nodes: input.changedNodes,
      yops_operations: sourceCommit.yops_log_ids.length,
      output_impacts: 0,
      source_refs: sourceCommit.sources?.length ?? 0,
    },
  });
  const startedAt = pullRequest.createdAt;
  await replacePullRequestChecks(db, pullRequest.pullRequestId, [
    {
      kind: 'source_commit',
      status: 'passed',
      title: 'Source commit',
      message: `${sourceCommit.hash} exists on ${source.branch}.`,
      startedAt,
      completedAt: startedAt,
    },
    {
      kind: 'target_commit',
      status: 'passed',
      title: 'Target commit',
      message: `${targetCommit.hash} exists on ${target.branch}.`,
      startedAt,
      completedAt: startedAt,
    },
    {
      kind: 'merge_simulation',
      status: 'pending',
      title: 'Merge simulation',
      message: 'Run readiness to prepare a deterministic merge.',
      startedAt,
    },
  ]);
  await addPullRequestActivity(db, pullRequest.pullRequestId, {
    actorId: actor.id,
    type: 'created',
    message: 'Pull request created. Merge readiness checks are queued.',
    details: {
      ...actorAudit(actor),
      source_branch: source.branch,
      source_commit_id: sourceCommit.hash,
      target_branch: target.branch,
      target_commit_id: targetCommit.hash,
    },
    createdAt: pullRequest.createdAt,
  });
  return pullRequest;
}

const createPullRequestRoute = createRoute({
  method: 'post',
  path: '/v1/projects/{projectId}/pull-requests',
  tags: ['Pull requests'],
  summary: 'Create a project pull request from real branch heads',
  request: {
    params: z.object({ projectId: z.string().min(1) }),
    body: {
      content: {
        'application/json': {
          schema: z.strictObject({
            title: z.string().min(1),
            description: z.string().default(''),
            source_branch: z.string().min(1),
            target_branch: z.string().min(1),
            expected_source_commit_id: z.string().min(1),
            expected_target_commit_id: z.string().min(1),
            draft: z.boolean().default(false),
            review_owner_id: z.string().optional(),
            linked_work: z.string().optional(),
            steward_id: z.string().optional(),
            workspace_id: z.string().optional(),
            release_lane_id: z.string().optional(),
          }),
        },
      },
    },
  },
  responses: {
    201: {
      description: 'Pull request created',
      content: { 'application/json': { schema: SuccessResponseSchema(PullRequestDetailSchema) } },
    },
    400: {
      description: 'Invalid branch pair',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Project, branch, or commit not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    403: {
      description: 'Credential lacks pull request proposal authority',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    409: {
      description: 'A pull request already exists or a compared branch head moved',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

pullRequestRoutes.openapi(createPullRequestRoute, async (c) => {
  const { projectId } = c.req.valid('param');
  const body = c.req.valid('json');
  const { access, db } = await requireProject(c, projectId);
  if (access instanceof Response) return access;
  await ensureMainBranch(db, projectId);
  if (body.source_branch === body.target_branch) {
    return c.json(
      errorBody('PULL_REQUEST_BRANCHES_IDENTICAL', 'Source and target branches must be different.'),
      400
    );
  }

  const [sourceBranch, targetBranch] = await Promise.all([
    findBranchByName(db, projectId, body.source_branch),
    findBranchByName(db, projectId, body.target_branch),
  ]);
  if (!sourceBranch || !targetBranch) {
    return c.json(
      errorBody('PULL_REQUEST_BRANCH_NOT_FOUND', 'Source or target branch does not exist.'),
      404
    );
  }
  if (!sourceBranch.headCommitHash || !targetBranch.headCommitHash) {
    return c.json(
      errorBody(
        'PULL_REQUEST_BRANCH_EMPTY',
        'Source and target branches must both contain a commit.'
      ),
      400
    );
  }
  if (
    sourceBranch.headCommitHash !== body.expected_source_commit_id ||
    targetBranch.headCommitHash !== body.expected_target_commit_id
  ) {
    return c.json(
      errorBody(
        'PULL_REQUEST_BRANCH_HEAD_CHANGED',
        'A branch moved after comparison. Refresh the comparison before creating the pull request.'
      ),
      409
    );
  }
  const existing = await findActivePullRequestByBranches(
    db,
    projectId,
    body.source_branch,
    body.target_branch
  );
  if (existing) {
    return c.json(
      errorBody(
        'PULL_REQUEST_ALREADY_EXISTS',
        `PR #${existing.number} already tracks this branch pair.`
      ),
      409
    );
  }
  let sourceCommit: RepositoryCommitView | null;
  let targetCommit: RepositoryCommitView | null;
  let changedNodes: number;
  try {
    [sourceCommit, targetCommit] = await Promise.all([
      loadRepositoryCommit(db, projectId, sourceBranch.headCommitHash),
      loadRepositoryCommit(db, projectId, targetBranch.headCommitHash),
    ]);
    if (!sourceCommit || !targetCommit) {
      return c.json(
        errorBody(
          'PULL_REQUEST_COMMIT_NOT_FOUND',
          'A branch head does not resolve to a project commit.'
        ),
        404
      );
    }
    const distances = await commitDistances(db, projectId, sourceCommit.hash, targetCommit.hash);
    const summary = await summarizeBranchChanges(
      db,
      projectId,
      sourceCommit,
      targetCommit,
      distances.mergeBase
    );
    changedNodes = summary.changedNodes;
    if (distances.ahead === 0 || !summary.hasChanges) {
      return c.json(
        errorBody(
          'PULL_REQUEST_NO_CHANGES',
          'The source branch has no changes against the target branch.'
        ),
        400
      );
    }
  } catch (error) {
    if (error instanceof RepositoryStateDomainUnsupportedError)
      return c.json(errorBody(error.code, error.message), 400);
    throw error;
  }
  let createAuthority: Awaited<ReturnType<typeof resolveCompatibilityTransitionAuthority>>;
  try {
    createAuthority = await resolveCompatibilityTransitionAuthority({
      db,
      apiKey: transitionApiKey(c),
      projectId,
      scopes: ['transition:propose'],
    });
  } catch (error) {
    if (
      error instanceof TransitionScopeDeniedError ||
      error instanceof TransitionProjectScopeDeniedError
    ) {
      return c.json(errorBody(error.code, error.message), 403);
    }
    throw error;
  }
  const actor = createAuthority.principal.actor;
  const pullRequest = await recordPullRequest(db, {
    projectId,
    title: body.title,
    description: body.description,
    source: { branch: sourceBranch.name, commit: sourceCommit },
    target: { branch: targetBranch.name, commit: targetCommit },
    actor,
    changedNodes,
    draft: body.draft,
    reviewOwnerId: body.review_owner_id,
    linkedWork: body.linked_work,
  });
  if (
    body.draft ||
    (actor.kind !== 'human' && !createAuthority.principal.scopes.includes('transition:verify'))
  ) {
    return c.json(
      { success: true as const, data: await toApiDetail(db, pullRequest, readerOf(c)) },
      201
    );
  }
  let readied = pullRequest;
  try {
    readied = await runPullRequestReadiness(db, {
      projectId,
      number: pullRequest.number,
      actor,
      pipelineContext: await buildPipelineContext(c, projectId),
    });
  } catch {
    // The PR exists either way; a failed first run stays queued for an explicit rerun.
  }
  return c.json({ success: true as const, data: await toApiDetail(db, readied, readerOf(c)) }, 201);
});

const getPullRequestRoute = createRoute({
  method: 'get',
  path: '/v1/projects/{projectId}/pull-requests/{number}',
  tags: ['Pull requests'],
  summary: 'Get a project pull request',
  request: {
    params: z.object({ projectId: z.string().min(1), number: z.coerce.number().int().positive() }),
  },
  responses: {
    200: {
      description: 'Pull request detail',
      content: { 'application/json': { schema: SuccessResponseSchema(PullRequestDetailSchema) } },
    },
    404: {
      description: 'Project or pull request not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

// @ts-expect-error - OpenAPI handler return type
pullRequestRoutes.openapi(getPullRequestRoute, async (c) => {
  const { number, projectId } = c.req.valid('param');
  const { access, db } = await requireProject(c, projectId);
  if (access instanceof Response) return access;
  // The checks are replaced by a rerun. Read their inputs and both heads from one snapshot.
  const detail = await db.transaction(
    async (tx) => {
      const reader = tx as AnyDB;
      const pullRequest = await findPullRequestByNumber(reader, projectId, number);
      return pullRequest ? toApiDetail(reader, pullRequest, readerOf(c)) : null;
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' }
  );
  if (!detail) return c.json(errorBody('PULL_REQUEST_NOT_FOUND', 'Pull request not found.'), 404);
  return c.json({ success: true as const, data: detail }, 200);
});

const listPullRequestCommitsRoute = createRoute({
  method: 'get',
  path: '/v1/projects/{projectId}/pull-requests/{number}/commits',
  tags: ['Pull requests'],
  summary: 'List the commits that a pull request adds, oldest first',
  request: {
    params: z.object({ projectId: z.string().min(1), number: z.coerce.number().int().positive() }),
  },
  responses: {
    200: {
      description: 'The newest 250 commits of the pull request, and how many there are',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(
            z.object({
              commits: z.array(CommitHistoryProjectionSchema),
              total: z.number().int().nonnegative(),
            })
          ),
        },
      },
    },
    404: {
      description: 'Project or pull request not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

// @ts-expect-error - OpenAPI handler return type
pullRequestRoutes.openapi(listPullRequestCommitsRoute, async (c) => {
  const { number, projectId } = c.req.valid('param');
  const { access, db } = await requireProject(c, projectId);
  if (access instanceof Response) return access;
  const pullRequest = await findPullRequestByNumber(db, projectId, number);
  if (!pullRequest)
    return c.json(errorBody('PULL_REQUEST_NOT_FOUND', 'Pull request not found.'), 404);
  // An open pull request follows its branches. A finished one keeps what it was finished with.
  const [source, target] = FINISHED_STATUSES.includes(pullRequest.status as PullRequestStatus)
    ? []
    : await Promise.all([
        findBranchByName(db, projectId, pullRequest.sourceBranch),
        findBranchByName(db, projectId, pullRequest.targetBranch),
      ]);
  const { commits, total } = await listCommitsAhead(
    db,
    projectId,
    source?.headCommitHash ?? pullRequest.sourceCommitHash,
    target?.headCommitHash ?? pullRequest.targetBaseCommitHash,
    250
  );
  const addresses = await listRepositoryObjectAddresses(
    db,
    projectId,
    'commit',
    commits.map(({ id }) => id)
  );
  return c.json(
    {
      success: true as const,
      data: {
        commits: commits.map((commit) => ({
          ...commit,
          address_number: addresses.get(commit.id),
        })),
        total,
      },
    },
    200
  );
});

const listChecksRoute = createRoute({
  method: 'get',
  path: '/v1/projects/{projectId}/pull-requests/{number}/checks',
  tags: ['Pull requests'],
  summary: 'List pull request readiness checks',
  request: {
    params: z.object({ projectId: z.string().min(1), number: z.coerce.number().int().positive() }),
  },
  responses: {
    200: {
      description: 'Readiness checks',
      content: {
        'application/json': { schema: SuccessResponseSchema(z.array(PullRequestCheckSchema)) },
      },
    },
    404: {
      description: 'Project or pull request not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

// @ts-expect-error - OpenAPI handler return type
pullRequestRoutes.openapi(listChecksRoute, async (c) => {
  const { number, projectId } = c.req.valid('param');
  const { access, db } = await requireProject(c, projectId);
  if (access instanceof Response) return access;
  const pullRequest = await findPullRequestByNumber(db, projectId, number);
  if (!pullRequest)
    return c.json(errorBody('PULL_REQUEST_NOT_FOUND', 'Pull request not found.'), 404);
  const checks = await listPullRequestChecks(db, pullRequest.pullRequestId);
  return c.json({ success: true as const, data: checks.map(toApiCheck) }, 200);
});

/**
 * A branch moved, so the merge is prepared again. An answer stays when its change is still the
 * same on both sides, and when it is the answer to a conflict or says that a person looked.
 */
async function keptDecision(
  db: AnyDB,
  earlier: Awaited<ReturnType<typeof getMergeDraft>>,
  merge: { projectId: string; sourceDigest: string; targetDigest: string }
): Promise<StoredMergeDecision | undefined> {
  if (!earlier) return undefined;
  const saved = readMergeDraftDecision(earlier);
  if (!saved?.choices || !Object.keys(saved.choices).length) return undefined;
  const [before, now] = await Promise.all([
    reviewRepositoryYOpsMerge({
      db,
      projectId: merge.projectId,
      sourceDigest: earlier.sourceHash,
      targetDigest: earlier.targetHash,
    }),
    reviewRepositoryYOpsMerge({ db, ...merge }),
  ]);
  const answered = new Map(before.changes.map((change) => [change.id, change]));
  const choices = Object.fromEntries(
    now.changes.flatMap((change) => {
      const choice = saved.choices?.[change.id];
      if (choice === undefined || !(change.conflict || takesAsItIs(change, choice))) return [];
      return isDeepStrictEqual(change, answered.get(change.id)) ? [[change.id, choice]] : [];
    })
  );
  if (!Object.keys(choices).length) return undefined;
  try {
    return await writtenDecision(db, {
      ...merge,
      decisions: {
        choices,
        keepRelationsFromSource: true,
        keepRelationsFromTarget: true,
      },
    });
  } catch (error) {
    // The answers no longer fit together, so a person looks at them again.
    if (error instanceof MergePathError || error instanceof MergeError) return undefined;
    throw error;
  }
}

/**
 * Call this after a commit. Each open pull request whose target branch has a newer commit is tried
 * against it now, and not on the day somebody wants to merge. The branches stay as they are. Nobody
 * waits for this: a pull request that could not be tried here is tried when its page opens.
 */
export function checkOpenPullRequests(c: Context, db: Db, projectId: string) {
  const actor = readerOf(c);
  const tryAll = async () => {
    const pipelineContext = {
      ...(await buildPipelineContext(c, projectId)),
      // The request is over before the checks are.
      abortSignal: undefined,
    };
    const open = await listPullRequestsByProject(db, projectId, [
      'open',
      'checking',
      'ready',
      'blocked',
    ]);
    for (const { number, targetBranch, targetBaseCommitHash } of open) {
      const target = await findBranchByName(db, projectId, targetBranch);
      if (target?.headCommitHash === targetBaseCommitHash) continue;
      await runPullRequestReadiness(db, { projectId, number, actor, pipelineContext }).catch(
        (err) => pinoLogger.warn({ err, projectId, number }, 'pull request not checked')
      );
    }
  };
  void tryAll().catch((err) =>
    pinoLogger.warn({ err, projectId }, 'open pull requests not checked')
  );
}

/** Prepare the deterministic merge for an active PR and record its readiness checks. */
export async function runPullRequestReadiness(
  db: AnyDB,
  input: {
    projectId: string;
    number: number;
    actor: ActorRef;
    pipelineContext: Awaited<ReturnType<typeof buildPipelineContext>>;
  }
) {
  const { projectId, number, actor, pipelineContext } = input;
  return db.transaction(async (tx) => {
    await acquirePullRequestLock(tx, projectId, number);
    let pullRequest = await findPullRequestByNumber(tx, projectId, number);
    if (!pullRequest) throw new MergeError('PULL_REQUEST_NOT_FOUND', 'Pull request not found.');
    if (FINISHED_STATUSES.includes(pullRequest.status as PullRequestStatus)) {
      throw new MergeError(
        'PULL_REQUEST_NOT_ACTIVE',
        'Only active pull requests can rerun readiness checks.'
      );
    }

    const sourceBranch = await findBranchByName(tx, projectId, pullRequest.sourceBranch);
    const targetBranch = await findBranchByName(tx, projectId, pullRequest.targetBranch);
    if (!sourceBranch?.headCommitHash || !targetBranch?.headCommitHash) {
      throw new MergeError(
        'PULL_REQUEST_REVIEW_INPUT_NOT_FOUND',
        'A reviewed branch or branch head no longer exists.'
      );
    }

    const sourceCommit = await loadRepositoryCommit(tx, projectId, sourceBranch.headCommitHash);
    const targetCommit = await loadRepositoryCommit(tx, projectId, targetBranch.headCommitHash);
    if (!sourceCommit || !targetCommit) {
      throw new MergeError(
        'PULL_REQUEST_REVIEW_INPUT_NOT_FOUND',
        'A current branch head commit no longer exists.'
      );
    }

    const previousStatus = pullRequest.status;
    const earlier = pullRequest.mergeDraftId
      ? await getMergeDraft(tx, pullRequest.mergeDraftId)
      : null;
    const sourceFresh = sourceBranch.headCommitHash === pullRequest.sourceCommitHash;
    const targetFresh = targetBranch.headCommitHash === pullRequest.targetBaseCommitHash;
    if (!sourceFresh || !targetFresh) {
      const refreshed = await updatePullRequest(tx, pullRequest.pullRequestId, {
        sourceCommitHash: sourceCommit.hash,
        targetBaseCommitHash: targetCommit.hash,
        status: 'checking',
        mergeDraftId: null,
      });
      if (!refreshed) throw new MergeError('PULL_REQUEST_NOT_FOUND', 'Pull request not found.');
      await addPullRequestActivity(tx, refreshed.pullRequestId, {
        actorId: actor.id,
        type: 'base_updated',
        message: `Refreshed reviewed commits to ${sourceCommit.hash} -> ${targetCommit.hash}.`,
        details: {
          ...actorAudit(actor),
          previous_source_commit_id: pullRequest.sourceCommitHash,
          previous_target_commit_id: pullRequest.targetBaseCommitHash,
          source_commit_id: sourceCommit.hash,
          target_commit_id: targetCommit.hash,
        },
        createdAt: refreshed.updatedAt,
      });
      pullRequest = refreshed;
    } else {
      const checking = await updatePullRequest(tx, pullRequest.pullRequestId, {
        status: 'checking',
      });
      if (!checking) throw new MergeError('PULL_REQUEST_NOT_FOUND', 'Pull request not found.');
      pullRequest = checking;
    }

    try {
      const context = { ...pipelineContext, db: tx as AnyDB };
      const { prepared: freshlyPrepared } = await collectResult(
        runOperation(
          mergePrepareOp,
          {
            project_id: projectId,
            source_hash: pullRequest.sourceCommitHash,
            target_hash: pullRequest.targetBaseCommitHash,
          },
          context
        )
      );

      // Identical branch heads can also belong to a previous PR or a retired standalone draft.
      let draft = pullRequest.mergeDraftId
        ? await getMergeDraft(tx, pullRequest.mergeDraftId)
        : null;
      if (draft && (draft.status !== 'pending' || !matchesReview(pullRequest, draft))) draft = null;

      if (draft) {
        const merge = {
          projectId,
          sourceDigest: pullRequest.sourceCommitHash,
          targetDigest: pullRequest.targetBaseCommitHash,
        };
        const saved = readMergeDraftDecision(draft);
        const outdated = !!saved && (await answersBesideConflicts(tx, merge, saved)).length > 0;
        draft = await updateMergeDraft(tx, draft.draftId, {
          prepared: freshlyPrepared,
          ...(outdated && {
            decision:
              (await keptDecision(tx, draft, merge)) ??
              (await decideRepositoryYOpsMerge({ ...merge, db: tx, choices: {} })),
          }),
        });
      } else {
        draft = await createMergeDraft(tx, {
          projectId,
          sourceHash: pullRequest.sourceCommitHash,
          targetHash: pullRequest.targetBaseCommitHash,
          sourceBranch: pullRequest.sourceBranch,
          targetBranch: pullRequest.targetBranch,
          prepared: freshlyPrepared,
          decision: await keptDecision(tx, earlier, {
            projectId,
            sourceDigest: pullRequest.sourceCommitHash,
            targetDigest: pullRequest.targetBaseCommitHash,
          }),
          message: `Merge PR #${pullRequest.number}: ${pullRequest.title}`,
        });
      }
      if (!draft) throw new Error('Could not create or update the pull request merge draft.');

      const prepared = JSON.parse(draft.preparedJson) as MergeResult;
      const mergeInput = {
        db: tx as AnyDB,
        projectId,
        sourceDigest: pullRequest.sourceCommitHash,
        targetDigest: pullRequest.targetBaseCommitHash,
      };
      const decisions =
        readMergeDraftDecision(draft) ??
        (await decideRepositoryYOpsMerge({ ...mergeInput, choices: {} }));
      const unresolvedConflicts = prepared.conflicts.filter(
        (conflict) => !decisions.conflictResolutions[conflict.path]
      );
      const schemaInspection = await inspectRepositoryYOpsMergeSchema({ ...mergeInput, decisions });
      const schemaValid =
        !schemaInspection.error &&
        !schemaInspection.schema?.unresolved.length &&
        (!schemaInspection.validation ||
          schemaInspection.validation.predicate.outcome === 'passed');
      const nextStatus: PullRequestStatus =
        unresolvedConflicts.length === 0 && schemaValid ? 'ready' : 'blocked';
      const diffSummary = {
        changed_nodes:
          prepared.autoKept.length +
          prepared.conflicts.length +
          prepared.onlyInSource.length +
          prepared.onlyInTarget.length,
        yops_operations: sourceCommit.yops_log_ids.length,
        output_impacts: pullRequest.diffSummary.output_impacts ?? 0,
        source_refs: sourceCommit.sources?.length ?? 0,
      };
      const preparedPullRequest = await updatePullRequest(tx, pullRequest.pullRequestId, {
        status: nextStatus,
        mergeDraftId: draft.draftId,
        diffSummary,
      });
      if (!preparedPullRequest)
        throw new MergeError('PULL_REQUEST_NOT_FOUND', 'Pull request not found.');
      const now = preparedPullRequest.updatedAt;
      const checks = await replacePullRequestChecks(tx, preparedPullRequest.pullRequestId, [
        {
          kind: 'source_commit',
          status: 'passed',
          title: 'Source commit',
          message: `${sourceCommit.hash} is the current head of ${sourceBranch.name}.`,
          startedAt: now,
          completedAt: now,
        },
        {
          kind: 'base_freshness',
          status: 'passed',
          title: 'Target branch freshness',
          message: `${targetCommit.hash} is the current head of ${targetBranch.name}.`,
          startedAt: now,
          completedAt: now,
        },
        {
          kind: 'merge_simulation',
          status: 'passed',
          title: 'Deterministic merge preparation',
          message: `Prepared draft ${draft.draftId} from the reviewed commit snapshots.`,
          startedAt: now,
          completedAt: now,
        },
        {
          kind: 'conflict_resolution',
          status: unresolvedConflicts.length === 0 ? 'passed' : 'blocked',
          title: 'Conflict resolution',
          message:
            unresolvedConflicts.length === 0
              ? 'No unresolved structural conflicts remain.'
              : `${unresolvedConflicts.length} ${unresolvedConflicts.length === 1 ? 'conflict needs' : 'conflicts need'} a decision.`,
          startedAt: now,
          completedAt: now,
        },
        ...(schemaInspection.schema
          ? [
              {
                kind: 'schema_compatibility' as const,
                status:
                  schemaInspection.schema.unresolved.length || schemaInspection.error
                    ? ('blocked' as const)
                    : ('passed' as const),
                title: 'Schema three-way merge',
                message:
                  schemaInspection.error ??
                  (schemaInspection.schema.unresolved.length
                    ? `${schemaInspection.schema.unresolved.length} Schema conflicts require a decision in this merge workspace.`
                    : `Combined Schema ${schemaInspection.schema.schemaHash}; independent branch definitions are preserved.`),
                startedAt: now,
                completedAt: now,
              },
              {
                kind: 'review_requirement' as const,
                status: schemaInspection.validation
                  ? schemaValid
                    ? ('passed' as const)
                    : ('blocked' as const)
                  : ('warning' as const),
                title: 'Merged content against merged Schema',
                message:
                  schemaInspection.validation?.predicate.outcome === 'failed'
                    ? [
                        ...schemaInspection.validation.predicate.errors,
                        ...schemaInspection.validation.predicate.gaps,
                      ]
                        .map((issue) => `${issue.path}: ${issue.message}`)
                        .join('; ')
                    : schemaInspection.validation
                      ? 'The exact merged content passes the combined Schema.'
                      : 'Awaiting content conflict decisions; execution will validate the decided result.',
                startedAt: now,
                completedAt: now,
              },
            ]
          : []),
      ]);
      await recordPullRequestCheckRun(tx, preparedPullRequest, actor.id, checks);
      await addPullRequestActivity(tx, preparedPullRequest.pullRequestId, {
        actorId: actor.id,
        type: 'checks_reran',
        message: `Deterministic merge readiness prepared in draft ${draft.draftId}.`,
        details: {
          ...actorAudit(actor),
          source_commit_id: preparedPullRequest.sourceCommitHash,
          target_commit_id: preparedPullRequest.targetBaseCommitHash,
          merge_draft_id: draft.draftId,
          decision_revision: draft.decisionRevision,
          outcome: preparedPullRequest.status,
        },
        createdAt: now,
      });
      if (previousStatus !== preparedPullRequest.status) {
        await addPullRequestActivity(tx, preparedPullRequest.pullRequestId, {
          actorId: actor.id,
          type: 'status_changed',
          message: `Pull request moved from ${previousStatus} to ${preparedPullRequest.status}.`,
          details: {
            ...actorAudit(actor),
            previous_status: previousStatus,
            status: preparedPullRequest.status,
          },
          createdAt: now,
        });
      }
      return preparedPullRequest;
    } catch (error) {
      const failed = await updatePullRequest(tx, pullRequest.pullRequestId, {
        status: 'blocked',
        mergeDraftId: null,
      });
      if (!failed) throw new MergeError('PULL_REQUEST_NOT_FOUND', 'Pull request not found.');
      const now = failed.updatedAt;
      const failureMessage =
        error instanceof MergePathError ||
        error instanceof MergeError ||
        error instanceof RepositorySchemaMergeError
          ? error.message
          : 'Deterministic merge preparation failed unexpectedly.';
      const requiredAction =
        error instanceof MergeError && error.code === 'SCHEMA_MIGRATION_REQUIRED'
          ? {
              kind: 'schema_migration' as const,
              branch:
                error.details?.missing_side === 'source'
                  ? pullRequest.sourceBranch
                  : pullRequest.targetBranch,
            }
          : null;
      const checks = await replacePullRequestChecks(tx, failed.pullRequestId, [
        {
          kind: 'source_commit',
          status: 'passed',
          title: 'Source commit',
          message: `${sourceCommit.hash} is the current head of ${sourceBranch.name}.`,
          startedAt: now,
          completedAt: now,
        },
        {
          kind: 'base_freshness',
          status: 'passed',
          title: 'Target branch freshness',
          message: `${targetCommit.hash} is the current head of ${targetBranch.name}.`,
          startedAt: now,
          completedAt: now,
        },
        {
          kind: 'merge_simulation',
          status: 'failed',
          title: 'Deterministic merge preparation',
          message: failureMessage,
          startedAt: now,
          completedAt: now,
        },
        ...(/Schema/i.test(failureMessage)
          ? [
              {
                kind: 'schema_compatibility' as const,
                status: 'blocked' as const,
                title: requiredAction ? 'Schema migration required' : 'Schema three-way merge',
                message: failureMessage,
                startedAt: now,
                completedAt: now,
              },
            ]
          : []),
      ]);
      await recordPullRequestCheckRun(tx, failed, actor.id, checks);
      await addPullRequestActivity(tx, failed.pullRequestId, {
        actorId: actor.id,
        type: 'checks_reran',
        message: 'Deterministic merge readiness failed and the PR was returned to blocked.',
        details: {
          ...actorAudit(actor),
          source_commit_id: failed.sourceCommitHash,
          target_commit_id: failed.targetBaseCommitHash,
          outcome: 'blocked',
          error: failureMessage,
          ...(requiredAction ? { required_action: requiredAction } : {}),
        },
        createdAt: now,
      });
      if (previousStatus !== failed.status) {
        await addPullRequestActivity(tx, failed.pullRequestId, {
          actorId: actor.id,
          type: 'status_changed',
          message: `Pull request moved from ${previousStatus} to blocked.`,
          details: {
            ...actorAudit(actor),
            previous_status: previousStatus,
            status: 'blocked',
          },
          createdAt: now,
        });
      }
      return failed;
    }
  });
}

const MergeReviewSlotSchema = z.object({
  key: z.string(),
  base: z.unknown().optional(),
  source: z.unknown().optional(),
  target: z.unknown().optional(),
  merged: z.unknown().optional(),
  conflict: z.boolean(),
});

const RelationEndpointSchema = z.object({
  path: z.string(),
  project_id: z.string().nullable(),
  status: z.enum(['local', 'verified', 'unverified']),
});

// External references name a project and path, not a revision. Their live status is
// scoped to this reader and never enters a cached plan, Effect or replay.
async function reviewRelations(
  c: Parameters<typeof assertProjectAccess>[0],
  db: AnyDB,
  projectId: string,
  prepared: MergeResult,
  decisions?: MergeDecision
) {
  const snapshots = new Map<string, ReadonlySet<string> | null>();
  async function endpoint(path: string, project?: string) {
    if (!project || project === projectId)
      return { path, project_id: null, status: 'local' as const };
    // Bound cross-repository reads even for commits containing many distinct links.
    if (!snapshots.has(project) && snapshots.size < 32) {
      snapshots.set(project, null);
      try {
        const access = await assertProjectAccess(c, db, project, 'project:read');
        if (!(access instanceof Response)) {
          const branch = await findBranchByName(db, project, 'main');
          const head =
            branch?.headCommitHash &&
            (await getRepositorySemanticCommit(db, branch.headCommitHash, project));
          if (head)
            snapshots.set(project, uniqueMergePaths(head.semanticContent, 'external reference'));
        }
      } catch {
        // Unavailable or ambiguous content is indistinguishable from a private reference.
      }
    }
    return {
      path,
      project_id: project,
      status: snapshots.get(project)?.has(path) ? ('verified' as const) : ('unverified' as const),
    };
  }
  const result = [];
  const shared = new Set(prepared.relationsInBoth);
  const source = new Set(prepared.relationsOnlyInSource);
  for (const relation of mergeRelations(prepared, decisions)) {
    result.push({
      origin: shared.has(relation)
        ? ('both' as const)
        : source.has(relation)
          ? ('source' as const)
          : ('target' as const),
      type: relation.type,
      from: await endpoint(relation.from, relation.from_project),
      to: await endpoint(relation.to, relation.to_project),
    });
  }
  return result;
}

const MergeReviewSchema = z.object({
  schema_merge: z
    .object({
      schema_hash: z.string(),
      root_key: z.string(),
      conflicts: z.array(
        z.object({
          path: z.string(),
          base: z.unknown().optional(),
          source: z.unknown().optional(),
          target: z.unknown().optional(),
        })
      ),
      unresolved: z.array(z.string()),
      definition_error: z.string().nullable(),
      before: z.unknown().nullable(),
      after: z.unknown().nullable(),
      issues: z.array(
        z.object({
          path: z.string(),
          message: z.string(),
          names: z.array(z.string()).openapi({
            description: 'The place in names, such as the date of a day and not its position.',
          }),
          changes: z.array(z.string()).openapi({
            description: 'Ids of the changes on both branches that the rule reads.',
          }),
          rule_from: z.enum(['source', 'target']).optional().openapi({
            description: 'The branch whose schema brought the rule, when only one has it.',
          }),
        })
      ),
      changes: z.array(
        z.object({
          kind: z.enum(['ADD', 'CHANGE', 'REMOVE']),
          path: z.string(),
          summary: z.string(),
        })
      ),
    })
    .optional(),
  draft_id: z.string(),
  decision_revision: z.number().int(),
  decisions: z.unknown().nullable(),
  choices: z.record(z.string(), z.unknown()).nullable().openapi({
    description: 'The saved choices, or null when the decision was made per section.',
  }),
  changes: z.array(MergeChangeSchema),
  moves: z.array(z.object({ from: z.string(), to: z.string() })).openapi({
    description: 'What the source branch moved or renamed since the branches parted.',
  }),
  source_commit_id: z.string(),
  target_commit_id: z.string(),
  merge_base_commit_id: z.string().nullable(),
  relations: z.array(
    z.object({
      origin: z.enum(['source', 'target', 'both']),
      type: z.string(),
      from: RelationEndpointSchema,
      to: RelationEndpointSchema,
    })
  ),
  nodes: z.array(
    z.object({
      path: z.string(),
      status: z.enum(['conflict', 'auto', 'source_only', 'target_only']),
      presence: z.object({ base: z.boolean(), source: z.boolean(), target: z.boolean() }),
      slots: z.array(MergeReviewSlotSchema),
      item_fields: z.record(z.string(), z.string()).optional().openapi({
        description: 'The field that names the items of a list, by the JSON pointer of that list.',
      }),
    })
  ),
});

const reviewParams = z.object({
  projectId: z.string().min(1),
  number: z.coerce.number().int().positive(),
});

/** A choice per change is written as the decision that a merge commit stores. */
async function writtenDecision(
  db: AnyDB,
  input: {
    projectId: string;
    sourceDigest: string;
    targetDigest: string;
    decisions: MergeDecisionRequest;
  }
): Promise<StoredMergeDecision> {
  const written = await writeDecision(db, input);
  const { decisions: _, ...merge } = input;
  const places = await answersBesideConflicts(db, merge, written);
  if (places.length)
    throw new MergeError(
      'INVALID_MERGE_CHOICE',
      `Only a conflict takes an answer. These changes go in as they are, or their author changes them with a new commit: ${places.join(', ')}.`,
      { places }
    );
  return written;
}

async function writeDecision(
  db: AnyDB,
  input: Parameters<typeof writtenDecision>[1]
): Promise<StoredMergeDecision> {
  const { decisions, ...merge } = input;
  if (!('choices' in decisions)) {
    // Sections that merge without a clash need no decision, so fill them in.
    const clean = await decideRepositoryYOpsMerge({ ...merge, db, choices: {} });
    return {
      ...decisions,
      conflictResolutions: { ...clean.conflictResolutions, ...decisions.conflictResolutions },
    } as StoredMergeDecision;
  }
  const { choices, schemaResolution, keepRelationsFromSource, keepRelationsFromTarget } = decisions;
  const written = await decideRepositoryYOpsMerge({
    ...merge,
    db,
    choices,
    relations: { keepRelationsFromSource, keepRelationsFromTarget },
  }).catch(mapMergeServiceError);
  return {
    ...written,
    choices,
    ...(schemaResolution && { schemaResolution }),
  };
}

const saveReviewRoute = createRoute({
  method: 'patch',
  path: '/v1/projects/{projectId}/pull-requests/{number}/merge-review',
  tags: ['Pull requests'],
  summary: 'Save conflict choices for the current pull request review',
  request: {
    params: reviewParams,
    body: {
      required: true,
      content: {
        'application/json': {
          schema: z
            .object({
              draft_id: z.string().min(1),
              expected_decision_revision: z.number().int().nonnegative(),
              decisions: MergeDecisionRequestSchema,
            })
            .strict(),
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Saved decision revision',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(z.object({ decision_revision: z.number().int() })),
        },
      },
    },
    403: {
      description: 'Project access denied',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Pull request not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    409: {
      description: 'Review or decision changed',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

pullRequestRoutes.openapi(saveReviewRoute, async (c) => {
  const { number, projectId } = c.req.valid('param');
  const { draft_id, expected_decision_revision, decisions } = c.req.valid('json');
  const { access, db } = await requireProject(c, projectId);
  if (access instanceof Response) return access;
  const result = await db.transaction(async (tx) => {
    await acquirePullRequestLock(tx, projectId, number);
    const pr = await findPullRequestByNumber(tx, projectId, number);
    if (!pr) return 'missing';
    if (!ACTIVE_STATUSES.includes(pr.status as PullRequestStatus) || pr.mergeDraftId !== draft_id)
      return 'stale';
    const draft = await getMergeDraft(tx, draft_id);
    if (!draft || draft.status !== 'pending' || !matchesReview(pr, draft)) return 'stale';
    const source = await findBranchByName(tx, projectId, pr.sourceBranch);
    const target = await findBranchByName(tx, projectId, pr.targetBranch);
    if (source?.headCommitHash !== draft.sourceHash || target?.headCommitHash !== draft.targetHash)
      return 'stale';
    if (draft.decisionRevision !== expected_decision_revision) return 'conflict';
    // Autosave uses the pinned server plan. Only finalization needs to walk ancestry again.
    const sourceCommit = await getRepositoryMergeCommit(tx, draft.sourceHash, projectId);
    const targetCommit = await getRepositoryMergeCommit(tx, draft.targetHash, projectId);
    if (!sourceCommit || !targetCommit) return 'stale';
    let decision: StoredMergeDecision;
    try {
      decision = await writtenDecision(tx, {
        projectId,
        sourceDigest: draft.sourceHash,
        targetDigest: draft.targetHash,
        decisions,
      });
      validateMergePaths(
        JSON.parse(draft.preparedJson) as MergeResult,
        uniqueMergePaths(sourceCommit.semanticContent, 'source'),
        uniqueMergePaths(targetCommit.semanticContent, 'target'),
        decision,
        projectId
      );
    } catch (error) {
      if (error instanceof MergePathError || error instanceof MergeError) return error;
      throw error;
    }
    const saved = await updateMergeDraft(tx, draft_id, {
      decision,
      expectedDecisionRevision: expected_decision_revision,
    });
    return saved?.decisionRevision ?? 'conflict';
  });
  if (result instanceof MergePathError) return c.json(mergePathErrorBody(result), 409);
  if (result instanceof MergeError)
    return c.json(errorBody(result.code, result.message, result.details), 409);
  if (result === 'missing')
    return c.json(errorBody('PULL_REQUEST_NOT_FOUND', 'Pull request not found.'), 404);
  if (result === 'stale')
    return c.json(
      errorBody('PULL_REQUEST_MERGE_NOT_PREPARED', 'This review changed. Rerun readiness.'),
      409
    );
  if (result === 'conflict')
    return c.json(
      errorBody(
        'DECISION_REVISION_CONFLICT',
        'The merge decisions changed elsewhere. Reload the review before saving.'
      ),
      409
    );
  return c.json({ success: true as const, data: { decision_revision: result } }, 200);
});

const mergeReviewRoute = createRoute({
  method: 'get',
  path: '/v1/projects/{projectId}/pull-requests/{number}/merge-review',
  tags: ['Pull requests'],
  summary: 'Explain the prepared merge per node, including every conflicting slot',
  request: {
    params: reviewParams,
  },
  responses: {
    200: {
      description: 'Per-node merge review for the prepared draft',
      content: { 'application/json': { schema: SuccessResponseSchema(MergeReviewSchema) } },
    },
    403: {
      description: 'Project access denied',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Project, pull request, or commit not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    409: {
      description: 'Readiness has not prepared a merge draft yet',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

// @ts-expect-error - OpenAPI handler return type
pullRequestRoutes.openapi(mergeReviewRoute, async (c) => {
  const { number, projectId } = c.req.valid('param');
  const { access, db } = await requireProject(c, projectId);
  if (access instanceof Response) return access;
  const pullRequest = await findPullRequestByNumber(db, projectId, number);
  if (!pullRequest)
    return c.json(errorBody('PULL_REQUEST_NOT_FOUND', 'Pull request not found.'), 404);
  const [sourceBranch, targetBranch] = await Promise.all([
    findBranchByName(db, projectId, pullRequest.sourceBranch),
    findBranchByName(db, projectId, pullRequest.targetBranch),
  ]);
  if (
    ACTIVE_STATUSES.includes(pullRequest.status as PullRequestStatus) &&
    (sourceBranch?.headCommitHash !== pullRequest.sourceCommitHash ||
      targetBranch?.headCommitHash !== pullRequest.targetBaseCommitHash)
  )
    return c.json(
      errorBody('PULL_REQUEST_HEAD_CHANGED', 'A reviewed branch head changed. Rerun readiness.'),
      409
    );
  const draft = pullRequest.mergeDraftId ? await getMergeDraft(db, pullRequest.mergeDraftId) : null;
  if (!draft || !matchesReview(pullRequest, draft)) {
    return c.json(
      errorBody('PULL_REQUEST_MERGE_NOT_PREPARED', 'Run readiness to prepare this merge.'),
      409
    );
  }
  try {
    const { choices = null, ...decisions } = readMergeDraftDecision(draft) ?? {};
    const saved = Object.keys(decisions).length ? (decisions as MergeWorkspaceDecision) : null;
    const review = await reviewRepositoryYOpsMerge({
      db,
      projectId,
      sourceDigest: pullRequest.sourceCommitHash,
      targetDigest: pullRequest.targetBaseCommitHash,
      decisions: saved ?? undefined,
    });
    const inspection = await inspectRepositoryYOpsMergeSchema({
      db,
      projectId,
      sourceDigest: pullRequest.sourceCommitHash,
      targetDigest: pullRequest.targetBaseCommitHash,
      decisions: saved ?? undefined,
    });
    return c.json(
      {
        success: true as const,
        data: {
          draft_id: draft.draftId,
          decision_revision: draft.decisionRevision,
          decisions: saved,
          choices,
          changes: review.changes,
          moves: review.moves,
          source_commit_id: pullRequest.sourceCommitHash,
          target_commit_id: pullRequest.targetBaseCommitHash,
          merge_base_commit_id: review.mergeBaseDigest,
          nodes: review.nodes,
          relations: await reviewRelations(c, db, projectId, review.prepared, saved ?? undefined),
          ...(review.schemaMerge
            ? {
                schema_merge: {
                  schema_hash: review.schemaMerge.schemaHash,
                  root_key: review.schemaMerge.rootKey,
                  changes: review.schemaMerge.changes,
                  conflicts: review.schemaMerge.conflicts,
                  unresolved: review.schemaMerge.unresolved,
                  definition_error: inspection.error,
                  before: inspection.before,
                  after: inspection.after,
                  issues: inspection.issues,
                },
              }
            : {}),
        },
      },
      200
    );
  } catch (error) {
    if (error instanceof MergePathError) return c.json(mergePathErrorBody(error), 409);
    if (error instanceof RepositoryMergeInvalidError)
      return c.json(errorBody(error.code, error.message), 409);
    if (error instanceof RepositoryMergeCommitNotFoundError) {
      return c.json(errorBody('PULL_REQUEST_COMMIT_NOT_FOUND', error.message), 404);
    }
    if (error instanceof RepositorySchemaMigrationRequiredError)
      return c.json(
        errorBody('SCHEMA_MIGRATION_REQUIRED', error.message, {
          branch:
            error.missingSide === 'source' ? pullRequest.sourceBranch : pullRequest.targetBranch,
          source_commit_id: pullRequest.sourceCommitHash,
          target_commit_id: pullRequest.targetBaseCommitHash,
        }),
        409
      );
    if (error instanceof RepositorySchemaEvidenceError)
      return c.json(errorBody('SCHEMA_EVIDENCE_INVALID', error.message), 409);
    if (error instanceof RepositorySchemaMergeError)
      return c.json(errorBody('INVALID_REQUEST', error.message), 409);
    throw error;
  }
});

const rerunChecksRoute = createRoute({
  method: 'post',
  path: '/v1/projects/{projectId}/pull-requests/{number}/checks/rerun',
  tags: ['Pull requests'],
  summary: 'Rerun pull request readiness checks',
  request: {
    params: z.object({ projectId: z.string().min(1), number: z.coerce.number().int().positive() }),
  },
  responses: {
    200: {
      description: 'Pull request readiness rerun',
      content: { 'application/json': { schema: SuccessResponseSchema(PullRequestDetailSchema) } },
    },
    404: {
      description: 'Project, pull request, branch, or commit not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    403: {
      description: 'Credential lacks readiness verification authority',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    409: {
      description: 'Pull request is no longer active',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    500: {
      description: 'Readiness could not be recorded',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

pullRequestRoutes.openapi(rerunChecksRoute, async (c) => {
  const { number, projectId } = c.req.valid('param');
  const { access, db } = await requireProject(c, projectId);
  if (access instanceof Response) return access;
  const pipelineContext = await buildPipelineContext(c, projectId);

  try {
    const readinessAuthority = await resolveCompatibilityTransitionAuthority({
      db,
      apiKey: transitionApiKey(c),
      projectId,
      scopes: ['transition:verify'],
    });
    const updated = await runPullRequestReadiness(db, {
      projectId,
      number,
      actor: readinessAuthority.principal.actor,
      pipelineContext,
    });

    return c.json(
      { success: true as const, data: await toApiDetail(db, updated, readerOf(c)) },
      200
    );
  } catch (error) {
    if (
      error instanceof TransitionScopeDeniedError ||
      error instanceof TransitionProjectScopeDeniedError
    ) {
      return c.json(errorBody(error.code, error.message), 403);
    }
    if (error instanceof MergeError) {
      if (
        error.code === 'PULL_REQUEST_NOT_FOUND' ||
        error.code === 'PULL_REQUEST_REVIEW_INPUT_NOT_FOUND'
      ) {
        return c.json(errorBody(error.code, error.message), 404);
      }
      if (error.code === 'PULL_REQUEST_NOT_ACTIVE') {
        return c.json(errorBody(error.code, error.message), 409);
      }
    }
    return c.json(
      errorBody(
        'PULL_REQUEST_READINESS_FAILED',
        error instanceof Error ? error.message : 'Pull request readiness could not be recorded.'
      ),
      500
    );
  }
});

const closePullRequestRoute = createRoute({
  method: 'post',
  path: '/v1/projects/{projectId}/pull-requests/{number}/close',
  tags: ['Pull requests'],
  summary: 'Close a project pull request without merging',
  request: {
    params: z.object({ projectId: z.string().min(1), number: z.coerce.number().int().positive() }),
  },
  responses: {
    200: {
      description: 'Pull request closed',
      content: { 'application/json': { schema: SuccessResponseSchema(PullRequestSchema) } },
    },
    404: {
      description: 'Project or pull request not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    409: {
      description: 'Pull request is already finished',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

// @ts-expect-error OpenAPI cannot narrow the transaction error response union.
pullRequestRoutes.openapi(closePullRequestRoute, async (c) => {
  const { number, projectId } = c.req.valid('param');
  const { access, db } = await requireProject(c, projectId);
  if (access instanceof Response) return access;
  const actor = readerOf(c);
  try {
    const closed = await db.transaction(async (tx) => {
      await acquirePullRequestLock(tx, projectId, number);
      const pullRequest = await findPullRequestByNumber(tx, projectId, number);
      if (!pullRequest) throw new MergeError('PULL_REQUEST_NOT_FOUND', 'Pull request not found.');
      if (FINISHED_STATUSES.includes(pullRequest.status as PullRequestStatus)) {
        throw new MergeError(
          'PULL_REQUEST_ALREADY_CLOSED',
          'Only active pull requests can be closed without merging.'
        );
      }
      const closedAt = new Date();
      const updated = await updatePullRequest(tx, pullRequest.pullRequestId, {
        status: 'closed',
        closedAt,
      });
      if (!updated) throw new MergeError('PULL_REQUEST_NOT_FOUND', 'Pull request not found.');
      await addPullRequestActivity(tx, updated.pullRequestId, {
        actorId: actor.id,
        type: 'closed',
        message: 'Pull request closed without merging.',
        details: actorAudit(actor),
        createdAt: closedAt,
      });
      return updated;
    });
    return c.json({ success: true as const, data: toApiPullRequest(closed) }, 200);
  } catch (error) {
    if (error instanceof MergeError) {
      if (error.code === 'PULL_REQUEST_NOT_FOUND') {
        return c.json(errorBody(error.code, error.message), 404);
      }
      if (error.code === 'PULL_REQUEST_ALREADY_CLOSED') {
        return c.json(errorBody(error.code, error.message), 409);
      }
    }
    throw error;
  }
});

const PullRequestNumberSchema = z.object({
  projectId: z.string().min(1),
  number: z.coerce.number().int().positive(),
});

/** People and the apps they connected. What an app writes is marked, so nobody mistakes it for a wish. */
async function requireCommenter(c: Context, projectId: string) {
  const db = await getDB();
  const access = await assertProjectEditAndRead(c, db, projectId);
  if (access instanceof Response) return access;
  const actor = readerOf(c);
  return requestAuthor(c) || actor.kind === 'human'
    ? { db, actor }
    : c.json(
        errorBody(
          'FORBIDDEN',
          'Only a person, or an app that a person connected, can comment on a pull request.'
        ),
        403
      );
}

const commentResponses = {
  403: {
    description: 'Only people who can edit the project comment, and the apps they connected',
    content: { 'application/json': { schema: ErrorResponseSchema } },
  },
  404: {
    description: 'Project, pull request, change or comment not found',
    content: { 'application/json': { schema: ErrorResponseSchema } },
  },
};

const commentRoute = createRoute({
  method: 'post',
  path: '/v1/projects/{projectId}/pull-requests/{number}/comments',
  tags: ['Pull requests'],
  summary: 'Comment on a pull request or on one of its changes',
  request: {
    params: PullRequestNumberSchema,
    body: {
      content: {
        'application/json': {
          schema: z.strictObject({
            body: z.string().trim().min(1).max(10_000),
            /** The id of a change in the merge review. Leave it out for the whole pull request. */
            change_id: z.string().min(1).max(8192).optional(),
          }),
        },
      },
    },
  },
  responses: {
    201: {
      description: 'The pull request with its comments',
      content: { 'application/json': { schema: SuccessResponseSchema(PullRequestDetailSchema) } },
    },
    ...commentResponses,
  },
});

pullRequestRoutes.openapi(commentRoute, async (c) => {
  const { number, projectId } = c.req.valid('param');
  const { body, change_id: changeId } = c.req.valid('json');
  const access = await requireCommenter(c, projectId);
  if (access instanceof Response) return access;
  const { db, actor } = access;
  const pullRequest = await findPullRequestByNumber(db, projectId, number);
  if (!pullRequest)
    return c.json(errorBody('PULL_REQUEST_NOT_FOUND', 'Pull request not found.'), 404);
  let about: PullRequestComment['about'] = null;
  if (changeId) {
    const { changes } = await reviewRepositoryYOpsMerge({
      db,
      projectId,
      sourceDigest: pullRequest.sourceCommitHash,
      targetDigest: pullRequest.targetBaseCommitHash,
    });
    const change = changes.find(({ id }) => id === changeId);
    if (!change)
      return c.json(errorBody('NOT_FOUND', 'This pull request no longer has that change.'), 404);
    const { node, path, source: value } = change;
    const single =
      value === null || ['string', 'number', 'boolean'].includes(typeof value)
        ? { value: value as string | number | boolean | null }
        : {};
    about = { change_id: changeId, node, path, ...single, commit: pullRequest.sourceCommitHash };
  }
  const updated = await db.transaction(async (tx) => {
    await addPullRequestActivity(tx, pullRequest.pullRequestId, {
      actorId: actor.id,
      type: 'commented',
      message: body,
      details: { ...actorAudit(actor), ...(about && { about }) },
    });
    return updatePullRequest(tx, pullRequest.pullRequestId, {});
  });
  const data = await toApiDetail(db, updated ?? pullRequest, actor);
  return c.json({ success: true as const, data }, 201);
});

const resolveCommentRoute = createRoute({
  method: 'post',
  path: '/v1/projects/{projectId}/pull-requests/{number}/comments/{commentId}/resolution',
  tags: ['Pull requests'],
  summary: 'Resolve a comment, or open it again',
  request: {
    params: PullRequestNumberSchema.extend({ commentId: z.string().min(1).max(200) }),
    body: {
      content: { 'application/json': { schema: z.strictObject({ resolved: z.boolean() }) } },
    },
  },
  responses: {
    200: {
      description: 'The pull request with its comments',
      content: { 'application/json': { schema: SuccessResponseSchema(PullRequestDetailSchema) } },
    },
    ...commentResponses,
  },
});

pullRequestRoutes.openapi(resolveCommentRoute, async (c) => {
  const { number, projectId, commentId } = c.req.valid('param');
  const { resolved } = c.req.valid('json');
  const access = await requireCommenter(c, projectId);
  if (access instanceof Response) return access;
  const { db, actor } = access;
  const pullRequest = await findPullRequestByNumber(db, projectId, number);
  if (!pullRequest)
    return c.json(errorBody('PULL_REQUEST_NOT_FOUND', 'Pull request not found.'), 404);
  const known = await db.transaction(async (tx) => {
    // Two people who press it at the same time leave one entry.
    await acquirePullRequestLock(tx, projectId, number);
    const activity = await listPullRequestActivity(tx, pullRequest.pullRequestId);
    const comment = pullRequestComments(pullRequest, activity).find(({ id }) => id === commentId);
    if (comment && !!comment.resolved !== resolved)
      await addPullRequestActivity(tx, pullRequest.pullRequestId, {
        actorId: actor.id,
        type: resolved ? 'comment_resolved' : 'comment_reopened',
        message: '',
        details: { ...actorAudit(actor), comment_id: commentId },
      });
    return !!comment;
  });
  if (!known) return c.json(errorBody('NOT_FOUND', 'Comment not found.'), 404);
  return c.json({ success: true as const, data: await toApiDetail(db, pullRequest, actor) }, 200);
});

const branchCommentsRoute = createRoute({
  method: 'get',
  path: '/v1/projects/{projectId}/pull-request-comments',
  tags: ['Pull requests'],
  summary: 'Read the open comments on the open pull requests of a branch',
  request: {
    params: z.object({ projectId: z.string().min(1) }),
    query: z.object({ branch: z.string().min(1).max(200) }),
  },
  responses: {
    200: {
      description: 'Open comments, oldest first',
      content: { 'application/json': { schema: SuccessResponseSchema(BranchCommentsSchema) } },
    },
    404: commentResponses[404],
  },
});

// @ts-expect-error - OpenAPI handler return type
pullRequestRoutes.openapi(branchCommentsRoute, async (c) => {
  const { projectId } = c.req.valid('param');
  const { access, db } = await requireProject(c, projectId);
  if (access instanceof Response) return access;
  const comments = await openBranchComments(db, projectId, c.req.valid('query').branch);
  c.header('Cache-Control', 'private, no-store');
  return c.json({ success: true as const, data: { comments } }, 200);
});

/** Who asks for a change of a pull request. A machine needs the right to propose. */
async function proposingActor(c: Context, db: AnyDB, projectId: string) {
  const authority = await resolveCompatibilityTransitionAuthority({
    db,
    apiKey: transitionApiKey(c),
    projectId,
    scopes: ['transition:propose'],
  });
  return authority.principal.actor;
}

function isScopeDenied(error: unknown) {
  return (
    error instanceof TransitionScopeDeniedError ||
    error instanceof TransitionProjectScopeDeniedError
  );
}

const editPullRequestRoute = createRoute({
  method: 'patch',
  path: '/v1/projects/{projectId}/pull-requests/{number}',
  tags: ['Pull requests'],
  summary: 'Change the title or description of a pull request',
  request: {
    params: PullRequestNumberSchema,
    body: {
      content: {
        'application/json': {
          schema: z
            .strictObject({
              title: z.string().trim().min(1).max(300).optional(),
              description: z.string().optional(),
            })
            .refine((body) => body.title !== undefined || body.description !== undefined, {
              message: 'Send a title or a description.',
            }),
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Pull request changed',
      content: { 'application/json': { schema: SuccessResponseSchema(PullRequestDetailSchema) } },
    },
    403: {
      description: 'Credential lacks pull request proposal authority',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Project or pull request not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

pullRequestRoutes.openapi(editPullRequestRoute, async (c) => {
  const { number, projectId } = c.req.valid('param');
  const body = c.req.valid('json');
  const { access, db } = await requireProject(c, projectId);
  if (access instanceof Response) return access;
  try {
    const actor = await proposingActor(c, db, projectId);
    const updated = await db.transaction(async (tx) => {
      await acquirePullRequestLock(tx, projectId, number);
      const before = await findPullRequestByNumber(tx, projectId, number);
      if (!before) return null;
      const title = body.title ?? before.title;
      const description = body.description ?? before.description;
      const retitled = title !== before.title;
      const described = description !== before.description;
      if (!retitled && !described) return before;
      const after = await updatePullRequest(tx, before.pullRequestId, { title, description });
      if (!after) return null;
      const createdAt = after.updatedAt;
      if (retitled)
        await addPullRequestActivity(tx, after.pullRequestId, {
          actorId: actor.id,
          type: 'title_updated',
          message: `Title changed from "${before.title}" to "${title}".`,
          details: { ...actorAudit(actor), previous_title: before.title, title },
          createdAt,
        });
      if (described)
        await addPullRequestActivity(tx, after.pullRequestId, {
          actorId: actor.id,
          type: 'description_updated',
          message: '',
          details: { ...actorAudit(actor), previous_description: before.description },
          createdAt,
        });
      return after;
    });
    if (!updated)
      return c.json(errorBody('PULL_REQUEST_NOT_FOUND', 'Pull request not found.'), 404);
    return c.json(
      { success: true as const, data: await toApiDetail(db, updated, readerOf(c)) },
      200
    );
  } catch (error) {
    if (isScopeDenied(error)) {
      const { code, message } = error as TransitionScopeDeniedError;
      return c.json(errorBody(code, message), 403);
    }
    throw error;
  }
});

const reopenPullRequestRoute = createRoute({
  method: 'post',
  path: '/v1/projects/{projectId}/pull-requests/{number}/reopen',
  tags: ['Pull requests'],
  summary: 'Reopen a pull request that was closed without merging',
  request: { params: PullRequestNumberSchema },
  responses: {
    200: {
      description: 'Pull request open again, with new checks',
      content: { 'application/json': { schema: SuccessResponseSchema(PullRequestDetailSchema) } },
    },
    403: {
      description: 'Credential lacks pull request proposal authority',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Project or pull request not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    409: {
      description: 'It is not closed, a branch is gone, or another one is open for these branches',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

pullRequestRoutes.openapi(reopenPullRequestRoute, async (c) => {
  const { number, projectId } = c.req.valid('param');
  const { access, db } = await requireProject(c, projectId);
  if (access instanceof Response) return access;
  try {
    const actor = await proposingActor(c, db, projectId);
    const reopened = await db.transaction(async (tx) => {
      await acquirePullRequestLock(tx, projectId, number);
      const closed = await findPullRequestByNumber(tx, projectId, number);
      if (!closed) throw new MergeError('PULL_REQUEST_NOT_FOUND', 'Pull request not found.');
      if (closed.status !== 'closed')
        throw new MergeError(
          'PULL_REQUEST_NOT_CLOSED',
          closed.status === 'merged'
            ? 'A merged pull request cannot be reopened. Open a new one.'
            : 'This pull request is already open.'
        );
      for (const branch of [closed.sourceBranch, closed.targetBranch])
        if (!(await findBranchByName(tx, projectId, branch)))
          throw new MergeError(
            'PULL_REQUEST_BRANCH_NOT_FOUND',
            `The branch "${branch}" no longer exists.`
          );
      const other = await findActivePullRequestByBranches(
        tx,
        projectId,
        closed.sourceBranch,
        closed.targetBranch
      );
      if (other)
        throw new MergeError(
          'PULL_REQUEST_ALREADY_EXISTS',
          `Pull request #${other.number} is already open for these branches.`
        );
      const open = await updatePullRequest(tx, closed.pullRequestId, {
        status: 'open',
        closedAt: null,
      });
      if (!open) throw new MergeError('PULL_REQUEST_NOT_FOUND', 'Pull request not found.');
      await addPullRequestActivity(tx, open.pullRequestId, {
        actorId: actor.id,
        type: 'reopened',
        message: 'Pull request reopened.',
        details: actorAudit(actor),
        createdAt: open.updatedAt,
      });
      return open;
    });
    let checked = reopened;
    try {
      const verifier = await resolveCompatibilityTransitionAuthority({
        db,
        apiKey: transitionApiKey(c),
        projectId,
        scopes: ['transition:verify'],
      });
      checked = await runPullRequestReadiness(db, {
        projectId,
        number,
        actor: verifier.principal.actor,
        pipelineContext: await buildPipelineContext(c, projectId),
      });
    } catch {
      // It is open either way. The checks can be run again from its page.
    }
    return c.json(
      { success: true as const, data: await toApiDetail(db, checked, readerOf(c)) },
      200
    );
  } catch (error) {
    if (isScopeDenied(error)) {
      const { code, message } = error as TransitionScopeDeniedError;
      return c.json(errorBody(code, message), 403);
    }
    if (error instanceof MergeError)
      return c.json(
        errorBody(error.code, error.message),
        error.code === 'PULL_REQUEST_NOT_FOUND' ? 404 : 409
      );
    throw error;
  }
});

/** Why a merge did not happen, in the same words for every merge of a pull request. */
function mergeFailure(c: Context, error: unknown) {
  if (
    error instanceof TransitionScopeDeniedError ||
    error instanceof TransitionProjectScopeDeniedError
  ) {
    return c.json(errorBody(error.code, error.message), 403);
  }
  if (
    error instanceof TransitionPolicyBindingRequiredError ||
    error instanceof TransitionReviewStaleError
  ) {
    return c.json(errorBody(error.code, error.message), 409);
  }
  // Another merge reached the target branch first. Nothing of this one is saved.
  if (error instanceof TransitionHeadConflictError) {
    return c.json(
      errorBody(
        'PULL_REQUEST_HEAD_CHANGED',
        'The target branch moved while this pull request was merging. Nothing was merged. Rerun readiness before merging.'
      ),
      409
    );
  }
  if (error instanceof RepositoryStateDecisionDeniedError) {
    return c.json(
      errorBody('DECISION_NOT_PERMITTED', error.message, { failures: error.failures }),
      409
    );
  }
  if (error instanceof MergeError) {
    if (error.code === 'PULL_REQUEST_NOT_FOUND') {
      return c.json(errorBody(error.code, error.message), 404);
    }
    if (
      error.code === 'INVALID_MERGE_CHOICE' ||
      error.code === 'INVALID_MERGE_PATH' ||
      error.code === 'INVALID_MERGE_RELATION' ||
      error.code === 'PULL_REQUEST_NOT_READY' ||
      error.code === 'PULL_REQUEST_EXPECTATION_MISMATCH' ||
      error.code === 'PULL_REQUEST_HEAD_CHANGED' ||
      error.code === 'PULL_REQUEST_MERGE_NOT_PREPARED' ||
      error.code === 'SCHEMA_MIGRATION_REQUIRED' ||
      error.code === 'SCHEMA_EVIDENCE_INVALID' ||
      error.code === 'UNRESOLVED_CONFLICTS'
    ) {
      return c.json(errorBody(error.code, error.message, error.details), 409);
    }
  }
  return c.json(
    errorBody(
      'PULL_REQUEST_MERGE_FAILED',
      error instanceof Error ? error.message : 'Pull request merge failed.'
    ),
    500
  );
}

const mergePullRequestRoute = createRoute({
  method: 'post',
  path: '/v1/projects/{projectId}/pull-requests/{number}/merge',
  tags: ['Pull requests'],
  summary: 'Merge a project pull request',
  request: {
    params: z.object({ projectId: z.string().min(1), number: z.coerce.number().int().positive() }),
    body: {
      content: {
        'application/json': {
          schema: z.strictObject({
            expected_source_commit_id: z.string().min(1),
            expected_target_commit_id: z.string().min(1),
            expected_review: z
              .object({
                draft_id: z.string().min(1),
                decision_revision: z.number().int().nonnegative(),
                check_ids: z.array(z.string().min(1)),
              })
              .optional(),
            strategy: z.literal('deterministic_merge').default('deterministic_merge'),
            message: z.string().trim().min(1).optional(),
            decisions: MergeDecisionRequestSchema.optional(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Pull request merged',
      content: { 'application/json': { schema: SuccessResponseSchema(PullRequestDetailSchema) } },
    },
    404: {
      description: 'Project or pull request not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    403: {
      description: 'Credential lacks required Transition authority',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    409: {
      description: 'Pull request is not ready or its reviewed branch heads changed',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    500: {
      description: 'Merge failed and was rolled back',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

pullRequestRoutes.openapi(mergePullRequestRoute, async (c) => {
  const { number, projectId } = c.req.valid('param');
  const body = c.req.valid('json');
  const { access, db } = await requireProject(c, projectId);
  if (access instanceof Response) return access;
  const contextAuthor = await getAuthorFromContext(c);
  const pipelineContext = await buildPipelineContext(c, projectId);

  try {
    const outcome = await db.transaction(async (tx) => {
      await acquirePullRequestLock(tx, projectId, number);
      const pullRequest = await findPullRequestByNumber(tx, projectId, number);
      if (!pullRequest) throw new MergeError('PULL_REQUEST_NOT_FOUND', 'Pull request not found.');
      const writeAuthority = await resolveCompatibilityTransitionAuthority({
        db: tx,
        apiKey: transitionApiKey(c),
        projectId,
        refName: pullRequest.targetBranch,
        scopes: ['transition:decide:accept', 'transition:commit:create', 'transition:ref:advance'],
        requireMachinePolicyBinding: true,
        merge: true,
      });
      const author = toTrustedTransitionAuthor(writeAuthority.principal, contextAuthor);
      const actorId = writeAuthority.principal.actor.id;
      const recordedChecks = await listPullRequestChecks(tx, pullRequest.pullRequestId);
      const conflictDecisionCanUnblock =
        pullRequest.status === 'blocked' &&
        body.decisions !== undefined &&
        recordedChecks.length > 0 &&
        recordedChecks.every(
          (check) =>
            check.kind === 'conflict_resolution' ||
            check.status === 'passed' ||
            check.status === 'warning'
        );
      if (pullRequest.status !== 'ready' && !conflictDecisionCanUnblock) {
        throw new MergeError(
          'PULL_REQUEST_NOT_READY',
          `Pull request must be ready before merging; current status is ${pullRequest.status}.`
        );
      }
      if (!pullRequest.mergeDraftId) {
        throw new MergeError(
          'PULL_REQUEST_MERGE_NOT_PREPARED',
          'Run readiness before merging this pull request.'
        );
      }

      const sourceBranch = await findBranchByName(tx, projectId, pullRequest.sourceBranch);
      const targetBranch = await findBranchByName(tx, projectId, pullRequest.targetBranch);
      const draft = await getMergeDraft(tx, pullRequest.mergeDraftId);
      if (!sourceBranch || !targetBranch || !draft) {
        throw new MergeError(
          'PULL_REQUEST_MERGE_NOT_PREPARED',
          'A reviewed branch or merge draft no longer exists. Rerun readiness.'
        );
      }

      if (
        body.expected_source_commit_id !== pullRequest.sourceCommitHash ||
        body.expected_target_commit_id !== pullRequest.targetBaseCommitHash
      ) {
        throw new MergeError(
          'PULL_REQUEST_EXPECTATION_MISMATCH',
          'The merge request does not match the PR snapshot currently under review.'
        );
      }

      const sourceFresh = sourceBranch.headCommitHash === pullRequest.sourceCommitHash;
      const targetFresh = targetBranch.headCommitHash === pullRequest.targetBaseCommitHash;
      if (!sourceFresh || !targetFresh) {
        // The earlier draft stays, so the next check can keep the answers that still apply.
        const blocked = await updatePullRequest(tx, pullRequest.pullRequestId, {
          status: 'blocked',
        });
        if (!blocked) throw new MergeError('PULL_REQUEST_NOT_FOUND', 'Pull request not found.');
        const now = blocked.updatedAt;
        await replacePullRequestChecks(tx, blocked.pullRequestId, [
          {
            kind: 'source_commit',
            status: sourceFresh ? 'passed' : 'blocked',
            title: 'Source branch snapshot',
            message: sourceFresh
              ? `${pullRequest.sourceCommitHash} is still the source branch head.`
              : `${pullRequest.sourceBranch} moved after readiness was prepared.`,
            startedAt: now,
            completedAt: now,
          },
          {
            kind: 'base_freshness',
            status: targetFresh ? 'passed' : 'blocked',
            title: 'Target branch freshness',
            message: targetFresh
              ? `${pullRequest.targetBaseCommitHash} is still the target branch head.`
              : `${pullRequest.targetBranch} moved after readiness was prepared.`,
            startedAt: now,
            completedAt: now,
          },
          {
            kind: 'merge_simulation',
            status: 'blocked',
            title: 'Deterministic merge preparation',
            message: 'Rerun readiness against the current branch heads before merging.',
            startedAt: now,
            completedAt: now,
          },
        ]);
        await addPullRequestActivity(tx, blocked.pullRequestId, {
          actorId,
          type: 'status_changed',
          message: 'Pull request moved to blocked because a reviewed branch head changed.',
          details: {
            ...actorAudit(writeAuthority.principal.actor),
            source_commit_id: pullRequest.sourceCommitHash,
            target_commit_id: pullRequest.targetBaseCommitHash,
            source_fresh: sourceFresh,
            target_fresh: targetFresh,
            outcome: 'blocked',
          },
          createdAt: now,
        });
        return { kind: 'stale' as const };
      }
      if (draft.status !== 'pending' || !matchesReview(pullRequest, draft)) {
        throw new MergeError(
          'PULL_REQUEST_MERGE_NOT_PREPARED',
          'The merge draft does not match this pull request. Rerun readiness.'
        );
      }

      // The same two heads may have been rechecked, or another reviewer may
      // have changed the shared choices since the confirmation was opened.
      // Compare under the same PR lock as autosave and readiness replacement.
      if (body.expected_review) {
        const expected = body.expected_review;
        const checks = new Set(expected.check_ids);
        if (
          expected.draft_id !== draft.draftId ||
          expected.decision_revision !== draft.decisionRevision ||
          checks.size !== recordedChecks.length ||
          checks.size !== expected.check_ids.length ||
          recordedChecks.some((check) => !checks.has(check.checkId))
        ) {
          throw new MergeError(
            'PULL_REQUEST_EXPECTATION_MISMATCH',
            'The checks or saved decisions changed. Refresh this PR and review the latest version before merging.'
          );
        }
      }

      const prepared = JSON.parse(draft.preparedJson) as MergeResult;
      const saved = readMergeDraftDecision(draft);
      if (saved?.choices && body.decisions && !('choices' in body.decisions)) {
        throw new MergeError(
          'INVALID_MERGE_CHOICE',
          'This review has a saved choice for each change. Merge without decisions to use them, or send choices.'
        );
      }
      const merge = {
        projectId,
        sourceDigest: pullRequest.sourceCommitHash,
        targetDigest: pullRequest.targetBaseCommitHash,
      };
      // The draft keeps the choices. The merge commit stores only the decision.
      const { choices, ...decisions } =
        (body.decisions === undefined ? saved : null) ??
        (await writtenDecision(tx as AnyDB, {
          ...merge,
          decisions: body.decisions ?? {
            choices: {},
            keepRelationsFromSource: true,
            keepRelationsFromTarget: true,
          },
        }));
      const decision = { ...decisions, ...(choices && { choices }) };
      // Saved before a pull request was taken as a whole. The next check drops these answers.
      if (
        saved &&
        body.decisions === undefined &&
        (await answersBesideConflicts(tx, merge, saved)).length
      )
        throw new MergeError(
          'PULL_REQUEST_MERGE_NOT_PREPARED',
          'An earlier review left out single changes, which is no longer possible. Rerun readiness.'
        );
      const unresolved = prepared.conflicts.filter(
        (conflict) => !decisions.conflictResolutions[conflict.path]
      );
      if (unresolved.length > 0) {
        throw new MergeError(
          'UNRESOLVED_CONFLICTS',
          `${unresolved.length} conflict(s) still need a decision: ${unresolved
            .map((conflict) => conflict.path)
            .join(', ')}.`
        );
      }
      const context = { ...pipelineContext, db: tx as AnyDB };
      const persistedDecision = await updateMergeDraft(tx, draft.draftId, {
        decision,
      });
      if (!persistedDecision) {
        throw new MergeError(
          'PULL_REQUEST_MERGE_NOT_PREPARED',
          'The merge draft disappeared before its decision could be persisted.'
        );
      }
      const result = await collectResult(
        runOperation(
          mergeExecuteOp,
          {
            project_id: projectId,
            source_hash: pullRequest.sourceCommitHash,
            target_hash: pullRequest.targetBaseCommitHash,
            prepared,
            decisions,
            message:
              body.message ?? `Merge pull request #${pullRequest.number}: ${pullRequest.title}`,
            branch: pullRequest.targetBranch,
            author,
            writeAuthority: {
              actor: writeAuthority.principal.actor,
              proposalActor: pullRequestAuthorActor(pullRequest),
              ...(writeAuthority.policyBinding === null
                ? {}
                : { policyBinding: writeAuthority.policyBinding }),
            },
          },
          context
        )
      );

      await synchronizeCleanBranchWorkspaces(tx, {
        projectId,
        refName: pullRequest.targetBranch,
        refHead: result.commit.hash,
        actor: writeAuthority.principal.actor,
      });
      await commitMergeDraft(tx, draft.draftId);
      const mergedAt = new Date();
      const updated = await updatePullRequest(tx, pullRequest.pullRequestId, {
        status: 'merged',
        mergeCommitHash: result.commit.hash,
        mergedAt,
        closedAt: mergedAt,
      });
      if (!updated) throw new MergeError('PULL_REQUEST_NOT_FOUND', 'Pull request not found.');
      await addPullRequestActivity(tx, updated.pullRequestId, {
        actorId,
        type: 'merged',
        message: `Merged ${updated.sourceBranch} into ${updated.targetBranch} as ${result.commit.hash}.`,
        details: {
          ...actorAudit(writeAuthority.principal.actor),
          proposal_actor: pullRequestAuthorActor(pullRequest),
          source_commit_id: pullRequest.sourceCommitHash,
          target_commit_id: pullRequest.targetBaseCommitHash,
          merge_draft_id: draft.draftId,
          decision_revision: draft.decisionRevision,
          decisions,
          ...(choices && { choices }),
          merge_commit_id: result.commit.hash,
          outcome: 'merged',
        },
        createdAt: mergedAt,
      });
      // An issue is about what the project says now, which is its main branch.
      if (updated.targetBranch === 'main')
        await closeFixedIssues(tx, {
          projectId,
          numbers: fixedIssueNumbers(
            [updated.title, updated.description, updated.linkedWork].join('\n')
          ),
          pullRequestNumber: updated.number,
          actorId,
        });
      return {
        kind: 'merged' as const,
        pullRequest: updated,
        frameCount: result.merge_summary.total_nodes,
      };
    });

    if (outcome.kind === 'stale') {
      return c.json(
        errorBody(
          'PULL_REQUEST_HEAD_CHANGED',
          'A reviewed branch head changed. Rerun readiness before merging.'
        ),
        409
      );
    }
    checkOpenPullRequests(c, db, projectId);
    webhookDispatcher.dispatch(
      'merge.completed',
      {
        commit_hash: outcome.pullRequest.mergeCommitHash,
        project_id: projectId,
        branch: outcome.pullRequest.targetBranch,
        source_hash: outcome.pullRequest.sourceCommitHash,
        target_hash: outcome.pullRequest.targetBaseCommitHash,
        frame_count: outcome.frameCount,
      },
      projectId
    );
    return c.json(
      { success: true as const, data: await toApiDetail(db, outcome.pullRequest, readerOf(c)) },
      200
    );
  } catch (error) {
    return mergeFailure(c, error);
  }
});

const updateBranchRoute = createRoute({
  method: 'post',
  path: '/v1/projects/{projectId}/pull-requests/{number}/update-branch',
  tags: ['Pull requests'],
  summary: 'Merge the target branch into the branch of a pull request',
  request: {
    params: z.object({ projectId: z.string().min(1), number: z.coerce.number().int().positive() }),
  },
  responses: {
    200: {
      description: 'The branch has every commit of the target branch',
      content: { 'application/json': { schema: SuccessResponseSchema(PullRequestDetailSchema) } },
    },
    403: {
      description: 'Credential lacks required Transition authority',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Project or pull request not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    409: {
      description: 'The two branches do not fit, or nothing is missing',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    500: {
      description: 'The branch was not updated',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

pullRequestRoutes.openapi(updateBranchRoute, async (c) => {
  const { number, projectId } = c.req.valid('param');
  const { access, db } = await requireProject(c, projectId);
  if (access instanceof Response) return access;
  const pipelineContext = await buildPipelineContext(c, projectId);
  try {
    const contextAuthor = await getAuthorFromContext(c);
    const updated = await db.transaction(async (tx) => {
      await acquirePullRequestLock(tx, projectId, number);
      const pullRequest = await findPullRequestByNumber(tx, projectId, number);
      if (!pullRequest) throw new MergeError('PULL_REQUEST_NOT_FOUND', 'Pull request not found.');
      const { principal, policyBinding } = await resolveCompatibilityTransitionWriteAuthority({
        db: tx,
        apiKey: transitionApiKey(c),
        projectId,
        refName: pullRequest.sourceBranch,
      });
      const detail = await toApiDetail(tx, pullRequest, principal.actor);
      const { source_commit_id: source, target_commit_id: target } = detail.current_heads;
      if (!detail.can_update_branch || !source || !target)
        throw new MergeError('PULL_REQUEST_NOT_READY', 'This branch has nothing to update.');
      const context = { ...pipelineContext, db: tx as AnyDB };
      // Here the branch of the pull request is the one that receives the commits.
      const merge = { project_id: projectId, source_hash: target, target_hash: source };
      const { prepared } = await collectResult(runOperation(mergePrepareOp, merge, context));
      const { commit } = await collectResult(
        runOperation(
          mergeExecuteOp,
          {
            ...merge,
            prepared,
            decisions: await decideRepositoryYOpsMerge({
              db: tx,
              projectId,
              sourceDigest: target,
              targetDigest: source,
              choices: {},
            }),
            message: `Merge ${pullRequest.targetBranch} into ${pullRequest.sourceBranch}`,
            branch: pullRequest.sourceBranch,
            author: toTrustedTransitionAuthor(principal, contextAuthor),
            writeAuthority: {
              actor: principal.actor,
              ...(policyBinding && { policyBinding }),
            },
          },
          context
        )
      );
      await synchronizeCleanBranchWorkspaces(tx, {
        projectId,
        refName: pullRequest.sourceBranch,
        refHead: commit.hash,
        actor: principal.actor,
      });
      return runPullRequestReadiness(tx as unknown as Db, {
        projectId,
        number,
        actor: principal.actor,
        pipelineContext: context as typeof pipelineContext,
      });
    });
    return c.json(
      { success: true as const, data: await toApiDetail(db, updated, readerOf(c)) },
      200
    );
  } catch (error) {
    return mergeFailure(c, error);
  }
});
