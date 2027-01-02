/** Pull requests of a project that shares all its branches, for people without access to it. */
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  type PublicPullRequest,
  PublicPullRequestDetailSchema,
  PublicPullRequestPageSchema,
} from '@t3x-dev/api-client';
import {
  type AnyDB,
  addPullRequestActivity,
  findPullRequestByNumber,
  listPullRequestActivity,
  listPullRequestPage,
  type Project,
  type PullRequest,
  type PullRequestStatus,
  updatePullRequest,
} from '@t3x-dev/storage';
import type { Context } from 'hono';
import { errorResponse, zodErrorHook } from '../lib/errors';
import { openPublicProject, publicNames, requireVisitor } from '../lib/public-access';
import { sharesAll } from '../lib/public-repository';
import { pullRequestComments } from '../lib/pull-request-comments';
import {
  RepositoryMergeCommitNotFoundError,
  RepositoryMergeInvalidError,
  RepositoryStateDomainUnsupportedError,
  reviewRepositoryYOpsMerge,
} from '../lib/repository-state-transition';
import { requestAuthor } from '../lib/request-person';
import { failureResponse, SuccessResponseSchema } from '../schemas/common';
import { issueParam, issueProjectParam } from './project-issues.openapi';

export const publicPullRequestRoutes = new OpenAPIHono({ defaultHook: zodErrorHook });

const STATUSES = {
  open: ['draft', 'open', 'checking', 'ready', 'blocked'],
  done: ['merged', 'closed'],
} satisfies Record<string, PullRequestStatus[]>;

const missing = failureResponse('No public project or pull request here');
const detail = {
  description: 'The pull request with its changes and comments',
  content: {
    'application/json': { schema: SuccessResponseSchema(PublicPullRequestDetailSchema) },
  },
};

const summary = (row: PullRequest, name: (id: string) => string): PublicPullRequest => ({
  number: row.number,
  title: row.title,
  status: row.status as PublicPullRequest['status'],
  source_branch: row.sourceBranch,
  target_branch: row.targetBranch,
  author: name(row.authorId),
  updated_at: row.updatedAt.toISOString(),
});

/** The same comparison as in the merge review. Relations can name other projects, so they stay out. */
async function readChanges(db: AnyDB, row: PullRequest) {
  try {
    const { nodes, changes, schemaMerge } = await reviewRepositoryYOpsMerge({
      db,
      projectId: row.projectId,
      sourceDigest: row.sourceCommitHash,
      targetDigest: row.targetBaseCommitHash,
    });
    return { review: { nodes, changes }, schema: schemaMerge?.changes.length ?? 0 };
  } catch (error) {
    if (
      error instanceof RepositoryMergeInvalidError ||
      error instanceof RepositoryMergeCommitNotFoundError ||
      error instanceof RepositoryStateDomainUnsupportedError
    )
      return null;
    throw error;
  }
}

async function readDetail(c: Context, db: AnyDB, project: Project, row: PullRequest) {
  const [activity, compared] = await Promise.all([
    listPullRequestActivity(db, row.pullRequestId),
    readChanges(db, row),
  ]);
  const comments = pullRequestComments(row, activity);
  const name = await publicNames(db, [
    row.authorId,
    ...comments.flatMap(({ author_id, resolved, answered }) => [
      author_id,
      ...(resolved ? [resolved.by] : []),
      ...(answered ? [answered.by] : []),
    ]),
  ]);
  return {
    ...summary(row, name),
    description: row.description,
    created_at: row.createdAt.toISOString(),
    review: compared?.review ?? null,
    schema_changes: compared?.schema ?? 0,
    comments: comments.map((comment) => ({
      ...comment,
      author_id: name(comment.author_id),
      resolved: comment.resolved && { ...comment.resolved, by: name(comment.resolved.by) },
      answered: comment.answered && { ...comment.answered, by: name(comment.answered.by) },
    })),
    can_comment: project.publicIssues === 'everyone' && requestAuthor(c) !== null,
  };
}

const publicListRoute = createRoute({
  method: 'get',
  path: '/v1/public/explore/projects/{projectId}/pull-requests',
  tags: ['Pull requests'],
  summary: 'List the pull requests of a public project, newest first',
  request: {
    params: issueProjectParam,
    query: z.object({
      state: z.enum(['open', 'done']).default('open'),
      before: z.coerce.number().int().positive().max(2_147_483_647).optional(),
      limit: z.coerce.number().int().min(1).max(100).default(50),
    }),
  },
  responses: {
    200: {
      description: 'One page of pull requests',
      content: {
        'application/json': { schema: SuccessResponseSchema(PublicPullRequestPageSchema) },
      },
    },
    404: missing,
  },
});

publicPullRequestRoutes.openapi(publicListRoute, async (c) => {
  const access = await openPublicProject(c, c.req.valid('param').projectId, sharesAll);
  if (access instanceof Response) return access as never;
  const { state, before, limit } = c.req.valid('query');
  const { db, project } = access;
  const { items, nextBefore, stateCounts } = await listPullRequestPage(db, project.projectId, {
    statuses: STATUSES[state],
    before,
    limit,
  });
  const name = await publicNames(
    db,
    items.map(({ authorId }) => authorId)
  );
  const data = {
    pull_requests: items.map((row) => summary(row, name)),
    counts: { open: stateCounts.open, done: stateCounts.merged + stateCounts.closed },
    next_before: nextBefore,
  };
  return c.json({ success: true as const, data }, 200);
});

async function readPublic(c: Context, projectId: string, number: number) {
  const access = await openPublicProject(c, projectId, sharesAll);
  if (access instanceof Response) return access;
  const { db, project } = access;
  const row = await findPullRequestByNumber(db, projectId, number);
  if (!row) return errorResponse(c, 'NOT_FOUND', `Pull request #${number} was not found.`);
  const data = await readDetail(c, db, project, row);
  return c.json({ success: true as const, data }, 200);
}

const publicReadRoute = createRoute({
  method: 'get',
  path: '/v1/public/explore/projects/{projectId}/pull-requests/{number}',
  tags: ['Pull requests'],
  summary: 'Read one pull request of a public project',
  request: { params: issueParam },
  responses: { 200: detail, 404: missing },
});

publicPullRequestRoutes.openapi(publicReadRoute, (c) => {
  const { projectId, number } = c.req.valid('param');
  return readPublic(c, projectId, number);
});

const visitorReadRoute = createRoute({
  method: 'get',
  path: '/v1/explore/projects/{projectId}/pull-requests/{number}',
  tags: ['Pull requests'],
  summary: 'Read one pull request of a public project, with what you may do in it',
  request: { params: issueParam },
  responses: { 200: detail, 404: missing },
});

publicPullRequestRoutes.openapi(visitorReadRoute, (c) => {
  const { projectId, number } = c.req.valid('param');
  return readPublic(c, projectId, number);
});

const visitorCommentRoute = createRoute({
  method: 'post',
  path: '/v1/explore/projects/{projectId}/pull-requests/{number}/comments',
  tags: ['Pull requests'],
  summary: 'Comment on a pull request of a public project',
  request: {
    params: issueParam,
    body: {
      content: {
        'application/json': {
          schema: z.strictObject({ body: z.string().trim().min(1).max(10_000) }),
        },
      },
    },
  },
  responses: {
    201: detail,
    403: failureResponse('Only collaborators can write in this project'),
    404: missing,
  },
});

publicPullRequestRoutes.openapi(visitorCommentRoute, async (c) => {
  const { projectId, number } = c.req.valid('param');
  const { body } = c.req.valid('json');
  const access = await openPublicProject(c, projectId, sharesAll);
  if (access instanceof Response) return access as never;
  const { db, project } = access;
  const author = requireVisitor(c, project);
  if (author instanceof Response) return author as never;
  const { actorId } = author;
  const row = await findPullRequestByNumber(db, projectId, number);
  if (!row) return errorResponse(c, 'NOT_FOUND', `Pull request #${number} was not found.`);
  const updated = await db.transaction(async (tx) => {
    await addPullRequestActivity(tx, row.pullRequestId, {
      actorId,
      type: 'commented',
      message: body,
      // The mark keeps a stranger's words out of the list that an AI works from.
      details: { actor: { kind: actorId.split(':')[0], id: actorId }, visitor: true },
    });
    return updatePullRequest(tx, row.pullRequestId, {});
  });
  const data = await readDetail(c, db, project, updated ?? row);
  return c.json({ success: true as const, data }, 201);
});
