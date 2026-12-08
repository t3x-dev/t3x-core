import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  ConfirmContentSnapshotSchema,
  ContentSnapshotPreviewInputSchema,
  ContentSnapshotReceiptSchema,
  ManagedContentPageSchema,
  PublicContentPageSchema,
  PublicContentSnapshotSchema,
} from '@t3x-dev/api-client';
import { confirmContentPublication, StaleContentPreviewError } from '@t3x-dev/application';
import {
  type AnyDB,
  decodeCursor,
  findNamespaceById,
  listManagedContentSnapshots,
  listPublicContentSnapshots,
  listYSchemaCatalogReleases,
  lockCollaborationNamespace,
  projects,
  readPublicContentSnapshot,
  saveContentSnapshot,
  updateContentSnapshotMetadata,
  withdrawContentSnapshot,
} from '@t3x-dev/storage';
import { and, eq, isNull } from 'drizzle-orm';
import type { Context } from 'hono';
import { isAuthenticationDisabled } from '../lib/auth-config';
import { prepareContentSnapshot } from '../lib/content-snapshot-preview';
import { getDB } from '../lib/db';
import { errorResponse, zodErrorHook } from '../lib/errors';
import { assertNamespaceAccess } from '../lib/namespace-access';
import { assertProjectAccess } from '../lib/project-access';
import { getRequestPrincipal, localDevelopmentRequestPrincipal } from '../lib/request-principal';
import { resolveStudioSource } from '../lib/schema-studio';
import { ErrorResponseSchema, SuccessResponseSchema } from '../schemas/common';
import { contentSnapshotBodyDocument } from '../schemas/content-snapshot-body';

export const contentSnapshotRoutes = new OpenAPIHono({ defaultHook: zodErrorHook });
const id = z.string().min(1).max(200);
const paging = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(24),
  cursor: z
    .string()
    .max(2048)
    .refine((value) => {
      if (!value) return true;
      try {
        decodeCursor(value);
        return true;
      } catch {
        return false;
      }
    }, 'Invalid cursor')
    .optional(),
});
const errorContent = { 'application/json': { schema: ErrorResponseSchema } };
const errors = {
  400: { description: 'Invalid request or unsupported Content', content: errorContent },
  403: { description: 'Publishing namespace authority required' },
  404: { description: 'Content or source unavailable', content: errorContent },
  409: { description: 'Preview changed', content: errorContent },
};
const receiptResponse = {
  ...errors,
  200: {
    description: 'Publication status',
    content: {
      'application/json': { schema: SuccessResponseSchema(ContentSnapshotReceiptSchema) },
    },
  },
};
const confirmRoute = createRoute({
  method: 'post',
  path: '/v1/projects/{projectId}/content-snapshots',
  tags: ['Content'],
  summary: 'Confirm an exact preview as an independent public Content snapshot',
  request: {
    params: z.object({ projectId: id }),
    body: {
      required: true,
      content: { 'application/json': { schema: ConfirmContentSnapshotSchema } },
    },
  },
  responses: receiptResponse,
});
const withdrawRoute = createRoute({
  method: 'post',
  path: '/v1/namespaces/{id}/content-snapshots/{snapshotId}/withdraw',
  tags: ['Content'],
  summary: 'Withdraw a snapshot using the current publishing namespace authority',
  request: { params: z.object({ id, snapshotId: id }) },
  responses: receiptResponse,
});
const updateMetadataRoute = createRoute({
  method: 'patch',
  path: '/v1/namespaces/{id}/content-snapshots/{snapshotId}',
  tags: ['Content'],
  summary: 'Edit public presentation metadata of a published Content snapshot',
  request: {
    params: z.object({ id, snapshotId: id }),
    body: {
      required: true,
      content: {
        'application/json': {
          schema: ContentSnapshotPreviewInputSchema.omit({ commitDigest: true }),
        },
      },
    },
  },
  responses: receiptResponse,
});
const managedRoute = createRoute({
  method: 'get',
  path: '/v1/namespaces/{id}/content-snapshots',
  tags: ['Content'],
  summary: 'List Content managed by this publishing namespace',
  request: { params: z.object({ id }), query: paging },
  responses: {
    ...errors,
    200: {
      description: 'Managed snapshots',
      content: { 'application/json': { schema: SuccessResponseSchema(ManagedContentPageSchema) } },
    },
  },
});
const publicDetailRoute = createRoute({
  method: 'get',
  path: '/v1/public/explore/content/{snapshotId}',
  tags: ['Explore'],
  summary: 'Read one published Content snapshot independently of the source repository',
  request: { params: z.object({ snapshotId: id }) },
  responses: {
    ...errors,
    200: {
      description: 'Published snapshot',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(
            PublicContentSnapshotSchema.extend({ body: contentSnapshotBodyDocument })
          ),
        },
      },
    },
  },
});
const publicListRoute = createRoute({
  method: 'get',
  path: '/v1/public/explore/content',
  tags: ['Explore'],
  summary: 'Search published Content summaries',
  request: {
    query: paging.extend({
      q: z.string().trim().max(200).optional(),
      tag: z.string().trim().max(64).optional(),
      projectId: id.optional(),
    }),
  },
  responses: {
    ...errors,
    200: {
      description: 'Snapshot summaries',
      content: { 'application/json': { schema: SuccessResponseSchema(PublicContentPageSchema) } },
    },
  },
});

async function requireContentManager(c: Context, db: AnyDB, namespaceId: string) {
  const space = await findNamespaceById(db, namespaceId);
  if (!space) return errorResponse(c, 'NOT_FOUND', 'Publishing namespace unavailable');
  return assertNamespaceAccess(c, db, space, 'content:manage');
}

function actor(c: Context) {
  return (
    getRequestPrincipal(c) ??
    (isAuthenticationDisabled() ? localDevelopmentRequestPrincipal() : null)
  )?.actor.id;
}

contentSnapshotRoutes.openapi(confirmRoute, async (c) => {
  c.header('Cache-Control', 'private, no-store');
  const { projectId } = c.req.valid('param');
  const { previewDigest, ...input } = c.req.valid('json');
  const publishedBy = actor(c);
  if (!publishedBy) return errorResponse(c, 'FORBIDDEN', 'A publishing actor is required');
  const db = await getDB();
  return db.transaction(async (tx) => {
    const writer = tx as AnyDB;
    const project = await assertProjectAccess(c, writer, projectId, 'project:read');
    if (project instanceof Response) return project;
    if (!project.namespaceId)
      return errorResponse(c, 'FORBIDDEN', 'A publishing namespace is required');
    const denied = await requireContentManager(c, writer, project.namespaceId);
    if (denied) return denied;
    // Role changes, repository transfers and Content commands serialize on the publishing space.
    await lockCollaborationNamespace(writer, project.namespaceId);
    const [locked] = await tx
      .select({ id: projects.projectId })
      .from(projects)
      .where(
        and(
          eq(projects.projectId, projectId),
          eq(projects.namespaceId, project.namespaceId),
          isNull(projects.deletedAt)
        )
      )
      .for('share');
    if (!locked) return errorResponse(c, 'CONFLICT', 'The source changed. Refresh the preview.');
    const prepared = await prepareContentSnapshot(c, writer, projectId, input);
    if (prepared instanceof Response) return prepared;
    try {
      const record = confirmContentPublication(prepared, previewDigest, publishedBy);
      const data = await saveContentSnapshot(writer, record);
      return c.json({ success: true as const, data }, 200);
    } catch (error) {
      if (error instanceof StaleContentPreviewError)
        return errorResponse(c, 'CONFLICT', error.message);
      throw error;
    }
  });
});

contentSnapshotRoutes.openapi(withdrawRoute, async (c) => {
  c.header('Cache-Control', 'private, no-store');
  const { id: namespaceId, snapshotId } = c.req.valid('param');
  const withdrawnBy = actor(c);
  if (!withdrawnBy) return errorResponse(c, 'FORBIDDEN', 'A withdrawing actor is required');
  const db = await getDB();
  return db.transaction(async (tx) => {
    const writer = tx as AnyDB;
    const space = await findNamespaceById(writer, namespaceId);
    if (!space) return errorResponse(c, 'NOT_FOUND', 'Publishing namespace unavailable');
    await lockCollaborationNamespace(writer, namespaceId);
    const denied = await assertNamespaceAccess(c, writer, space, 'content:manage');
    if (denied) return denied;
    const data = await withdrawContentSnapshot(writer, namespaceId, snapshotId, withdrawnBy);
    return data
      ? c.json({ success: true as const, data }, 200)
      : errorResponse(c, 'NOT_FOUND', 'Snapshot unavailable in this namespace');
  });
});

contentSnapshotRoutes.openapi(updateMetadataRoute, async (c) => {
  c.header('Cache-Control', 'private, no-store');
  const { id: namespaceId, snapshotId } = c.req.valid('param');
  const input = c.req.valid('json');
  const db = await getDB();
  return db.transaction(async (tx) => {
    const writer = tx as AnyDB;
    const space = await findNamespaceById(writer, namespaceId);
    if (!space) return errorResponse(c, 'NOT_FOUND', 'Publishing namespace unavailable');
    await lockCollaborationNamespace(writer, namespaceId);
    const denied = await assertNamespaceAccess(c, writer, space, 'content:manage');
    if (denied) return denied;
    const data = await updateContentSnapshotMetadata(writer, namespaceId, snapshotId, input);
    return data
      ? c.json({ success: true as const, data }, 200)
      : errorResponse(c, 'NOT_FOUND', 'Published snapshot unavailable in this namespace');
  });
});

contentSnapshotRoutes.openapi(managedRoute, async (c) => {
  c.header('Cache-Control', 'private, no-store');
  const { id: namespaceId } = c.req.valid('param');
  const db = await getDB();
  const denied = await requireContentManager(c, db, namespaceId);
  if (denied) return denied;
  const data = await listManagedContentSnapshots(db, namespaceId, c.req.valid('query'));
  return c.json({ success: true as const, data }, 200);
});

contentSnapshotRoutes.openapi(publicDetailRoute, async (c) => {
  c.header('Cache-Control', 'private, no-store');
  const db = await getDB();
  const row = await readPublicContentSnapshot(db, c.req.valid('param').snapshotId);
  if (!row) return errorResponse(c, 'NOT_FOUND', 'Public Content unavailable');
  const ref = row.schemaRelease;
  if (ref) {
    const publicRelease = await listYSchemaCatalogReleases(db, {
      registry_only: true,
      canonical_name: ref.canonicalName,
      exact_version: ref.version,
      exact_hash: ref.artifactHash,
      limit: 1,
    });
    if (
      !publicRelease.items.length ||
      !(await resolveStudioSource(c, db, { sourceProjectId: null, ...ref }))
    )
      row.schemaRelease = null;
  }
  return c.json({ success: true as const, data: PublicContentSnapshotSchema.parse(row) }, 200);
});

contentSnapshotRoutes.openapi(publicListRoute, async (c) => {
  c.header('Cache-Control', 'private, no-store');
  const data = await listPublicContentSnapshots(await getDB(), c.req.valid('query'));
  return c.json({ success: true as const, data }, 200);
});
