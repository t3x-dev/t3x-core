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
// Local SemanticContent Schema (mirrors @t3x-dev/core SemanticContentSchema)
//
// Re-defined here using the local `z` from @hono/zod-openapi to avoid
// zod v3/v4 incompatibility. The core package uses plain zod (v3), but
// @hono/zod-openapi re-exports zod v4. Mixing schema instances across
// versions causes "Invalid element" errors at runtime.
// ═══════════════════════════════════════════════════════════════════════════

const OapiSlotRefSchema = z.object({ ref: z.string() });

const OapiSlotValueSchema: z.ZodType<unknown> = z.lazy(() =>
  z.union([z.string(), z.number(), OapiSlotRefSchema, z.array(OapiSlotValueSchema)])
);

const OapiTreeNodeSchema: z.ZodType<{
  key: string;
  slots: Record<string, unknown>;
  children: unknown[];
  slot_quotes?: Record<string, string>;
  source?: string;
}> = z
  .lazy(() =>
    z.object({
      key: z.string().min(1),
      slots: z.record(z.string(), OapiSlotValueSchema),
      children: z.array(OapiTreeNodeSchema).default([]),
      slot_quotes: z.record(z.string(), z.string()).optional(),
      source: z.string().optional(),
    })
  )
  .openapi('TreeNode', {
    type: 'object',
    required: ['key', 'slots'],
    properties: {
      key: { type: 'string' },
      slots: { type: 'object', additionalProperties: true },
      children: {
        type: 'array',
        items: { $ref: '#/components/schemas/TreeNode' },
      },
      slot_quotes: {
        type: 'object',
        additionalProperties: { type: 'string' },
      },
      source: { type: 'string' },
    },
  });

// SemanticContent transports relation keys. Schema-backed workflows validate
// declaration/endpoints against YSchema before commit; this API schema only
// enforces the shared machine-key shape.
const OapiRelationTransportKeySchema = z.string().regex(/^[a-z][a-z0-9_]*$/);

const OapiRelationSchema = z.object({
  from: z.string(),
  to: z.string(),
  type: OapiRelationTransportKeySchema,
});

const OapiSemanticContentSchema = z.object({
  trees: z.array(OapiTreeNodeSchema).min(1).max(1000),
  relations: z.array(OapiRelationSchema).max(5000),
});

// ═══════════════════════════════════════════════════════════════════════════
// Common Schemas
// ═══════════════════════════════════════════════════════════════════════════

const SuccessResponse = <T extends z.ZodType>(dataSchema: T) =>
  z.object({
    success: z.literal(true),
    data: dataSchema,
  });

// ═══════════════════════════════════════════════════════════════════════════
// Constraint Schema
// ═══════════════════════════════════════════════════════════════════════════

export const ConstraintSourceFrameSchema = z.object({
  frame_type: z.string(),
  slot_key: z.string().optional(),
});

export const ConstraintSchema = z.object({
  id: z.string().optional(), // Optional on create, required on response
  type: z.enum(['require', 'exclude']),
  match_mode: z.enum(['exact', 'semantic']),
  value: z.string().min(1).max(5000),
  description: z.string().max(2000).optional(),
  /** Link to source frame + slot (frame-based traceability) */
  source_frame: ConstraintSourceFrameSchema.optional(),
  reason: z.string().max(2000).optional(), // For exclude constraints
});

// ═══════════════════════════════════════════════════════════════════════════
// Assertion Schema
// ═══════════════════════════════════════════════════════════════════════════

export const AssertionSchema = z.object({
  id: z.string(),
  constraint_id: z.string(),
  passed: z.boolean(),
  details: z.string(),
  lesson: z.string().optional(),
});

// ═══════════════════════════════════════════════════════════════════════════
// Commit API
// ═══════════════════════════════════════════════════════════════════════════

// POST /v1/commits
// Use passthrough() to preserve unknown fields for invalid field detection
//
// Validation Rules:
// 1. If `schema` provided, must equal 't3x/commit/v2'
// 2. `content` required with trees (SemanticContent)
// 3. `author` required with type ('human' | 'agent')
// 4. `constraints` NOT allowed at commit level (use Leaves instead)
export const CreateCommitRequest = z
  .object({
    // Required fields
    author: z
      .object({
        type: z.enum(['human', 'agent']),
        id: z.string().optional(),
        name: z.string().optional(),
      })
      .describe('Author information. type is required.'),
    content: OapiSemanticContentSchema.describe(
      'Semantic tree content (trees + relations). Required.'
    ),
    project_id: z.string().min(1, 'project_id is required'),

    // Optional fields
    parents: z
      .array(z.string())
      .default([])
      .describe('Parent commit hashes (empty for root commit)'),
    message: z.string().max(2000).optional().describe('Human-readable commit message'),
    branch: z.string().optional().describe('Branch name (defaults to main)'),
    source_conversation_id: z
      .string()
      .optional()
      .describe('Primary conversation to lock as committed after this commit succeeds'),

    // Optional self-identifier; if present it must match CommitV2.
    schema: z
      .literal('t3x/commit/v2')
      .optional()
      .describe("If provided, must equal 't3x/commit/v2'"),
    constraints: z.unknown().optional().describe('Not allowed at commit level - use Leaves'),
  })
  .passthrough();

export const CommitResponse = z.object({
  hash: z.string(),
  schema: z.literal('t3x/commit/v2'),
  parents: z.array(z.string()),
  author: z.object({
    type: z.enum(['human', 'agent']),
    id: z.string().optional(),
    name: z.string().optional(),
  }),
  committed_at: z.string(),
  content: OapiSemanticContentSchema,
  project_id: z.string().nullable(),
  message: z.string().nullable(),
  branch: z.string().nullable(),
  provenance: z.unknown().nullable().optional(),
  created_at: z.string(),
  merge_summary: z
    .object({
      kept_identical: z.number(),
      resolved_conflicts: z.number(),
      kept_from_source: z.number(),
      kept_from_target: z.number(),
      discarded: z.number(),
      total_nodes: z.number(),
      release_note: z
        .object({
          title: z.string(),
          timestamp: z.string(),
          source_branch: z.string(),
          target_branch: z.string(),
          summary: z.string(),
          sections: z.array(
            z.object({
              heading: z.string(),
              items: z.array(z.string()),
            })
          ),
        })
        .optional(),
    })
    .nullable()
    .optional(),
});

export const CreateCommitResponse = SuccessResponse(CommitResponse);
export const GetCommitResponse = SuccessResponse(CommitResponse);
export const ListCommitsResponse = SuccessResponse(z.array(CommitResponse));

// ═══════════════════════════════════════════════════════════════════════════
// Pins API
// ═══════════════════════════════════════════════════════════════════════════

const PinTypeEnum = z.enum(['conversation', 'conversation_turn', 'leaf', 'import']);

// POST /v1/projects/:id/pins
export const CreatePinRequest = z.object({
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

export const CreatePinResponse = SuccessResponse(PinResponse);
export const GetPinResponse = SuccessResponse(PinResponse);
export const ListPinsResponse = SuccessResponse(z.array(PinResponse));

// PATCH /v1/pins/:id/assertions
export const UpdatePinAssertionsRequest = z.object({
  selected_assertion_ids: z.array(z.string()),
});

export const UpdatePinAssertionsResponse = SuccessResponse(PinResponse);

// DELETE /v1/pins/:id
export const DeletePinResponse = SuccessResponse(
  z.object({
    deleted: z.literal(true),
    id: z.string(),
  })
);

// ═══════════════════════════════════════════════════════════════════════════
// Conversation Context API
// ═══════════════════════════════════════════════════════════════════════════

// GET /v1/conversations/:id/context
export const ConversationContextResponse = z.object({
  conversation_id: z.string(),
  selected_pin_ids: z.array(z.string()).nullable(),
  updated_at: z.string(),
});

export const GetConversationContextResponse = SuccessResponse(
  ConversationContextResponse.nullable() // null response = no explicit context config
);

// PUT /v1/conversations/:id/context
export const UpdateConversationContextRequest = z.object({
  selected_pin_ids: z.array(z.string()).nullable(), // null = use all pins
});

export const UpdateConversationContextResponse = SuccessResponse(ConversationContextResponse);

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

// ═══════════════════════════════════════════════════════════════════════════
// Type Exports (for use in route handlers)
// ═══════════════════════════════════════════════════════════════════════════

export type CreateCommitRequestType = z.infer<typeof CreateCommitRequest>;
export type CommitResponseType = z.infer<typeof CommitResponse>;

export type CreatePinRequestType = z.infer<typeof CreatePinRequest>;
export type PinResponseType = z.infer<typeof PinResponse>;
export type UpdatePinAssertionsRequestType = z.infer<typeof UpdatePinAssertionsRequest>;

export type UpdateConversationContextRequestType = z.infer<typeof UpdateConversationContextRequest>;
export type ConversationContextResponseType = z.infer<typeof ConversationContextResponse>;

// ═══════════════════════════════════════════════════════════════════════════
// Merge Checks API
// ═══════════════════════════════════════════════════════════════════════════

export const MergeCheckSchema = z.object({
  id: z.string(),
  label: z.string(),
  passed: z.boolean(),
  detail: z.string().optional(),
});

export const MergeChecksResponse = SuccessResponse(z.array(MergeCheckSchema));
export type MergeCheckType = z.infer<typeof MergeCheckSchema>;

// ═══════════════════════════════════════════════════════════════════════════
// Merge API
// ═══════════════════════════════════════════════════════════════════════════

const WordDiffSegmentSchema = z.object({
  type: z.enum(['unchanged', 'added', 'removed']),
  text: z.string(),
});

/** FlatNode representation for merge operations */
const MergeNodeSchema = z.object({
  id: z.string(),
  text: z.string(),
});

const MergeSimilarPairSchema = z.object({
  source: MergeNodeSchema,
  target: MergeNodeSchema,
  word_diff: z.array(WordDiffSegmentSchema),
  resolution: z.enum(['source', 'target']).optional(),
});

const MergeCandidateSchema = z.object({
  node: MergeNodeSchema,
  keep: z.boolean(),
});

export const MergeResultSchema = z.object({
  identical: z.array(MergeNodeSchema),
  similar_pairs: z.array(MergeSimilarPairSchema),
  only_in_source: z.array(MergeCandidateSchema),
  only_in_target: z.array(MergeCandidateSchema),
});

// POST /v1/merge-v4/prepare
export const PrepareMergeRequest = z.object({
  source_hash: z.string().min(1),
  target_hash: z.string().min(1),
});

export const PrepareMergeResponse = SuccessResponse(MergeResultSchema);

// POST /v1/merge-v4/execute
export const ExecuteMergeRequest = z.object({
  source_hash: z.string().min(1),
  target_hash: z.string().min(1),
  prepared: MergeResultSchema,
  message: z.string().min(1).max(2000),
  branch: z.string().optional(),
  project_id: z.string().min(1),
});

export const ExecuteMergeResponse = SuccessResponse(CommitResponse);

// Type exports
export type MergeResultType = z.infer<typeof MergeResultSchema>;
export type PrepareMergeRequestType = z.infer<typeof PrepareMergeRequest>;
export type ExecuteMergeRequestType = z.infer<typeof ExecuteMergeRequest>;
