import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { findMaterialsByProject } from '@t3x-dev/storage';
import type { Context } from 'hono';
import { getDB } from '../lib/db';
import { errorResponse, zodErrorHook } from '../lib/errors';
import { readMaterialPages } from '../lib/material-pages';
import { searchMaterials } from '../lib/material-search';
import { assertProjectAccess } from '../lib/project-access';
import {
  compareVersions,
  listCommits,
  readCommit,
  readContent,
  readSchema,
  searchContent,
} from '../lib/repository-reading';
import { ErrorResponseSchema, SuccessResponseSchema } from '../schemas/common';

/** Every original is read again for a search, so one request looks at the newest files only. */
const MAX_FILES = 30;

export const readingRoutes = new OpenAPIHono({ defaultHook: zodErrorHook });

const at = z.string().trim().min(1).max(200);
const from = z.coerce.number().int().min(0).default(0);
const query = z.string().trim().min(1).max(200);

const readingRoute = createRoute({
  method: 'get',
  path: '/v1/projects/{projectId}/reading/{view}',
  tags: ['Reading'],
  summary: 'Read a small part of a repository',
  description:
    'For apps that cannot take a whole repository at once. `at` is a branch name or a commit number. Results stay small: a part that is too large comes back as an outline with paths to open next, and `nextFrom` when there is more.',
  request: {
    params: z.object({
      projectId: z.string(),
      view: z.enum(['content', 'schema', 'search', 'commits', 'commit', 'compare', 'files']),
    }),
    query: z.object({
      at: at.default('main'),
      to: at.optional().openapi({ description: 'For compare: the version with the changes.' }),
      path: z.string().max(1000).default(''),
      query: query.optional().openapi({ description: 'The words for search and files.' }),
      material_id: z.string().max(200).optional(),
      from,
    }),
  },
  responses: {
    200: {
      description: 'The requested part',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(z.record(z.string(), z.unknown())),
        },
      },
    },
    400: {
      description: 'The words to look for, or the second version, are missing',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'No such project, branch or commit',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

const by = (who?: { kind: string } | null) =>
  who ? (who.kind === 'human' ? 'a person' : 'an app') : 'unknown';

readingRoutes.openapi(readingRoute, async (c) => {
  const { projectId, view } = c.req.valid('param');
  const input = c.req.valid('query');
  const db = await getDB();
  const access = await assertProjectAccess(c, db, projectId);
  // An error response has no route type, as in errorResponse.
  if (access instanceof Response) return access as never;
  const missing = (c: Context, message: string) => errorResponse(c, 'INVALID_REQUEST', message);

  const read = async (): Promise<Record<string, unknown> | Response> => {
    switch (view) {
      case 'content':
        return readContent(db, projectId, input);
      case 'schema':
        return readSchema(db, projectId, input);
      case 'search':
        return input.query
          ? searchContent(db, projectId, { ...input, query: input.query })
          : missing(c, 'Send the words to look for.');
      case 'commits':
        return listCommits(db, projectId, { branch: input.at, from: input.from, by });
      case 'commit':
        return readCommit(db, projectId, { commit: input.at, from: input.from, by });
      case 'compare':
        return input.to
          ? compareVersions(db, projectId, { from: input.at, to: input.to, skip: input.from })
          : missing(c, 'Send the second version in `to`.');
      case 'files': {
        if (!input.query) return missing(c, 'Send the words to look for.');
        const files = (await findMaterialsByProject(db, projectId, { limit: 500 })).filter(
          ({ id, source_type }) =>
            source_type !== 'image' && (!input.material_id || id === input.material_id)
        );
        const found = await searchMaterials(files.slice(0, MAX_FILES), input.query, (file) =>
          readMaterialPages(db, file)
        );
        return {
          ...found,
          ...(found.total === 0
            ? {
                note: 'Every page was searched. Try other words the file might use. If they are not there either, the files do not say it, so there is no need to read page by page.',
              }
            : {}),
          ...(files.length > MAX_FILES ? { olderFilesNotSearched: files.length - MAX_FILES } : {}),
        };
      }
    }
  };
  const data = await read();
  if (data instanceof Response) return data as never;
  if (typeof data.error === 'string') return errorResponse(c, 'NOT_FOUND', data.error);
  return c.json({ success: true as const, data }, 200);
});
