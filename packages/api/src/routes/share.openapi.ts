/**
 * Share Link Routes with OpenAPI
 *
 * Endpoints:
 * - POST   /v1/share                - Create a share link
 * - GET    /v1/share/:token         - Resolve a share link (public, no auth)
 * - DELETE /v1/share/:id            - Revoke a share link
 * - GET    /v1/share/entity/:type/:id - List share links for an entity
 */

import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { exportCommittedState } from '@t3x-dev/application';
import {
  createShareToken,
  findProjectById,
  findShareTokenById,
  findShareTokenByToken,
  findShareTokensByEntity,
  getComparison,
  getRun,
  getVerifiedTransitionCommitGraph,
  listPageDesigns,
  revokeShareToken,
} from '@t3x-dev/storage';
import { getDB } from '../lib/db';
import { errorResponse, zodErrorHook } from '../lib/errors';
import { arrangeAsWritten } from '../lib/field-order';
import { fillSavedDesign, pagesWithOrigins } from '../lib/page-design';
import {
  assertProjectAccess,
  assertRepositoryCommitAccess,
  getUserId,
} from '../lib/project-access';
import { sharedComparison, sharedRun } from '../lib/shared-entity';
import { pinoLogger } from '../middleware/logger';
import { ErrorResponseSchema, SuccessResponseSchema } from '../schemas/common';
import {
  CreateShareLinkRequest,
  ShareLinkResponse,
  ShareResolveResponse,
} from '../schemas/share-contracts';

export const shareRoutes = new OpenAPIHono({
  defaultHook: zodErrorHook,
});

// ============================================================
// POST /v1/share — Create share link
// ============================================================

const createShareRoute = createRoute({
  method: 'post',
  path: '/v1/share',
  tags: ['Share'],
  summary: 'Create a share link',
  description: 'Creates a public share link for a commit, run or comparison.',
  request: {
    body: {
      content: {
        'application/json': {
          schema: CreateShareLinkRequest,
        },
      },
    },
  },
  responses: {
    201: {
      description: 'Share link created',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(ShareLinkResponse),
        },
      },
    },
    404: {
      description: 'Entity not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

shareRoutes.openapi(createShareRoute, async (c) => {
  const body = c.req.valid('json');

  try {
    const db = await getDB();

    // Verify entity exists and get project_id
    let projectId: string | undefined;

    if (body.entity_type === 'run') {
      const run = await getRun(db, body.entity_id);
      if (!run) {
        return errorResponse(c, 'SHARE_ENTITY_NOT_FOUND', `Run not found: ${body.entity_id}`);
      }
      projectId = run.projectId ?? undefined;
    } else if (body.entity_type === 'comparison') {
      const comparison = await getComparison(db, body.entity_id);
      if (!comparison) {
        return errorResponse(
          c,
          'SHARE_ENTITY_NOT_FOUND',
          `Comparison not found: ${body.entity_id}`
        );
      }
      projectId = comparison.projectId || undefined;
    } else if (body.entity_type === 'commit') {
      const commitProjectId = await assertRepositoryCommitAccess(
        c,
        db,
        body.entity_id,
        body.project_id
      );
      if (commitProjectId instanceof Response) return commitProjectId;
      projectId = commitProjectId;
    }

    if (!projectId) {
      return errorResponse(c, 'SHARE_ENTITY_NOT_FOUND', `Entity not found: ${body.entity_id}`);
    }

    // Verify project access
    if (body.entity_type !== 'commit') {
      const accessResult = await assertProjectAccess(c, db, projectId);
      if (accessResult instanceof Response) return accessResult;
    }

    const shareToken = await createShareToken(db, {
      // biome-ignore lint/suspicious/noExplicitAny: generic error handler
      entity_type: body.entity_type as any,
      entity_id: body.entity_id,
      project_id: projectId,
      created_by: getUserId(c),
      expires_at: body.expires_in_hours
        ? new Date(Date.now() + body.expires_in_hours * 3_600_000)
        : undefined,
    });

    return c.json(
      {
        success: true as const,
        data: shareToken,
      },
      201
    );
  } catch (err) {
    pinoLogger.error({ err }, 'error creating share link');
    return errorResponse(c, 'CREATE_FAILED', 'Failed to create share link');
  }
});

// ============================================================
// GET /v1/share/:token — Resolve share link (PUBLIC)
// ============================================================

const resolveShareRoute = createRoute({
  method: 'get',
  path: '/v1/share/{token}',
  tags: ['Share'],
  summary: 'Resolve a share link',
  description:
    'Returns the shared entity data. This endpoint is public (no authentication required).',
  request: {
    params: z.object({
      token: z.string().min(1),
    }),
  },
  responses: {
    200: {
      description: 'Shared entity data',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(ShareResolveResponse),
        },
      },
    },
    404: {
      description: 'Share link not found or expired',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

shareRoutes.openapi(resolveShareRoute, async (c) => {
  const { token } = c.req.valid('param');

  try {
    const db = await getDB();
    const shareToken = await findShareTokenByToken(db, token);

    if (!shareToken) {
      return errorResponse(c, 'SHARE_TOKEN_NOT_FOUND', 'Share link not found or expired');
    }

    // A deleted project stops every link it gave out.
    const project = await findProjectById(db, shareToken.project_id);
    if (!project) {
      return errorResponse(c, 'SHARE_TOKEN_NOT_FOUND', 'Share link not found or expired');
    }

    // Fetch the entity based on type
    let entity: unknown;
    let page: string | undefined;

    const entityType = shareToken.entity_type as string;
    if (entityType === 'run') {
      const run = await getRun(db, shareToken.entity_id);
      entity = run && sharedRun(run);
    } else if (entityType === 'comparison') {
      const comparison = await getComparison(db, shareToken.entity_id);
      entity = comparison && sharedComparison(comparison);
    } else if (entityType === 'commit') {
      const digest = shareToken.entity_id;
      const graph = await getVerifiedTransitionCommitGraph(db, project.projectId, digest);
      if (graph) {
        // Readers get the values only: no author, message or earlier version.
        entity = { digest };
        const design = (await listPageDesigns(db, project.projectId)).find(
          ({ status }) => status === 'approved'
        );
        const filled = design && fillSavedDesign(design, digest, graph, project.name);
        const pages =
          filled &&
          (await pagesWithOrigins(db, {
            projectId: project.projectId,
            source: design.source,
            commitDigest: digest,
            graph,
            title: project.name,
            filled,
          }));
        page =
          pages?.page ??
          exportCommittedState({
            commitDigest: digest,
            commit: graph.commit,
            state: graph.state,
            format: 'html',
            title: project.name,
            arrange: await arrangeAsWritten(db, project.projectId),
          }).content;
      }
    } else {
      return errorResponse(c, 'SHARE_ENTITY_NOT_FOUND', 'Unsupported entity type');
    }

    if (!entity) {
      return errorResponse(c, 'SHARE_ENTITY_NOT_FOUND', 'Shared entity no longer exists');
    }

    return c.json({
      success: true as const,
      data: {
        token_info: { ...shareToken, created_by: null },
        entity,
        page,
      },
    });
  } catch (err) {
    pinoLogger.error({ err }, 'error resolving share link');
    return errorResponse(c, 'GET_FAILED', 'Failed to resolve share link');
  }
});

// ============================================================
// DELETE /v1/share/:id — Revoke share link
// ============================================================

const revokeShareRoute = createRoute({
  method: 'delete',
  path: '/v1/share/{id}',
  tags: ['Share'],
  summary: 'Revoke a share link',
  description: 'Revokes a share link. The link will no longer resolve.',
  request: {
    params: z.object({
      id: z.string().min(1),
    }),
  },
  responses: {
    200: {
      description: 'Share link revoked',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(ShareLinkResponse),
        },
      },
    },
    404: {
      description: 'Share link not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

shareRoutes.openapi(revokeShareRoute, async (c) => {
  const { id } = c.req.valid('param');

  try {
    const db = await getDB();
    const existing = await findShareTokenById(db, id);

    if (!existing) {
      return errorResponse(c, 'SHARE_TOKEN_NOT_FOUND', `Share link not found: ${id}`);
    }

    // Verify project access
    const accessResult = await assertProjectAccess(c, db, existing.project_id);
    if (accessResult instanceof Response) return accessResult;

    const revoked = await revokeShareToken(db, id);
    if (!revoked) {
      return errorResponse(c, 'DELETE_FAILED', 'Failed to revoke share link');
    }

    return c.json({
      success: true as const,
      data: revoked,
    });
  } catch (err) {
    pinoLogger.error({ err }, 'error revoking share link');
    return errorResponse(c, 'DELETE_FAILED', 'Failed to revoke share link');
  }
});

// ============================================================
// GET /v1/share/entity/:type/:id — List share links for entity
// ============================================================

const listShareRoute = createRoute({
  method: 'get',
  path: '/v1/share/entity/{entityType}/{entityId}',
  tags: ['Share'],
  summary: 'List share links for an entity',
  description: 'Returns the active share links for an entity, in projects the caller can read.',
  request: {
    params: z.object({
      entityType: z
        .enum(['run', 'comparison', 'commit'])
        .openapi({ description: 'Type of shared entity' }),
      entityId: z.string().min(1),
    }),
  },
  responses: {
    200: {
      description: 'List of share links',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(z.array(ShareLinkResponse)),
        },
      },
    },
  },
});

shareRoutes.openapi(listShareRoute, async (c) => {
  const { entityType, entityId } = c.req.valid('param');

  try {
    const db = await getDB();
    const tokens = await findShareTokensByEntity(db, entityType, entityId);
    const readable = new Map<string, boolean>();
    for (const { project_id: projectId } of tokens) {
      if (readable.has(projectId)) continue;
      readable.set(projectId, !((await assertProjectAccess(c, db, projectId)) instanceof Response));
    }

    return c.json({
      success: true as const,
      data: tokens.filter((token) => readable.get(token.project_id)),
    });
  } catch (err) {
    pinoLogger.error({ err }, 'error listing share links');
    return errorResponse(c, 'LIST_FAILED', 'Failed to list share links');
  }
});
