import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  findNamespaceBySlug,
  getRepositoryAddresses,
  listProjectReviews,
  listProjectsWithOpenReviews,
  listWaitingReviews,
  type ProjectReviewRecord,
  type ProjectReviewStatus,
} from '@t3x-dev/storage';
import type { Context } from 'hono';
import { isAuthenticationDisabled } from '../lib/auth-config';
import { getDB } from '../lib/db';
import { createError, zodErrorHook } from '../lib/errors';
import { assertNamespaceAccess } from '../lib/namespace-access';
import { assertProjectAccess, getProjectListAuthority } from '../lib/project-access';
import { reviewListChange } from '../lib/review-list-change';
import { ErrorResponseSchema, SuccessResponseSchema } from '../schemas/common';
import { NamespaceSlugSchema } from '../schemas/namespaces';

const STATUSES = [
  'waiting',
  'approved',
  'committed',
  'rejected',
  'replaced',
  'outdated',
  'draft_changed',
  'pr_draft',
  'pr_open',
  'pr_checking',
  'pr_ready',
  'pr_blocked',
  'pr_outdated',
  'pr_merged',
  'pr_closed',
] as const satisfies readonly ProjectReviewStatus[];

const CursorSchema = z.object({
  updatedAt: z.string().refine((value) => Number.isFinite(Date.parse(value))),
  id: z.string().min(1),
});

const ReviewSchema = z.object({
  id: z.string(),
  kind: z.enum(['draft', 'pull-request']),
  number: z.string().nullable(),
  title: z.string().nullable(),
  operation: z.record(z.string(), z.unknown()).nullable(),
  status: z.enum(STATUSES),
  blocked: z.boolean(),
  same_changes: z
    .boolean()
    .optional()
    .describe(
      'For a changed Draft: what was reviewed is still the same. Only something around it changed, such as a new chat.'
    ),
  change: z
    .object({
      before: z.unknown().optional(),
      after: z.unknown().optional(),
      moves: z
        .array(z.object({ from: z.string(), to: z.string() }))
        .optional()
        .describe('What was moved or renamed, in order.'),
    })
    .nullable()
    .describe('Only the parts that differ. Null when not recorded or too large.'),
  branch: z.string().nullable(),
  source_branch: z.string().nullable(),
  workspace_id: z.string().nullable(),
  actor_id: z.string().nullable(),
  delegator_id: z.string().nullable(),
  updated_at: z.string(),
});

const shownChange = (content: ProjectReviewRecord['content']) =>
  content && reviewListChange(content.base, content.draft, content.relocated);

const listProjectReviewsRoute = createRoute({
  method: 'get',
  path: '/v1/projects/{projectId}/reviews',
  tags: ['Reviews'],
  summary: 'List saved Draft reviews and pull requests by whether they wait for a decision',
  request: {
    params: z.object({ projectId: z.string().min(1) }),
    query: z.object({
      state: z.enum(['open', 'done']).default('open'),
      need: z
        .enum(['needs_decision', 'blocked', 'ready'])
        .optional()
        .describe('Only the open reviews that this count covers'),
      kind: z.enum(['draft', 'pull-request']).optional(),
      q: z
        .string()
        .max(200)
        .optional()
        .describe('A number such as #4, or words of a title, a branch or a change'),
      cursor: z.string().max(2048).optional(),
      limit: z.coerce.number().int().min(1).max(100).default(25),
    }),
  },
  responses: {
    200: {
      description: 'Reviews, newest first',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(
            z.object({
              reviews: z.array(ReviewSchema),
              counts: z.object({
                open: z.number().int(),
                done: z.number().int(),
                needs_decision: z.number().int(),
                blocked: z.number().int(),
                ready: z.number().int(),
              }),
              finished: z
                .array(z.string())
                .describe('When each review finished in the last eight days'),
              next_cursor: z.string().nullable(),
            })
          ),
        },
      },
    },
    400: {
      description: 'Invalid query',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    403: {
      description: 'Project access denied',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Project not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

export const projectReviewsRoutes = new OpenAPIHono({ defaultHook: zodErrorHook });

projectReviewsRoutes.openapi(listProjectReviewsRoute, async (c) => {
  const { projectId } = c.req.valid('param');
  const { state, need, kind, q, cursor, limit } = c.req.valid('query');
  const db = await getDB();
  const access = await assertProjectAccess(c, db, projectId);
  if (access instanceof Response) return access;
  let before: z.infer<typeof CursorSchema> | undefined;
  if (cursor) {
    try {
      before = CursorSchema.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));
    } catch {
      return c.json(createError('INVALID_REQUEST', 'The reviews cursor is invalid.'), 400);
    }
  }
  const page = await listProjectReviews(db, {
    projectId,
    state,
    need,
    kind,
    q,
    before,
    limit: limit + 1,
  });
  const reviews = page.reviews.slice(0, limit).map(({ content, ...review }) => ({
    ...review,
    change: shownChange(content),
  }));
  const last = reviews.at(-1);
  const next =
    page.reviews.length > limit && last
      ? Buffer.from(JSON.stringify({ updatedAt: last.updated_at, id: last.id })).toString(
          'base64url'
        )
      : null;
  return c.json(
    {
      success: true as const,
      data: { reviews, counts: page.counts, finished: page.finished, next_cursor: next },
    },
    200
  );
});

/** Which projects a list across repositories covers for this caller. */
async function listScope(c: Context, slug: string | undefined) {
  const authority = getProjectListAuthority(c);
  if (!authority && !isAuthenticationDisabled())
    return c.json(createError('FORBIDDEN', 'Project access denied'), 403);
  const db = await getDB();
  const namespace = slug ? await findNamespaceBySlug(db, slug) : null;
  if (slug && !namespace) return c.json(createError('NOT_FOUND', 'Namespace not found'), 404);
  if (namespace) {
    const denied = await assertNamespaceAccess(c, db, namespace, 'namespace:read');
    if (denied) return denied;
  }
  return { authority, namespace_id: namespace?.namespaceId };
}

const listOpenReviewsRoute = createRoute({
  method: 'get',
  path: '/v1/open-reviews',
  tags: ['Reviews'],
  summary: 'Count the open reviews of each repository that has one, across a whole list',
  request: { query: z.object({ namespace: NamespaceSlugSchema.optional() }) },
  responses: {
    200: {
      description:
        'Only repositories with an open review that needs a decision, is blocked or ready',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(
            z.object({
              total: z.number().int().describe('Every repository in the list'),
              projects: z.array(
                z.object({
                  project_id: z.string(),
                  needs_decision: z.number().int(),
                  blocked: z.number().int(),
                  ready: z.number().int(),
                })
              ),
            })
          ),
        },
      },
    },
    403: {
      description: 'Access denied',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Namespace not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

// @ts-expect-error - OpenAPI handler return type
projectReviewsRoutes.openapi(listOpenReviewsRoute, async (c) => {
  const scope = await listScope(c, c.req.valid('query').namespace);
  if (scope instanceof Response) return scope;
  const data = await listProjectsWithOpenReviews(await getDB(), scope);
  return c.json({ success: true as const, data }, 200);
});

const WAITING_SHOWN = 5;

const listWaitingReviewsRoute = createRoute({
  method: 'get',
  path: '/v1/open-reviews/waiting',
  tags: ['Reviews'],
  summary: 'List the newest reviews that the caller can finish now, across repositories',
  request: { query: z.object({ namespace: NamespaceSlugSchema.optional() }) },
  responses: {
    200: {
      description: 'Reviews that need a decision or are ready, in repositories the caller can edit',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(
            z.object({
              total: z.number().int().describe('Every waiting review, also those not listed'),
              reviews: z.array(
                ReviewSchema.extend({
                  project_id: z.string(),
                  project_name: z.string(),
                  project_path: z.string().nullable().describe('Such as /owner/name'),
                })
              ),
            })
          ),
        },
      },
    },
    403: {
      description: 'Access denied',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Namespace not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

// @ts-expect-error - OpenAPI handler return type
projectReviewsRoutes.openapi(listWaitingReviewsRoute, async (c) => {
  const scope = await listScope(c, c.req.valid('query').namespace);
  if (scope instanceof Response) return scope;
  const db = await getDB();
  const { total, reviews } = await listWaitingReviews(db, { ...scope, limit: WAITING_SHOWN });
  const addresses = await getRepositoryAddresses(db, [
    ...new Set(reviews.map((review) => review.project_id)),
  ]);
  return c.json(
    {
      success: true as const,
      data: {
        total,
        reviews: reviews.map(({ content, ...review }) => ({
          ...review,
          change: shownChange(content),
          project_path: addresses.get(review.project_id)?.canonical_path ?? null,
        })),
      },
    },
    200
  );
});
