/**
 * Webhook Contract Schemas (Zod)
 *
 * Request/response schemas for webhook management endpoints.
 */

import { z } from '@hono/zod-openapi';

// ============================================================
// Enums
// ============================================================

export const WebhookEventEnum = z.enum([
  'commit.created',
  'merge.completed',
  'leaf.created',
  'leaf.generated',
  'extraction.drift',
  'extraction.review_needed',
  'draft.ready',
  'check.failed',
  '*',
]);

const WebhookUrl = z
  .url({ protocol: /^https$/, error: 'Webhook URL must start with https://' })
  .openapi({ description: 'Public https address that receives the messages' });

// ============================================================
// Request Schemas
// ============================================================

export const CreateWebhookRequest = z
  .strictObject({
    url: WebhookUrl,
    events: z
      .array(WebhookEventEnum)
      .min(1)
      .openapi({ description: 'Event types to subscribe to' }),
    project_id: z
      .string()
      .optional()
      .openapi({ description: 'Scope to a specific project (null = global)' }),
  })
  .openapi('CreateWebhookRequest');

export const UpdateWebhookRequest = z
  .strictObject({
    url: WebhookUrl.optional(),
    events: z.array(WebhookEventEnum).min(1).optional(),
    active: z.boolean().optional(),
  })
  .openapi('UpdateWebhookRequest');

// ============================================================
// Response Schemas
// ============================================================

export const WebhookResponse = z
  .object({
    webhook_id: z.string(),
    project_id: z.string().nullable(),
    url: z.string(),
    events: z.array(z.string()),
    signed: z
      .boolean()
      .openapi({ description: 'False when it needs a new secret before it can send' }),
    active: z.boolean(),
    created_at: z.string(),
    updated_at: z.string(),
  })
  .openapi('WebhookResponse');

export const WebhookWithSecretResponse = WebhookResponse.extend({
  secret: z.string().openapi({ description: 'Signs every message. Shown only this once.' }),
}).openapi('WebhookWithSecretResponse');

// ============================================================
// Query Parameter Schemas
// ============================================================

export const ListWebhooksQuery = z.object({
  project_id: z.string().optional(),
});
