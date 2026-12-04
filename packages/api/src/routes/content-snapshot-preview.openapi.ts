import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  ContentSnapshotPreviewInputSchema,
  ContentSnapshotPreviewSchema,
  ContentSnapshotPublicationSchema,
} from '@t3x-dev/api-client';
import { prepareContentSnapshot } from '../lib/content-snapshot-preview';
import { getDB } from '../lib/db';
import { zodErrorHook } from '../lib/errors';
import { ErrorResponseSchema, SuccessResponseSchema } from '../schemas/common';
import { contentSnapshotBodyDocument } from '../schemas/content-snapshot-body';

export const contentSnapshotPreviewRoutes = new OpenAPIHono({ defaultHook: zodErrorHook });
const errorContent = { 'application/json': { schema: ErrorResponseSchema } };
const previewDocument = ContentSnapshotPreviewSchema.extend({
  publication: ContentSnapshotPublicationSchema.extend({ body: contentSnapshotBodyDocument }),
});
const route = createRoute({
  method: 'post',
  path: '/v1/projects/{projectId}/content-snapshots/preview',
  tags: ['Content'],
  summary: 'Preview the complete public body and eligible links for an exact committed State',
  request: {
    params: z.object({ projectId: z.string().min(1) }),
    body: {
      required: true,
      content: { 'application/json': { schema: ContentSnapshotPreviewInputSchema } },
    },
  },
  responses: {
    200: {
      description: 'Publisher preview',
      content: {
        'application/json': { schema: SuccessResponseSchema(previewDocument) },
      },
    },
    400: {
      description: 'Invalid metadata or unsupported committed Content',
      content: errorContent,
    },
    403: { description: 'Publishing authority required' },
    404: { description: 'Repository or exact Commit unavailable', content: errorContent },
    409: { description: 'Committed State identity mismatch', content: errorContent },
  },
});
contentSnapshotPreviewRoutes.openapi(route, async (c) => {
  c.header('Cache-Control', 'private, no-store');
  const result = await prepareContentSnapshot(
    c,
    await getDB(),
    c.req.valid('param').projectId,
    c.req.valid('json')
  );
  if (result instanceof Response) return result;
  return c.json({ success: true as const, data: result.preview }, 200);
});
