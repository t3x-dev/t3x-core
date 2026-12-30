/**
 * Conversations Routes (OpenAPI)
 *
 * GET    /v1/conversations - List conversations (requires project_id query)
 * POST   /v1/conversations - Create conversation
 * GET    /v1/conversations/:id - Get conversation with turn count
 * PUT    /v1/conversations/:id - Update conversation
 * DELETE /v1/conversations/:id - Delete conversation
 * GET    /v1/conversations/:id/context - Get context config
 * PUT    /v1/conversations/:id/context - Update context config
 * GET    /v1/conversations/:id/context-manifest - Get structured context manifest
 * GET    /v1/conversations/:id/memory - Get built memory string (requires Track A)
 */

import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { getCanonicalModelId } from '@t3x-dev/core';
import {
  ConversationHistoryReferencedError,
  type ConversationVisibility,
  deleteConversationAndUnlinkSources,
  findConversationById,
  findConversationsByProject,
  getConversationContext,
  getConversationTurnCount,
  getConversationTurnCounts,
  insertConversation,
  renameConversation,
  setConversationContext,
  updateConversation,
} from '@t3x-dev/storage';
import { isAuthenticationDisabled } from '../lib/auth-config';
import { buildConversationContextManifest } from '../lib/context-manifest';
import { getDB } from '../lib/db';
import { hasDbErrorCode } from '../lib/db-errors';
import { errorResponse, zodErrorHook } from '../lib/errors';
import { assertProjectAccess } from '../lib/project-access';
import { conversationReader } from '../middleware/conversation-access';
import { workspaceOwnerFromContext } from '../middleware/workspace-access';
import {
  CursorPageResponseSchema,
  ErrorResponseSchema,
  IdParamSchema,
  SuccessResponseSchema,
} from '../schemas/common';
import { ConversationMemorySchema, GetConversationMemoryResponse } from '../schemas/contracts';

export const conversationRoutes = new OpenAPIHono({ defaultHook: zodErrorHook });

// ─── Shared schemas ──────────────────────────────────────────────────────────

/** 'private': only its owner reads it. 'project': members of the project can too, from a link. */
const ConversationVisibilitySchema = z.enum(['project', 'private']);

const ConversationSchema = z.object({
  conversation_id: z.string(),
  project_id: z.string(),
  title: z.string().nullable(),
  alias: z.string().nullable(),
  parent_commit_hash: z.string().nullable(),
  committed_as: z.string().nullable(),
  committed_at: z.string().nullable(),
  position_x: z.number().nullable(),
  position_y: z.number().nullable(),
  created_at: z.string(),
  metadata: z.record(z.string(), z.any()).nullable(),
  visibility: ConversationVisibilitySchema,
});

const ConversationWithTurnsSchema = ConversationSchema.extend({
  turns_count: z.number(),
  has_pending_changes: z.boolean(),
});

const ConversationWithModelSchema = ConversationSchema.extend({
  provider: z.string().nullable(),
  model: z.string().nullable(),
});

const ListConversationsQuerySchema = z.object({
  project_id: z.string().min(1),
  limit: z.coerce.number().int().min(1).max(1000).default(100).optional(),
  offset: z.coerce.number().int().min(0).default(0).optional(),
  cursor: z.string().optional(),
});

const CreateConversationSchema = z.strictObject({
  project_id: z.string().min(1),
  title: z.string().optional(),
  parent_commit_hash: z.string().optional(),
  position_x: z.number().optional(),
  position_y: z.number().optional(),
  metadata: z.record(z.string(), z.any()).optional(),
});

const UpdateConversationSchema = z.strictObject({
  title: z.string().optional(),
  visibility: ConversationVisibilitySchema.optional(),
  parent_commit_hash: z.string().nullable().optional(),
  position_x: z.number().optional(),
  position_y: z.number().optional(),
  metadata: z.record(z.string(), z.any()).optional(),
  provider: z.string().nullable().optional(),
  model: z.string().nullable().optional(),
});

const UpdateContextSchema = z.strictObject({
  selected_pin_ids: z.array(z.string()).nullable(),
});

const ContextManifestBaselineSchema = z.object({
  commit_hash: z.string().nullable(),
  branch: z.string().nullable(),
  message: z.string().nullable(),
  content: z.unknown().nullable(),
  source: z.enum(['parent_commit', 'none']),
  source_conversation_id: z.string().nullable(),
  node_count: z.number(),
  relation_count: z.number(),
});

const ContextManifestReferenceSchema = z.object({
  type: z.enum(['conversation', 'conversation_turn', 'leaf', 'import']),
  id: z.string(),
  pin_id: z.string(),
  included: z.boolean(),
  title: z.string().optional(),
});

const ContextManifestFeedbackSchema = z.object({
  type: z.enum(['leaf_assertion', 'runner_assertion']),
  id: z.string(),
  parent_ref_id: z.string(),
  pin_id: z.string(),
  selected: z.boolean(),
  included: z.boolean(),
  passed: z.boolean().optional(),
  details: z.string().optional(),
  lesson: z.string().optional(),
});

const ContextManifestSourceItemSchema = z.object({
  id: z.string(),
  kind: z.enum([
    'baseline',
    'conversation',
    'conversation_turn',
    'leaf',
    'commit',
    'import',
    'file',
    'web',
    'result',
    'lesson',
  ]),
  role: z.enum(['baseline', 'evidence', 'guidance', 'provenance']),
  title: z.string(),
  pinned: z.boolean(),
  pinnable: z.boolean(),
  included: z.boolean(),
  readonly: z.boolean().optional(),
  pin_id: z.string().optional(),
  parent_source_id: z.string().optional(),
  token_estimate: z.number().optional(),
  metadata: z
    .record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()]))
    .optional(),
});

const ContextSourceSchema = z.object({
  type: z.enum(['commit', 'conversation', 'leaf', 'import']),
  id: z.string(),
  title: z.string().optional(),
});

const ConversationContextManifestSchema = z.object({
  conversation_id: z.string(),
  project_id: z.string(),
  baseline: ContextManifestBaselineSchema,
  references: z.array(ContextManifestReferenceSchema),
  feedback: z.array(ContextManifestFeedbackSchema),
  source_items: z.array(ContextManifestSourceItemSchema),
  chat_context_text: z.string(),
  extraction_context_text: z.string(),
  token_estimate: z.number(),
  sources: z.array(ContextSourceSchema),
});

// ─── Helper ───────────────────────────────────────────────────────────────────

const toApiConversation = (
  conv: {
    conversationId: string;
    projectId: string;
    title: string | null;
    alias: string | null;
    parentCommitHash: string | null;
    committedAs: string | null;
    committedAt: Date | null;
    commitTrackingStartedAt: Date | null;
    positionX: number | null;
    positionY: number | null;
    createdAt: Date;
    metadataJson: string | null;
    visibility: ConversationVisibility;
  },
  turnsCount?: number
) => ({
  conversation_id: conv.conversationId,
  project_id: conv.projectId,
  title: conv.title,
  alias: conv.alias,
  parent_commit_hash: conv.parentCommitHash,
  committed_as: conv.committedAs,
  committed_at: conv.committedAt?.toISOString() ?? null,
  position_x: conv.positionX,
  position_y: conv.positionY,
  created_at: conv.createdAt.toISOString(),
  metadata: conv.metadataJson ? JSON.parse(conv.metadataJson) : null,
  visibility: conv.visibility,
  ...(turnsCount === undefined
    ? {}
    : {
        turns_count: turnsCount,
        has_pending_changes: conv.commitTrackingStartedAt !== null && turnsCount > 0,
      }),
});

// ─── Routes ───────────────────────────────────────────────────────────────────

/**
 * GET /v1/conversations - List conversations
 *
 * Supports cursor-based pagination: pass `cursor` query parameter
 * (empty string for first page) to receive `{ items, next_cursor, has_more }` response.
 * Omit `cursor` for legacy offset/limit mode.
 */
const listConversationsRoute = createRoute({
  method: 'get',
  path: '/v1/conversations',
  tags: ['Conversations'],
  summary: 'List conversations for a project',
  request: {
    query: ListConversationsQuerySchema,
  },
  responses: {
    200: {
      description: 'List of conversations (cursor or offset mode)',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(
            z.union([
              CursorPageResponseSchema(ConversationWithTurnsSchema),
              z.object({
                conversations: z.array(ConversationWithTurnsSchema),
                project_id: z.string(),
                limit: z.number(),
                offset: z.number(),
              }),
            ])
          ),
        },
      },
    },
    400: {
      description: 'Validation error',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    500: {
      description: 'Server error',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

conversationRoutes.openapi(listConversationsRoute, async (c) => {
  const { project_id: projectId, cursor } = c.req.valid('query');
  const limit = Math.min(Math.max(c.req.valid('query').limit ?? 100, 1), 1000);
  const offset = Math.max(c.req.valid('query').offset ?? 0, 0);

  try {
    const db = await getDB();
    const accessResult = await assertProjectAccess(c, db, projectId);
    if (accessResult instanceof Response) return accessResult;

    // Cursor-based pagination mode
    if (cursor !== undefined) {
      const result = await findConversationsByProject(db, {
        projectId,
        cursor,
        limit,
        reader: conversationReader(c),
      });
      const turnCounts = await getConversationTurnCounts(
        db,
        result.items.map((conversation) => conversation.conversationId)
      );
      return c.json(
        {
          success: true as const,
          data: {
            items: result.items.map((conversation) =>
              toApiConversation(conversation, turnCounts.get(conversation.conversationId) ?? 0)
            ),
            next_cursor: result.next_cursor,
            has_more: result.has_more,
          },
        },
        200
      );
    }

    // Legacy offset/limit mode
    const convs = await findConversationsByProject(db, {
      projectId,
      limit,
      offset,
      reader: conversationReader(c),
    });
    const turnCounts = await getConversationTurnCounts(
      db,
      convs.map((conversation) => conversation.conversationId)
    );
    return c.json(
      {
        success: true as const,
        data: {
          conversations: convs.map((conversation) =>
            toApiConversation(conversation, turnCounts.get(conversation.conversationId) ?? 0)
          ),
          project_id: projectId,
          limit,
          offset,
        },
      },
      200
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return errorResponse(c, 'LIST_FAILED', message);
  }
});

/**
 * POST /v1/conversations - Create conversation
 */
const createConversationRoute = createRoute({
  method: 'post',
  path: '/v1/conversations',
  tags: ['Conversations'],
  summary: 'Create a new conversation',
  request: {
    body: {
      content: { 'application/json': { schema: CreateConversationSchema } },
      required: true,
    },
  },
  responses: {
    201: {
      description: 'Conversation created',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(ConversationSchema),
        },
      },
    },
    400: {
      description: 'Validation error',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Project not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    500: {
      description: 'Server error',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

conversationRoutes.openapi(createConversationRoute, async (c) => {
  const body = c.req.valid('json');

  try {
    const db = await getDB();
    const accessResult = await assertProjectAccess(c, db, body.project_id);
    if (accessResult instanceof Response) return accessResult;

    const conversation = await insertConversation(db, {
      projectId: body.project_id,
      title: body.title,
      parentCommitHash: body.parent_commit_hash,
      positionX: body.position_x,
      positionY: body.position_y,
      metadata: body.metadata,
      owner: workspaceOwnerFromContext(c),
    });

    const apiConversation = {
      conversation_id: conversation.conversationId,
      project_id: conversation.projectId,
      title: conversation.title,
      alias: conversation.alias,
      parent_commit_hash: conversation.parentCommitHash,
      committed_as: conversation.committedAs,
      committed_at: conversation.committedAt?.toISOString() ?? null,
      position_x: conversation.positionX,
      position_y: conversation.positionY,
      created_at: conversation.createdAt.toISOString(),
      metadata: conversation.metadataJson ? JSON.parse(conversation.metadataJson) : null,
      visibility: conversation.visibility,
    };

    return c.json({ success: true as const, data: apiConversation }, 201);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return errorResponse(c, 'CREATE_FAILED', message);
  }
});

/**
 * GET /v1/conversations/:id - Get conversation with turn count
 */
const getConversationRoute = createRoute({
  method: 'get',
  path: '/v1/conversations/{id}',
  tags: ['Conversations'],
  summary: 'Get a conversation with turn count',
  request: {
    params: IdParamSchema,
  },
  responses: {
    200: {
      description: 'Conversation with turn count',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(ConversationWithTurnsSchema),
        },
      },
    },
    404: {
      description: 'Not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    500: {
      description: 'Server error',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

conversationRoutes.openapi(getConversationRoute, async (c) => {
  const { id: conversationId } = c.req.valid('param');

  try {
    const db = await getDB();
    const conversation = await findConversationById(db, conversationId);

    if (!conversation) {
      return errorResponse(c, 'NOT_FOUND', `Conversation ${conversationId} not found`);
    }
    const accessResult = await assertProjectAccess(c, db, conversation.projectId);
    if (accessResult instanceof Response) return accessResult;

    const turnsCount = await getConversationTurnCount(db, conversationId);

    const apiConversation = {
      conversation_id: conversation.conversationId,
      project_id: conversation.projectId,
      title: conversation.title,
      alias: conversation.alias,
      parent_commit_hash: conversation.parentCommitHash,
      committed_as: conversation.committedAs,
      committed_at: conversation.committedAt?.toISOString() ?? null,
      has_pending_changes: conversation.commitTrackingStartedAt !== null && turnsCount > 0,
      position_x: conversation.positionX,
      position_y: conversation.positionY,
      created_at: conversation.createdAt.toISOString(),
      metadata: conversation.metadataJson ? JSON.parse(conversation.metadataJson) : null,
      visibility: conversation.visibility,
      turns_count: turnsCount,
    };

    return c.json({ success: true as const, data: apiConversation }, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return errorResponse(c, 'GET_FAILED', message);
  }
});

/**
 * PUT /v1/conversations/:id - Update conversation
 */
const updateConversationRoute = createRoute({
  method: 'put',
  path: '/v1/conversations/{id}',
  tags: ['Conversations'],
  summary: 'Update a conversation',
  request: {
    params: IdParamSchema,
    body: {
      content: { 'application/json': { schema: UpdateConversationSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated conversation',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(ConversationWithModelSchema),
        },
      },
    },
    400: {
      description: 'Validation error',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    500: {
      description: 'Server error',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

conversationRoutes.openapi(updateConversationRoute, async (c) => {
  const { id: conversationId } = c.req.valid('param');
  const body = c.req.valid('json');
  const canonicalModel = body.model == null ? body.model : getCanonicalModelId(body.model);

  // Validate model against catalog if provided
  if (body.model != null && !canonicalModel) {
    return c.json(
      {
        success: false as const,
        error: { code: 'INVALID_MODEL', message: `Unknown model: ${body.model}` },
      },
      400
    );
  }

  try {
    const db = await getDB();
    const existing = await findConversationById(db, conversationId);
    if (!existing) {
      return errorResponse(c, 'NOT_FOUND', `Conversation ${conversationId} not found`);
    }
    const accessResult = await assertProjectAccess(c, db, existing.projectId);
    if (accessResult instanceof Response) return accessResult;

    const conversation = await updateConversation(db, conversationId, {
      title: body.title,
      visibility: body.visibility,
      parentCommitHash: body.parent_commit_hash,
      positionX: body.position_x,
      positionY: body.position_y,
      metadata: body.metadata,
      provider: body.provider,
      model: canonicalModel,
    });

    if (!conversation) {
      return errorResponse(c, 'NOT_FOUND', `Conversation ${conversationId} not found`);
    }

    const apiConversation = {
      conversation_id: conversation.conversationId,
      project_id: conversation.projectId,
      title: conversation.title,
      alias: conversation.alias,
      parent_commit_hash: conversation.parentCommitHash,
      committed_as: conversation.committedAs,
      committed_at: conversation.committedAt?.toISOString() ?? null,
      position_x: conversation.positionX,
      position_y: conversation.positionY,
      created_at: conversation.createdAt.toISOString(),
      metadata: conversation.metadataJson ? JSON.parse(conversation.metadataJson) : null,
      visibility: conversation.visibility,
      provider: conversation.provider ?? null,
      model: conversation.model ?? null,
    };

    return c.json({ success: true as const, data: apiConversation }, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return errorResponse(c, 'UPDATE_FAILED', message);
  }
});

/**
 * DELETE /v1/conversations/:id - Delete conversation
 */
const deleteConversationRoute = createRoute({
  method: 'delete',
  path: '/v1/conversations/{id}',
  tags: ['Conversations'],
  summary: 'Delete a conversation',
  request: {
    params: IdParamSchema,
    query: z.object({ workspace_id: z.string().min(1).optional() }),
  },
  responses: {
    200: {
      description: 'Deleted successfully',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(
            z.object({
              deleted: z.literal(true),
              conversation_id: z.string(),
              previous_workspace_revision: z.number().int().optional(),
              workspace_revision: z.number().int().optional(),
            })
          ),
        },
      },
    },
    404: {
      description: 'Not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    409: {
      description: 'Conversation is retained by immutable history',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    500: {
      description: 'Server error',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

conversationRoutes.openapi(deleteConversationRoute, async (c) => {
  const { id: conversationId } = c.req.valid('param');

  try {
    const db = await getDB();
    const conversation = await findConversationById(db, conversationId);
    if (!conversation) {
      return errorResponse(c, 'NOT_FOUND', `Conversation ${conversationId} not found`);
    }

    const accessResult = await assertProjectAccess(c, db, conversation.projectId);
    if (accessResult instanceof Response) return accessResult;

    const { workspace_id: workspaceId } = c.req.valid('query');
    const owner = workspaceOwnerFromContext(c);
    const receipt = await deleteConversationAndUnlinkSources(
      db,
      conversation.projectId,
      conversationId,
      workspaceId && (owner || isAuthenticationDisabled()) ? { workspaceId, owner } : undefined
    );

    if (!receipt) {
      return errorResponse(c, 'NOT_FOUND', `Conversation ${conversationId} not found`);
    }

    return c.json(
      {
        success: true as const,
        data: { deleted: true as const, conversation_id: conversationId, ...receipt },
      },
      200
    );
  } catch (err) {
    if (err instanceof ConversationHistoryReferencedError) {
      return errorResponse(c, 'CONFLICT', err.message);
    }
    const message = err instanceof Error ? err.message : 'Unknown error';
    return errorResponse(c, 'DELETE_FAILED', message);
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// Conversation Context Endpoints (V4)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * GET /v1/conversations/:id/context - Get context config
 *
 * Returns the conversation's context configuration.
 * null response means using default (all project pins).
 */
const getContextRoute = createRoute({
  method: 'get',
  path: '/v1/conversations/{id}/context',
  tags: ['Conversations'],
  summary: 'Get conversation context config',
  request: {
    params: IdParamSchema,
  },
  responses: {
    200: {
      description: 'Context config (null = using default)',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(z.unknown()),
        },
      },
    },
    404: {
      description: 'Not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    500: {
      description: 'Server error',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

conversationRoutes.openapi(getContextRoute, async (c) => {
  const { id: conversationId } = c.req.valid('param');

  try {
    const db = await getDB();

    // Verify conversation exists
    const conversation = await findConversationById(db, conversationId);
    if (!conversation) {
      return errorResponse(c, 'NOT_FOUND', `Conversation ${conversationId} not found`);
    }
    const accessResult = await assertProjectAccess(c, db, conversation.projectId);
    if (accessResult instanceof Response) return accessResult;

    // Get context config (null = using default, all pins)
    const context = await getConversationContext(db, conversationId);

    // Return null if no custom context configured (using default)
    return c.json({ success: true as const, data: context }, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return c.json({ success: false as const, error: { code: 'GET_CONTEXT_FAILED', message } }, 500);
  }
});

/**
 * PUT /v1/conversations/:id/context - Update context config
 *
 * Sets which pins to include in this conversation's context.
 * - no context row: no project pins
 * - null: use all project pins
 * - []: no pins
 * - [...ids]: specific pins only
 */
const updateContextRoute = createRoute({
  method: 'put',
  path: '/v1/conversations/{id}/context',
  tags: ['Conversations'],
  summary: 'Update conversation context config',
  request: {
    params: IdParamSchema,
    body: {
      content: { 'application/json': { schema: UpdateContextSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'Updated context config',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(z.unknown()),
        },
      },
    },
    400: {
      description: 'Validation error',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    500: {
      description: 'Server error',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

conversationRoutes.openapi(updateContextRoute, async (c) => {
  const { id: conversationId } = c.req.valid('param');
  const body = c.req.valid('json');

  try {
    const db = await getDB();

    // Verify conversation exists
    const conversation = await findConversationById(db, conversationId);
    if (!conversation) {
      return errorResponse(c, 'NOT_FOUND', `Conversation ${conversationId} not found`);
    }
    const accessResult = await assertProjectAccess(c, db, conversation.projectId);
    if (accessResult instanceof Response) return accessResult;

    // Set context config (upsert)
    const context = await setConversationContext(db, conversationId, body.selected_pin_ids ?? null);

    return c.json({ success: true as const, data: context }, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return c.json({ success: false as const, error: { code: 'SET_CONTEXT_FAILED', message } }, 500);
  }
});

/**
 * GET /v1/conversations/:id/context-manifest - Get structured context manifest
 *
 * Returns the conversation's fully assembled context manifest, including the
 * parent baseline, references, selected feedback, chat text, extraction text,
 * token estimate, and sources.
 */
const getContextManifestRoute = createRoute({
  method: 'get',
  path: '/v1/conversations/{id}/context-manifest',
  tags: ['Conversations'],
  summary: 'Get structured conversation context manifest',
  request: {
    params: IdParamSchema,
  },
  responses: {
    200: {
      description: 'Structured context manifest',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(ConversationContextManifestSchema),
        },
      },
    },
    404: {
      description: 'Not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    500: {
      description: 'Server error',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

conversationRoutes.openapi(getContextManifestRoute, async (c) => {
  const { id: conversationId } = c.req.valid('param');

  try {
    const db = await getDB();
    const conversation = await findConversationById(db, conversationId);
    if (!conversation) {
      return errorResponse(c, 'NOT_FOUND', `Conversation ${conversationId} not found`);
    }
    const accessResult = await assertProjectAccess(c, db, conversation.projectId);
    if (accessResult instanceof Response) return accessResult;

    const manifest = await buildConversationContextManifest(db, conversationId);
    return c.json({ success: true as const, data: manifest }, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return c.json(
      {
        success: false as const,
        error: { code: 'GET_CONTEXT_MANIFEST_FAILED', message },
      },
      500
    );
  }
});

/**
 * GET /v1/conversations/:id/memory - Get built memory string
 *
 * Returns the assembled context string for LLM consumption.
 * Includes text, token estimate, and sources.
 */
const getMemoryRoute = createRoute({
  method: 'get',
  path: '/v1/conversations/{id}/memory',
  tags: ['Conversations'],
  summary: 'Get built memory / context string for LLM consumption',
  request: {
    params: IdParamSchema,
  },
  responses: {
    200: {
      description: 'Built context object',
      content: {
        'application/json': {
          schema: GetConversationMemoryResponse,
        },
      },
    },
    404: {
      description: 'Not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    500: {
      description: 'Server error',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

conversationRoutes.openapi(getMemoryRoute, async (c) => {
  const { id: conversationId } = c.req.valid('param');

  try {
    const db = await getDB();
    const conversation = await findConversationById(db, conversationId);
    if (!conversation) {
      return errorResponse(c, 'NOT_FOUND', `Conversation ${conversationId} not found`);
    }
    const accessResult = await assertProjectAccess(c, db, conversation.projectId);
    if (accessResult instanceof Response) return accessResult;

    const manifest = await buildConversationContextManifest(db, conversationId);

    const data = ConversationMemorySchema.parse({
      text: manifest.chat_context_text,
      token_estimate: manifest.token_estimate,
      sources: manifest.sources,
    });

    return c.json(
      {
        success: true as const,
        data,
      },
      200
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return c.json({ success: false as const, error: { code: 'GET_MEMORY_FAILED', message } }, 500);
  }
});

// ============================================================
// PATCH /v1/conversations/:conversation_id/rename
// ============================================================

const RenameRequestSchema = z.strictObject({
  alias: z.string().min(1).max(64),
});

const renameRoute = createRoute({
  method: 'patch',
  path: '/v1/conversations/{conversation_id}/rename',
  tags: ['Conversations'],
  summary: 'Rename a conversation (set or replace its alias)',
  description:
    'Sets the alias of a conversation. Aliases must match ^[a-z][a-z0-9_]{0,63}$ ' +
    'and are unique within a project. Emits a conversation.renamed event.',
  request: {
    params: z.object({ conversation_id: z.string() }),
    body: { content: { 'application/json': { schema: RenameRequestSchema } } },
  },
  responses: {
    200: {
      description: 'Conversation renamed',
      content: { 'application/json': { schema: SuccessResponseSchema(ConversationSchema) } },
    },
    400: {
      description: 'Invalid alias format',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Conversation not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    409: {
      description: 'Alias already taken in this project',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

conversationRoutes.openapi(renameRoute, async (c) => {
  const { conversation_id } = c.req.valid('param');
  const { alias } = c.req.valid('json');

  const db = await getDB();
  const existing = await findConversationById(db, conversation_id);
  if (!existing) {
    return errorResponse(c, 'CONVERSATION_NOT_FOUND', `Conversation not found: ${conversation_id}`);
  }
  const accessResult = await assertProjectAccess(c, db, existing.projectId);
  if (accessResult instanceof Response) return accessResult;

  try {
    await renameConversation(db, conversation_id, alias);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    if (message.includes('Invalid alias format')) {
      return errorResponse(c, 'INVALID_REQUEST', message);
    }
    if (hasDbErrorCode(err, '23505')) {
      return c.json(
        {
          success: false as const,
          error: {
            code: 'ALIAS_TAKEN',
            message: `Alias '${alias}' is already taken in this project`,
          },
        },
        409
      );
    }
    return errorResponse(c, 'INTERNAL_ERROR', message);
  }

  const updated = await findConversationById(db, conversation_id);
  if (!updated) {
    return errorResponse(c, 'INTERNAL_ERROR', 'Conversation disappeared during rename');
  }

  return c.json({ success: true as const, data: toApiConversation(updated) }, 200);
});
