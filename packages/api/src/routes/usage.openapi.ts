/**
 * Usage Routes
 *
 * Token consumption metering endpoints.
 *
 * - GET  /v1/usage       — Query usage summary and totals
 * - GET  /v1/usage/account — Storage and connected apps of the signed-in account
 * - POST /v1/usage       — Record usage (for external services like runner)
 */

import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  getConnectedAppUsage,
  getOwnedCheckCounts,
  getOwnedRepositoryStorage,
  getUsageByEndpoint,
  getUsageByModel,
  getUsageByProject,
  getUsageSummary,
  getUsageTotal,
  recordUsage,
} from '@t3x-dev/storage';
import { isAuthenticationDisabled } from '../lib/auth-config';
import { getDB } from '../lib/db';
import { createError, zodErrorHook } from '../lib/errors';
import { assertProjectAccess } from '../lib/project-access';
import { getRequestPrincipal } from '../lib/request-principal';
import { getUserId } from '../lib/usage-tracking';
import { ErrorResponseSchema, SuccessResponseSchema } from '../schemas/common';

export const usageRoutes = new OpenAPIHono({
  defaultHook: zodErrorHook,
});

// ============================================================
// Schemas
// ============================================================

const UsageSummaryRowSchema = z.object({
  period: z.string(),
  requests: z.number(),
  input_tokens: z.number(),
  output_tokens: z.number(),
  estimated_cost: z.number(),
});

const UsageTotalSchema = z.object({
  requests: z.number(),
  input_tokens: z.number(),
  output_tokens: z.number(),
  estimated_cost: z.number(),
});

const UsageByEndpointRowSchema = z.object({
  endpoint: z.string(),
  input_tokens: z.number(),
  output_tokens: z.number(),
  estimated_cost: z.number(),
});

const UsageByModelRowSchema = z.object({
  model: z.string(),
  requests: z.number(),
  input_tokens: z.number(),
  output_tokens: z.number(),
  estimated_cost: z.number(),
});

const UsageByProjectRowSchema = z.object({
  project_id: z.string().nullable(),
  name: z.string().nullable(),
  requests: z.number(),
  input_tokens: z.number(),
  output_tokens: z.number(),
});

const DateSchema = z.string().refine((value) => !Number.isNaN(Date.parse(value)), 'Must be a date');

const GetUsageQuerySchema = z.object({
  from: DateSchema.openapi({ description: 'Start date (ISO 8601)' }),
  to: DateSchema.openapi({ description: 'End date (ISO 8601)' }),
  group_by: z
    .enum(['day', 'week', 'month'])
    .default('day')
    .openapi({ description: 'Grouping period' }),
});

const RecordUsageBodySchema = z.strictObject({
  project_id: z.string(),
  endpoint: z.string(),
  model: z.string(),
  input_tokens: z.number().int().min(0),
  output_tokens: z.number().int().min(0),
  estimated_cost: z.number().optional(),
});

// ============================================================
// GET /v1/usage
// ============================================================

const getUsageRoute = createRoute({
  method: 'get',
  path: '/v1/usage',
  tags: ['Usage'],
  summary: 'Get token usage summary and total',
  request: {
    query: GetUsageQuerySchema,
  },
  responses: {
    200: {
      description: 'Usage summary and total',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(
            z.object({
              summary: z.array(UsageSummaryRowSchema),
              total: UsageTotalSchema,
              by_endpoint: z.array(UsageByEndpointRowSchema),
              by_model: z.array(UsageByModelRowSchema),
              by_project: z.array(UsageByProjectRowSchema),
            })
          ),
        },
      },
    },
    401: {
      description: 'Unauthorized',
      content: {
        'application/json': { schema: ErrorResponseSchema },
      },
    },
  },
});

usageRoutes.openapi(getUsageRoute, async (c) => {
  const userId = getUserId(c);
  if (!userId && !isAuthenticationDisabled()) {
    return c.json(createError('UNAUTHORIZED', 'Authentication required'), 401);
  }

  const query = c.req.valid('query');
  const from = new Date(query.from);
  const to = new Date(query.to);
  const group_by = query.group_by;

  const db = await getDB();

  const [summary, total, by_endpoint, by_model, by_project] = await Promise.all([
    getUsageSummary(db, { user_id: userId, from, to, group_by }),
    getUsageTotal(db, { user_id: userId, from, to }),
    getUsageByEndpoint(db, { user_id: userId, from, to }),
    getUsageByModel(db, { user_id: userId, from, to }),
    getUsageByProject(db, { user_id: userId, from, to }),
  ]);

  return c.json(
    { success: true as const, data: { summary, total, by_endpoint, by_model, by_project } },
    200
  );
});

// ============================================================
// GET /v1/usage/account
// ============================================================

const BytesSchema = z.number().int().openapi({ description: 'Size in bytes' });

const getAccountUsageRoute = createRoute({
  method: 'get',
  path: '/v1/usage/account',
  tags: ['Usage'],
  summary: 'Get storage, checks and connected app requests',
  description:
    'Storage is what is kept now. Checks fall between `from` and `to`. Connected app requests cover those UTC days, both included.',
  request: { query: GetUsageQuerySchema.omit({ group_by: true }) },
  responses: {
    200: {
      description: 'Account usage',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(
            z.object({
              storage: z.object({
                total: BytesSchema,
                repositories: z.array(
                  z.object({
                    project_id: z.string(),
                    name: z.string(),
                    deleted: z.boolean(),
                    files: BytesSchema,
                    chats: BytesSchema,
                    history: BytesSchema,
                    total: BytesSchema,
                  })
                ),
              }),
              connected_apps: z.array(
                z.object({
                  key_id: z.string(),
                  name: z.string().nullable(),
                  client_id: z.string().nullable(),
                  project_id: z.string().nullable(),
                  requests: z.number(),
                  last_day: z.string(),
                })
              ),
              checks: z.array(
                z.object({ project_id: z.string(), name: z.string(), checks: z.number() })
              ),
            })
          ),
        },
      },
    },
    401: {
      description: 'Unauthorized',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    403: {
      description: 'The key is limited to one repository or space',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

usageRoutes.openapi(getAccountUsageRoute, async (c) => {
  const userId = getUserId(c);
  if (!userId && !isAuthenticationDisabled()) {
    return c.json(createError('UNAUTHORIZED', 'Authentication required'), 401);
  }
  const credential = getRequestPrincipal(c)?.credential;
  if (credential?.projectId || credential?.namespaceId) {
    return c.json(createError('FORBIDDEN', 'This key cannot read account usage'), 403);
  }

  const { from, to } = c.req.valid('query');
  const db = await getDB();
  const range = { user_id: userId, from: new Date(from), to: new Date(to) };
  const [repositories, connected_apps, checks] = await Promise.all([
    getOwnedRepositoryStorage(db, userId),
    getConnectedAppUsage(db, range),
    getOwnedCheckCounts(db, range),
  ]);
  const total = repositories.reduce((sum, repository) => sum + repository.total, 0);

  return c.json(
    { success: true as const, data: { storage: { total, repositories }, connected_apps, checks } },
    200
  );
});

// ============================================================
// POST /v1/usage
// ============================================================

const recordUsageRoute = createRoute({
  method: 'post',
  path: '/v1/usage',
  tags: ['Usage'],
  summary: 'Record token usage (for external services)',
  request: {
    body: {
      content: {
        'application/json': { schema: RecordUsageBodySchema },
      },
    },
  },
  responses: {
    201: {
      description: 'Usage recorded',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(
            z.object({
              id: z.string(),
            })
          ),
        },
      },
    },
    401: {
      description: 'Unauthorized',
      content: {
        'application/json': { schema: ErrorResponseSchema },
      },
    },
  },
});

// @ts-expect-error - OpenAPI handler return type
usageRoutes.openapi(recordUsageRoute, async (c) => {
  const userId = getUserId(c);
  if (!userId) {
    return c.json(createError('UNAUTHORIZED', 'Authentication required'), 401);
  }

  const body = c.req.valid('json');
  const db = await getDB();
  const access = await assertProjectAccess(c, db, body.project_id);
  if (access instanceof Response) return access;

  const result = await recordUsage(db, {
    user_id: userId,
    project_id: body.project_id,
    endpoint: body.endpoint,
    model: body.model,
    input_tokens: body.input_tokens,
    output_tokens: body.output_tokens,
    estimated_cost: body.estimated_cost,
  });

  return c.json({ success: true as const, data: { id: result.id } }, 201);
});
