/**
 * T3X API Contracts
 *
 * This defines the API request/response schemas.
 * All implementations must conform to these contracts.
 *
 * Naming convention:
 * - API JSON: snake_case
 * - TypeScript: camelCase
 *
 * @see docs/specification/semantic-layer-architecture.md
 * @see docs/specification/memory-pin-system-design.md
 */

import { z } from '@hono/zod-openapi';

// ═══════════════════════════════════════════════════════════════════════════
// Common Schemas
// ═══════════════════════════════════════════════════════════════════════════

const SuccessResponse = <T extends z.ZodType>(dataSchema: T) =>
  z.object({
    success: z.literal(true),
    data: dataSchema,
  });

// ═══════════════════════════════════════════════════════════════════════════
// Pins API
// ═══════════════════════════════════════════════════════════════════════════

const PinTypeEnum = z.enum(['conversation', 'conversation_turn', 'leaf', 'import']);

// POST /v1/projects/:id/pins
export const CreatePinRequest = z.strictObject({
  type: z.enum(['conversation', 'conversation_turn', 'import']),
  ref_id: z.string(),
  selected_assertion_ids: z.array(z.string()).optional(),
});

export const PinResponse = z.object({
  id: z.string(),
  project_id: z.string(),
  type: PinTypeEnum,
  ref_id: z.string(),
  selected_assertion_ids: z.array(z.string()).nullable(),
  pinned_at: z.string(),
  pinned_by: z.string().nullable(),
});

// PATCH /v1/pins/:id/assertions
export const UpdatePinAssertionsRequest = z.strictObject({
  selected_assertion_ids: z.array(z.string()),
});

// GET /v1/conversations/:id/memory
export const ConversationMemorySchema = z
  .object({
    text: z.string(),
    token_estimate: z.number(),
    sources: z.array(
      z.object({
        type: z.enum(['commit', 'conversation', 'leaf', 'import']),
        id: z.string(),
        title: z.string().optional(),
      })
    ),
  })
  .openapi('ConversationMemory');

export const GetConversationMemoryResponse = SuccessResponse(ConversationMemorySchema);

// ═══════════════════════════════════════════════════════════════════════════
// Extraction Style Config
// ═══════════════════════════════════════════════════════════════════════════

export const ExtractionStyleSchema = z.object({
  granularity: z.enum(['concise', 'balanced', 'detailed']),
  quote_length: z.enum(['minimal', 'contextual']),
  update_stance: z.enum(['conservative', 'balanced', 'aggressive']),
  tier3: z.enum(['skip', 'extract']),
});
