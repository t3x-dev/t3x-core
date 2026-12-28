import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { findRepositoryObjectAddress, getTransitionRefHead } from '@t3x-dev/storage';
import { getDB } from '../lib/db';
import { errorResponse, zodErrorHook } from '../lib/errors';
import { assertProjectAccess } from '../lib/project-access';
import { locateEntry } from '../lib/recorded-moves';
import { ErrorResponseSchema, SuccessResponseSchema } from '../schemas/common';

const failure = (description: string) => ({
  description,
  content: { 'application/json': { schema: ErrorResponseSchema } },
});

const getFileRoute = createRoute({
  method: 'get',
  path: '/v1/projects/{projectId}/file',
  tags: ['Commits'],
  summary: 'Read one file or entry by path, following recorded moves',
  request: {
    params: z.object({ projectId: z.string().min(1) }),
    query: z.object({
      path: z.string().trim().min(1).max(4096),
      branch: z.string().trim().min(1).default('main'),
      /** Read the path as it was in this Commit. Makes the address permanent. */
      commit: z
        .string()
        .regex(/^(?:[1-9][0-9]{0,17}|sha256:[0-9a-f]{64})$/)
        .optional(),
    }),
  },
  responses: {
    200: {
      description: 'The entry on the branch, or a null path when the branch no longer has it',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(
            z.object({
              path: z.string().nullable(),
              moved: z.boolean(),
              commit: z.string(),
              value: z.unknown().optional(),
            })
          ),
        },
      },
    },
    400: failure('Invalid path or Commit'),
    403: failure('Project access denied'),
    404: failure('Branch, Commit or path not found'),
  },
});

export const projectFileRoutes = new OpenAPIHono({ defaultHook: zodErrorHook });

projectFileRoutes.openapi(getFileRoute, async (c) => {
  const { projectId } = c.req.valid('param');
  const { path, branch, commit } = c.req.valid('query');
  const db = await getDB();
  const access = await assertProjectAccess(c, db, projectId, 'project:read');
  if (access instanceof Response) return access;
  const refHead = (await getTransitionRefHead(db, { projectId, refName: branch }))?.head;
  if (!refHead) return errorResponse(c, 'NOT_FOUND', `Branch "${branch}" has no Commit.`);
  const address = commit
    ? await findRepositoryObjectAddress(
        db,
        projectId,
        'commit',
        commit.startsWith('sha256:') ? { id: commit } : { number: commit }
      )
    : null;
  if (commit && !address) return errorResponse(c, 'NOT_FOUND', 'Commit not found in project.');
  const entry = await locateEntry(db, { projectId, refHead, path, commit: address?.id });
  if (!entry)
    return errorResponse(
      c,
      'NOT_FOUND',
      commit ? `"${path}" is not in that Commit.` : `"${path}" is not on ${branch}.`
    );
  c.header('Cache-Control', 'private, no-store');
  return c.json({ success: true as const, data: { ...entry, commit: refHead } }, 200);
});
