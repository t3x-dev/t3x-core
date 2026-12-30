/**
 * Share Link Contract Schemas (Zod)
 *
 * Request/response schemas for share link endpoints.
 */

import { z } from '@hono/zod-openapi';
// ============================================================
// Request Schemas
// ============================================================

export const CreateShareLinkRequest = z
  .strictObject({
    entity_type: z
      .enum(['run', 'comparison', 'commit'])
      .openapi({ description: 'Type of entity to share' }),
    entity_id: z.string().min(1).openapi({ description: 'ID of the entity to share' }),
    project_id: z
      .string()
      .optional()
      .openapi({ description: 'Project membership required when a commit hash is ambiguous' }),
    expires_in_hours: z
      .number()
      .int()
      .min(1)
      .max(24 * 365)
      .optional()
      .openapi({
        description: 'Hours until the link stops working. Without it, it never expires.',
      }),
  })
  .openapi('CreateShareLinkRequest');

// ============================================================
// Response Schemas
// ============================================================

export const ShareLinkResponse = z
  .object({
    id: z.string(),
    token: z.string(),
    entity_type: z.string(),
    entity_id: z.string(),
    project_id: z.string(),
    created_by: z.string().nullable(),
    created_at: z.string(),
    expires_at: z.string().nullable(),
    revoked_at: z.string().nullable(),
  })
  .openapi('ShareLinkResponse');

export const ShareResolveResponse = z
  .object({
    token_info: ShareLinkResponse,
    entity: z.unknown().openapi({
      description:
        'The result of the shared run or comparison, without its prompt, inputs or trace, or the commit digest',
    }),
    page: z
      .string()
      .optional()
      .openapi({ description: 'For a commit: its values as one HTML page without scripts' }),
  })
  .openapi('ShareResolveResponse');
