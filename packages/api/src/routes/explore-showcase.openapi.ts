/** What Discover shows first, and what each person likes. */
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { ExploreLikeSchema, ExploreLikesSchema, ExploreShowcaseSchema } from '@t3x-dev/api-client';
import {
  findProjectById,
  type LikeTarget,
  listExploreLikes,
  setExploreLike,
} from '@t3x-dev/storage';
import type { Context } from 'hono';
import { getDB } from '../lib/db';
import { errorResponse, zodErrorHook } from '../lib/errors';
import { templateEditorial } from '../lib/explore-editorial';
import { readExploreShowcase } from '../lib/explore-showcase';
import { getRequestPrincipal } from '../lib/request-principal';
import { ErrorResponseSchema, SuccessResponseSchema } from '../schemas/common';

export const exploreShowcaseRoutes = new OpenAPIHono({ defaultHook: zodErrorHook });

const failure = (description: string) => ({
  description,
  content: { 'application/json': { schema: ErrorResponseSchema } },
});

/** An app must not like things in a person's name. */
function personId(c: Context): string | null {
  const principal = getRequestPrincipal(c);
  return principal?.subject.kind === 'human' ? principal.actor.id : null;
}

const showcaseRoute = createRoute({
  method: 'get',
  path: '/v1/public/explore/showcase',
  tags: ['Explore'],
  summary: 'Read the templates and public projects that Discover shows first',
  responses: {
    200: {
      description: 'What each one is good at, how strong it is, and how much it is used',
      content: { 'application/json': { schema: SuccessResponseSchema(ExploreShowcaseSchema) } },
    },
  },
});
exploreShowcaseRoutes.openapi(showcaseRoute, async (c) => {
  c.header('Cache-Control', 'private, no-store');
  const data = await readExploreShowcase(c, await getDB());
  return c.json({ success: true as const, data }, 200);
});

const likesRoute = createRoute({
  method: 'get',
  path: '/v1/explore/likes',
  tags: ['Explore'],
  summary: 'Read what this person likes',
  responses: {
    200: {
      description: 'Project ids and template names',
      content: { 'application/json': { schema: SuccessResponseSchema(ExploreLikesSchema) } },
    },
  },
});
exploreShowcaseRoutes.openapi(likesRoute, async (c) => {
  const person = personId(c);
  c.header('Cache-Control', 'private, no-store');
  const ids = person ? await listExploreLikes(await getDB(), person) : [];
  return c.json({ success: true as const, data: { ids } }, 200);
});

const likeRoute = createRoute({
  method: 'put',
  path: '/v1/explore/likes',
  tags: ['Explore'],
  summary: 'Like a public project or a T3X template, or take the like back',
  request: {
    body: {
      required: true,
      content: {
        'application/json': {
          schema: z.strictObject({ id: z.string().min(1).max(256), liked: z.boolean() }),
        },
      },
    },
  },
  responses: {
    200: {
      description: 'The new count',
      content: { 'application/json': { schema: SuccessResponseSchema(ExploreLikeSchema) } },
    },
    403: failure('Only a person can like something'),
    404: failure('Not public'),
  },
});
exploreShowcaseRoutes.openapi(likeRoute, async (c) => {
  const { id, liked } = c.req.valid('json');
  const person = personId(c);
  if (!person) return errorResponse(c, 'FORBIDDEN', 'Only a person can like something');
  const db = await getDB();
  let target: LikeTarget;
  if (Object.hasOwn(templateEditorial, id)) target = { templateName: id };
  else {
    const project = await findProjectById(db, id);
    // A like can be taken back after a project became private.
    if (!project || (liked && project.visibility !== 'public'))
      return errorResponse(c, 'NOT_FOUND', 'Public project unavailable');
    target = { projectId: id };
  }
  const likes = await setExploreLike(db, person, target, liked);
  return c.json({ success: true as const, data: { liked, likes } }, 200);
});
