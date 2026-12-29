import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { findStateFile, saveStateFile } from '@t3x-dev/storage';
import { formatFileReference } from '@t3x-dev/yschema';
import { getDB } from '../lib/db';
import { errorResponse, zodErrorHook } from '../lib/errors';
import { pictureType, UnreadablePictureError, withoutPictureNotes } from '../lib/picture-bytes';
import { assertProjectAccess } from '../lib/project-access';
import { ErrorResponseSchema, SuccessResponseSchema } from '../schemas/common';

export const stateFileRoutes = new OpenAPIHono({ defaultHook: zodErrorHook });

const MAX_PICTURE_BYTES = 2 * 1024 * 1024;
const error = (description: string) => ({
  description,
  content: { 'application/json': { schema: ErrorResponseSchema } },
});
const picture = { schema: z.any().openapi({ type: 'string', format: 'binary' }) };
const pictures = { 'image/png': picture, 'image/jpeg': picture, 'image/webp': picture };

const addRoute = createRoute({
  method: 'post',
  path: '/v1/projects/{projectId}/pictures',
  tags: ['Pictures'],
  summary: 'Add a picture that content can hold',
  description:
    'Send the bytes of a PNG, JPEG or WebP picture of at most 2 MB. Its location, camera and text notes are removed. Use the returned `reference` as a value. The picture counts towards the storage of the project and stays, so earlier versions can still show it.',
  request: {
    params: z.object({ projectId: z.string() }),
    query: z.object({ name: z.string().trim().min(1).max(100) }),
    body: { required: true, content: pictures },
  },
  responses: {
    201: {
      description: 'The stored picture',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(
            z.object({ reference: z.string(), sha256: z.string(), byte_length: z.number() })
          ),
        },
      },
    },
    400: error('Not a PNG, JPEG or WebP picture, or too large'),
    404: error('Project not found'),
  },
});

stateFileRoutes.openapi(addRoute, async (c) => {
  const { projectId } = c.req.valid('param');
  const { name } = c.req.valid('query');
  const db = await getDB();
  const access = await assertProjectAccess(c, db, projectId);
  if (access instanceof Response) return access as never;
  const refuse = (message: string) => errorResponse(c, 'INVALID_REQUEST', message) as never;
  const tooLarge = 'A picture can be at most 2 MB. Make it smaller and try again.';
  if (Number(c.req.header('content-length')) > MAX_PICTURE_BYTES) return refuse(tooLarge);
  const sent = Buffer.from(await c.req.arrayBuffer());
  if (sent.length > MAX_PICTURE_BYTES) return refuse(tooLarge);
  const mediaType = pictureType(sent);
  if (!mediaType) return refuse('Only PNG, JPEG and WebP pictures can be added.');
  let bytes: Buffer;
  try {
    bytes = withoutPictureNotes(sent, mediaType);
  } catch (cause) {
    if (cause instanceof UnreadablePictureError) return refuse(cause.message);
    throw cause;
  }
  const sha256 = await saveStateFile(db, projectId, { mediaType, bytes });
  const data = {
    reference: formatFileReference({ sha256, name }),
    sha256,
    byte_length: bytes.length,
  };
  return c.json({ success: true as const, data }, 201);
});

const readRoute = createRoute({
  method: 'get',
  path: '/v1/projects/{projectId}/pictures/{sha256}',
  tags: ['Pictures'],
  summary: 'Read a picture that content holds',
  request: {
    params: z.object({ projectId: z.string(), sha256: z.string().regex(/^[0-9a-f]{64}$/) }),
  },
  responses: {
    200: { description: 'The picture', content: pictures },
    404: error('Picture not found'),
  },
});

stateFileRoutes.openapi(readRoute, async (c) => {
  const { projectId, sha256 } = c.req.valid('param');
  const db = await getDB();
  const access = await assertProjectAccess(c, db, projectId);
  if (access instanceof Response) return access as never;
  const file = await findStateFile(db, projectId, sha256);
  if (!file) return errorResponse(c, 'NOT_FOUND', 'Picture not found') as never;
  return c.body(new Uint8Array(file.bytes), 200, {
    'Content-Type': file.mediaType,
    'X-Content-Type-Options': 'nosniff',
    // The address changes with the picture. Only the reader's own browser may keep it.
    'Cache-Control': 'private, max-age=86400, immutable',
  }) as never;
});
