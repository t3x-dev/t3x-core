import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { ExploreEditorPicksSchema } from '@t3x-dev/api-client';
import { getDB } from '../lib/db';
import { zodErrorHook } from '../lib/errors';
import {
  type ExploreEditorialSelection,
  exploreEditorialSelections,
  readExploreEditorPicks,
} from '../lib/explore-editor-picks';
import { SuccessResponseSchema } from '../schemas/common';

const route = createRoute({
  method: 'get',
  path: '/v1/public/explore/picks',
  tags: ['Explore'],
  summary: 'Read reviewed editorial targets that still qualify for public discovery',
  request: {
    query: z.strictObject({
      type: z.enum(['schemas', 'content', 'projects', 'all']).default('all'),
    }),
  },
  responses: {
    200: {
      description: 'Editorial selections',
      content: { 'application/json': { schema: SuccessResponseSchema(ExploreEditorPicksSchema) } },
    },
  },
});
export function createExploreEditorPicksRoutes(
  selections: readonly ExploreEditorialSelection[] = exploreEditorialSelections
) {
  const routes = new OpenAPIHono({ defaultHook: zodErrorHook });
  routes.openapi(route, async (c) => {
    c.header('Cache-Control', 'private, no-store');
    const result = await readExploreEditorPicks(
      c,
      await getDB(),
      c.req.valid('query').type,
      selections
    );
    return c.json({ success: true as const, data: result }, 200);
  });
  return routes;
}
