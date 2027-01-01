/**
 * Webhook Routes with OpenAPI
 *
 * Endpoints:
 * - POST   /v1/webhooks          - Create webhook
 * - GET    /v1/webhooks          - List webhooks
 * - GET    /v1/webhooks/:id      - Get webhook
 * - PATCH  /v1/webhooks/:id      - Update webhook
 * - DELETE /v1/webhooks/:id      - Delete webhook
 * - POST   /v1/webhooks/:id/secret - Replace the secret
 * - POST   /v1/webhooks/:id/test - Send test event
 */

import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  CredentialEncryptionError,
  createWebhook,
  deleteWebhook,
  findWebhookById,
  listWebhooks,
  renewWebhookSecret,
  updateWebhook,
} from '@t3x-dev/storage';
import type { Context } from 'hono';
import { getDB } from '../lib/db';
import { errorResponse, zodErrorHook } from '../lib/errors';
import { BlockedAddressError, isBlockedUrl } from '../lib/outgoing-request';
import { assertResourceProjectAccess } from '../lib/project-access';
import { sendWebhook, WebhookNotReadyError } from '../lib/webhook-dispatcher';
import { ErrorResponseSchema, SuccessResponseSchema } from '../schemas/common';
import {
  CreateWebhookRequest,
  ListWebhooksQuery,
  UpdateWebhookRequest,
  WebhookResponse,
  WebhookWithSecretResponse,
} from '../schemas/webhook-contracts';

const NOT_PUBLIC = 'Webhook URL is not a public web address';

export const webhooksRoutes = new OpenAPIHono({
  defaultHook: zodErrorHook,
});

/** Says what to change when a webhook cannot be saved or sent, without a stored value. */
function webhookProblem(c: Context, error: unknown): Response | undefined {
  if (error instanceof BlockedAddressError) return errorResponse(c, 'INVALID_REQUEST', NOT_PUBLIC);
  if (error instanceof WebhookNotReadyError)
    return errorResponse(c, 'INVALID_REQUEST', error.message);
  if (error instanceof CredentialEncryptionError)
    return c.json(
      {
        success: false as const,
        error: {
          code: 'CREDENTIAL_ENCRYPTION_UNAVAILABLE',
          message:
            'Webhook secrets cannot be stored or read. The deployment administrator must check T3X_CREDENTIAL_ENCRYPTION_KEY.',
        },
      },
      503
    );
}

// ============================================================
// POST /v1/webhooks — Create webhook
// ============================================================

const createWebhookRoute = createRoute({
  method: 'post',
  path: '/v1/webhooks',
  tags: ['Webhooks'],
  summary: 'Create a webhook subscription',
  description: 'Creates a new webhook that receives POST callbacks when specified events occur.',
  request: {
    body: {
      content: { 'application/json': { schema: CreateWebhookRequest } },
    },
  },
  responses: {
    201: {
      description: 'Webhook created, with its secret',
      content: {
        'application/json': { schema: SuccessResponseSchema(WebhookWithSecretResponse) },
      },
    },
    400: {
      description: 'Invalid request',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

webhooksRoutes.openapi(createWebhookRoute, async (c) => {
  const body = c.req.valid('json');

  try {
    const db = await getDB();

    const accessResult = await assertResourceProjectAccess(c, db, body.project_id);
    if (accessResult instanceof Response) return accessResult;

    if (await isBlockedUrl(body.url)) {
      return errorResponse(c, 'INVALID_REQUEST', NOT_PUBLIC);
    }

    const webhook = await createWebhook(db, {
      url: body.url,
      events: body.events,
      projectId: body.project_id,
    });

    return c.json({ success: true as const, data: webhook }, 201);
  } catch (err) {
    return webhookProblem(c, err) ?? errorResponse(c, 'CREATE_FAILED', 'Failed to create webhook');
  }
});

// ============================================================
// GET /v1/webhooks — List webhooks
// ============================================================

const listWebhooksRoute = createRoute({
  method: 'get',
  path: '/v1/webhooks',
  tags: ['Webhooks'],
  summary: 'List webhooks',
  description: 'Returns all webhooks, optionally filtered by project.',
  request: {
    query: ListWebhooksQuery,
  },
  responses: {
    200: {
      description: 'List of webhooks',
      content: { 'application/json': { schema: SuccessResponseSchema(z.array(WebhookResponse)) } },
    },
  },
});

webhooksRoutes.openapi(listWebhooksRoute, async (c) => {
  const { project_id } = c.req.valid('query');

  try {
    const db = await getDB();

    const accessResult = await assertResourceProjectAccess(c, db, project_id);
    if (accessResult instanceof Response) return accessResult;

    const hooks = await listWebhooks(db, { projectId: project_id });
    return c.json({ success: true as const, data: hooks });
  } catch (_err) {
    return errorResponse(c, 'LIST_FAILED', 'Failed to list webhooks');
  }
});

// ============================================================
// GET /v1/webhooks/:id — Get webhook
// ============================================================

const getWebhookRoute = createRoute({
  method: 'get',
  path: '/v1/webhooks/{id}',
  tags: ['Webhooks'],
  summary: 'Get webhook details',
  description: 'Returns a specific webhook by ID.',
  request: {
    params: z.object({ id: z.string().min(1) }),
  },
  responses: {
    200: {
      description: 'Webhook found',
      content: { 'application/json': { schema: SuccessResponseSchema(WebhookResponse) } },
    },
    404: {
      description: 'Webhook not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

webhooksRoutes.openapi(getWebhookRoute, async (c) => {
  const { id } = c.req.valid('param');

  try {
    const db = await getDB();
    const webhook = await findWebhookById(db, id);

    if (!webhook) {
      return errorResponse(c, 'WEBHOOK_NOT_FOUND', `Webhook not found: ${id}`);
    }

    const accessResult = await assertResourceProjectAccess(c, db, webhook.project_id);
    if (accessResult instanceof Response) return accessResult;

    return c.json({ success: true as const, data: webhook });
  } catch (_err) {
    return errorResponse(c, 'GET_FAILED', 'Failed to get webhook');
  }
});

// ============================================================
// PATCH /v1/webhooks/:id — Update webhook
// ============================================================

const updateWebhookRoute = createRoute({
  method: 'patch',
  path: '/v1/webhooks/{id}',
  tags: ['Webhooks'],
  summary: 'Update a webhook',
  description: 'Update webhook URL, events, or active status.',
  request: {
    params: z.object({ id: z.string().min(1) }),
    body: {
      content: { 'application/json': { schema: UpdateWebhookRequest } },
    },
  },
  responses: {
    200: {
      description: 'Webhook updated',
      content: { 'application/json': { schema: SuccessResponseSchema(WebhookResponse) } },
    },
    404: {
      description: 'Webhook not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

webhooksRoutes.openapi(updateWebhookRoute, async (c) => {
  const { id } = c.req.valid('param');
  const body = c.req.valid('json');

  try {
    const db = await getDB();

    const existing = await findWebhookById(db, id);
    if (!existing) {
      return errorResponse(c, 'WEBHOOK_NOT_FOUND', `Webhook not found: ${id}`);
    }

    const accessResult = await assertResourceProjectAccess(c, db, existing.project_id);
    if (accessResult instanceof Response) return accessResult;

    if (body.url && (await isBlockedUrl(body.url))) {
      return errorResponse(c, 'INVALID_REQUEST', NOT_PUBLIC);
    }

    const updated = await updateWebhook(db, id, body);
    if (!updated) {
      return errorResponse(c, 'UPDATE_FAILED', 'Failed to update webhook');
    }

    return c.json({ success: true as const, data: updated });
  } catch (_err) {
    return errorResponse(c, 'UPDATE_FAILED', 'Failed to update webhook');
  }
});

// ============================================================
// DELETE /v1/webhooks/:id — Delete webhook
// ============================================================

const deleteWebhookRoute = createRoute({
  method: 'delete',
  path: '/v1/webhooks/{id}',
  tags: ['Webhooks'],
  summary: 'Delete a webhook',
  description: 'Permanently removes a webhook subscription.',
  request: {
    params: z.object({ id: z.string().min(1) }),
  },
  responses: {
    200: {
      description: 'Webhook deleted',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(z.object({ deleted: z.boolean(), id: z.string() })),
        },
      },
    },
    404: {
      description: 'Webhook not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

webhooksRoutes.openapi(deleteWebhookRoute, async (c) => {
  const { id } = c.req.valid('param');

  try {
    const db = await getDB();

    const existing = await findWebhookById(db, id);
    if (!existing) {
      return errorResponse(c, 'WEBHOOK_NOT_FOUND', `Webhook not found: ${id}`);
    }

    const accessResult = await assertResourceProjectAccess(c, db, existing.project_id);
    if (accessResult instanceof Response) return accessResult;

    const deleted = await deleteWebhook(db, id);
    if (!deleted) {
      return errorResponse(c, 'DELETE_FAILED', 'Failed to delete webhook');
    }

    return c.json({ success: true as const, data: { deleted: true, id } });
  } catch (_err) {
    return errorResponse(c, 'DELETE_FAILED', 'Failed to delete webhook');
  }
});

// ============================================================
// POST /v1/webhooks/:id/secret — Replace the secret
// ============================================================

const renewSecretRoute = createRoute({
  method: 'post',
  path: '/v1/webhooks/{id}/secret',
  tags: ['Webhooks'],
  summary: 'Replace the secret of a webhook',
  description: 'Makes a new secret and returns it once. The old one stops at once.',
  request: {
    params: z.object({ id: z.string().min(1) }),
  },
  responses: {
    200: {
      description: 'The webhook with its new secret',
      content: {
        'application/json': { schema: SuccessResponseSchema(WebhookWithSecretResponse) },
      },
    },
    404: {
      description: 'Webhook not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

webhooksRoutes.openapi(renewSecretRoute, async (c) => {
  const { id } = c.req.valid('param');

  try {
    const db = await getDB();
    const existing = await findWebhookById(db, id);
    if (!existing) {
      return errorResponse(c, 'WEBHOOK_NOT_FOUND', `Webhook not found: ${id}`);
    }

    const accessResult = await assertResourceProjectAccess(c, db, existing.project_id);
    if (accessResult instanceof Response) return accessResult;

    const renewed = await renewWebhookSecret(db, id);
    if (!renewed) {
      return errorResponse(c, 'WEBHOOK_NOT_FOUND', `Webhook not found: ${id}`);
    }
    return c.json({ success: true as const, data: renewed });
  } catch (err) {
    return (
      webhookProblem(c, err) ?? errorResponse(c, 'UPDATE_FAILED', 'Failed to renew the secret')
    );
  }
});

// ============================================================
// POST /v1/webhooks/:id/test — Send test event
// ============================================================

const testWebhookRoute = createRoute({
  method: 'post',
  path: '/v1/webhooks/{id}/test',
  tags: ['Webhooks'],
  summary: 'Send a test event to a webhook',
  description: 'Sends a test event to the webhook URL to verify connectivity.',
  request: {
    params: z.object({ id: z.string().min(1) }),
  },
  responses: {
    200: {
      description: 'Test event sent',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(z.object({ status: z.number(), ok: z.boolean() })),
        },
      },
    },
    404: {
      description: 'Webhook not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

webhooksRoutes.openapi(testWebhookRoute, async (c) => {
  const { id } = c.req.valid('param');

  try {
    const db = await getDB();
    const webhook = await findWebhookById(db, id);

    if (!webhook) {
      return errorResponse(c, 'WEBHOOK_NOT_FOUND', `Webhook not found: ${id}`);
    }

    const accessResult = await assertResourceProjectAccess(c, db, webhook.project_id);
    if (accessResult instanceof Response) return accessResult;

    const response = await sendWebhook(db, webhook, 'webhook.test', {
      webhook_id: webhook.webhook_id,
    });

    return c.json({
      success: true as const,
      data: { status: response.status, ok: response.ok },
    });
  } catch (err) {
    return (
      webhookProblem(c, err) ??
      errorResponse(c, 'INTERNAL_ERROR', 'The address did not answer the test.')
    );
  }
});
