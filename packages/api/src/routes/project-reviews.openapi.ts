import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { listProjectReviews, type ProjectReviewStatus } from '@t3x-dev/storage';
import { getDB } from '../lib/db';
import { createError } from '../lib/errors';
import { assertProjectAccess } from '../lib/project-access';
import { reviewListChange } from '../lib/review-list-change';
import { ErrorResponseSchema, SuccessResponseSchema } from '../schemas/common';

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
              reviews: z.array(
                z.object({
                  id: z.string(),
                  kind: z.enum(['draft', 'pull-request']),
                  number: z.string().nullable(),
                  title: z.string().nullable(),
                  operation: z.record(z.string(), z.unknown()).nullable(),
                  status: z.enum(STATUSES),
                  blocked: z.boolean(),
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
                })
              ),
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

export const projectReviewsRoutes = new OpenAPIHono();

projectReviewsRoutes.openapi(listProjectReviewsRoute, async (c) => {
  const { projectId } = c.req.valid('param');
  const { state, need, cursor, limit } = c.req.valid('query');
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
    before,
    limit: limit + 1,
  });
  const reviews = page.reviews.slice(0, limit).map(({ content, ...review }) => ({
    ...review,
    change: content && reviewListChange(content.base, content.draft, content.relocated),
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
