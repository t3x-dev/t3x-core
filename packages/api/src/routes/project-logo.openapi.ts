import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { RepositoryProfileSchema } from '@t3x-dev/api-client';
import {
  findProjectById,
  findProjectLogo,
  type ProjectLogo,
  saveProjectLogo,
} from '@t3x-dev/storage';
import type { Context } from 'hono';
import { getDB } from '../lib/db';
import { errorResponse, zodErrorHook } from '../lib/errors';
import { assertProjectAccess } from '../lib/project-access';
import { projectMetadataFields } from '../lib/repository-profile';
import { ErrorResponseSchema, IdParamSchema, SuccessResponseSchema } from '../schemas/common';

export const projectLogoRoutes = new OpenAPIHono({ defaultHook: zodErrorHook });

const MAX_LOGO_BYTES = 256 * 1024;
const error = (description: string) => ({
  description,
  content: { 'application/json': { schema: ErrorResponseSchema } },
});
const picture = { schema: z.any().openapi({ type: 'string', format: 'binary' }) };
const pictures = { 'image/png': picture, 'image/jpeg': picture, 'image/webp': picture };

/** The type the bytes really have. An SVG can hold scripts, so it is never accepted. */
function pictureType(bytes: Buffer): ProjectLogo['mediaType'] | null {
  const text = bytes.toString('latin1', 0, 12);
  if (text.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (text.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (text.startsWith('RIFF') && text.endsWith('WEBP')) return 'image/webp';
  return null;
}

const saveLogoRoute = createRoute({
  method: 'put',
  path: '/v1/projects/{id}/logo',
  tags: ['Projects'],
  summary: 'Show an uploaded picture as the project icon',
  description:
    'Send the bytes of a PNG, JPEG or WebP picture of at most 256 KB. It replaces the icon and any earlier logo. To remove it, set another icon, or null, on the project.',
  request: { params: IdParamSchema, body: { required: true, content: pictures } },
  responses: {
    200: {
      description: 'The project information with its new icon',
      content: {
        'application/json': { schema: SuccessResponseSchema(RepositoryProfileSchema) },
      },
    },
    400: error('Not a PNG, JPEG or WebP picture, or too large'),
    404: error('Project not found'),
  },
});

projectLogoRoutes.openapi(saveLogoRoute, async (c) => {
  const { id } = c.req.valid('param');
  const db = await getDB();
  const access = await assertProjectAccess(c, db, id);
  if (access instanceof Response) return access as never;
  const tooLarge = () =>
    errorResponse(c, 'INVALID_REQUEST', 'A logo can be at most 256 KB.') as never;
  if (Number(c.req.header('content-length')) > MAX_LOGO_BYTES) return tooLarge();
  const bytes = Buffer.from(await c.req.arrayBuffer());
  if (bytes.length > MAX_LOGO_BYTES) return tooLarge();
  const mediaType = pictureType(bytes);
  if (!mediaType)
    return errorResponse(
      c,
      'INVALID_REQUEST',
      'A logo must be a PNG, JPEG or WebP picture.'
    ) as never;
  const project = await saveProjectLogo(db, id, { mediaType, bytes });
  if (!project) return errorResponse(c, 'NOT_FOUND', `Project ${id} not found`) as never;
  const data = projectMetadataFields(project).repository_profile;
  return c.json({ success: true as const, data }, 200);
});

const logoParams = z.object({
  projectId: z.string(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});
const readLogoRoute = createRoute({
  method: 'get',
  path: '/v1/projects/{projectId}/logo/{sha256}',
  tags: ['Projects'],
  summary: 'Read the logo of a project',
  request: { params: logoParams },
  responses: {
    200: { description: 'The picture', content: pictures },
    404: error('Logo not found'),
  },
});
const visitorLogoRoute = createRoute({
  ...readLogoRoute,
  path: '/v1/public/explore/projects/{projectId}/logo/{sha256}',
  tags: ['Explore'],
  summary: 'Read the logo of a public project',
});

async function sendLogo(c: Context, projectId: string, sha256: string) {
  const logo = await findProjectLogo(await getDB(), projectId, sha256);
  if (!logo) return errorResponse(c, 'NOT_FOUND', 'Logo not found');
  return c.body(new Uint8Array(logo.bytes), 200, {
    'Content-Type': logo.mediaType,
    'X-Content-Type-Options': 'nosniff',
    // The address changes with the picture. Only the reader's own browser may keep it.
    'Cache-Control': 'private, max-age=86400, immutable',
  });
}

projectLogoRoutes.openapi(readLogoRoute, async (c) => {
  const { projectId, sha256 } = c.req.valid('param');
  const access = await assertProjectAccess(c, await getDB(), projectId);
  return (access instanceof Response ? access : await sendLogo(c, projectId, sha256)) as never;
});

projectLogoRoutes.openapi(visitorLogoRoute, async (c) => {
  const { projectId, sha256 } = c.req.valid('param');
  const project = await findProjectById(await getDB(), projectId);
  return (
    project?.visibility === 'public'
      ? await sendLogo(c, projectId, sha256)
      : errorResponse(c, 'NOT_FOUND', 'Logo not found')
  ) as never;
});
