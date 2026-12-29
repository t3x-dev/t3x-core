import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { listAutomations } from '@t3x-dev/storage';
import { isAuthenticationDisabled } from '../lib/auth-config';
import { getDB } from '../lib/db';
import { createError, zodErrorHook } from '../lib/errors';
import {
  getProjectListAuthority,
  listAuthorizedProjectActionsForPage,
} from '../lib/project-access';
import { ErrorResponseSchema, SuccessResponseSchema } from '../schemas/common';
import { WebhookResponse } from '../schemas/webhook-contracts';
import { RecipeResponseSchema } from './recipes.openapi';
import { toMaskedWebhook } from './webhooks.openapi';

export const automationsRoutes = new OpenAPIHono({ defaultHook: zodErrorHook });

const listAutomationsRoute = createRoute({
  method: 'get',
  path: '/v1/automations',
  tags: ['Automations'],
  summary: 'List the recipes and webhooks of every project the caller may list',
  responses: {
    200: {
      description: 'All automations, and the projects they belong to',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(
            z.object({
              projects: z.array(
                z.object({ project_id: z.string(), name: z.string(), can_edit: z.boolean() })
              ),
              recipes: z.array(RecipeResponseSchema),
              webhooks: z.array(WebhookResponse),
            })
          ),
        },
      },
    },
    403: {
      description: 'Access denied',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

automationsRoutes.openapi(listAutomationsRoute, async (c) => {
  const authority = getProjectListAuthority(c);
  if (!authority && !isAuthenticationDisabled())
    return c.json(createError('FORBIDDEN', 'Project access denied'), 403);
  const db = await getDB();
  const { projects, recipes, webhooks } = await listAutomations(db, { authority });
  const actions = await listAuthorizedProjectActionsForPage(
    c,
    db,
    projects.map((project) => project.project_id)
  );
  return c.json(
    {
      success: true as const,
      data: {
        projects: projects.map((project) => ({
          ...project,
          can_edit: actions.get(project.project_id)?.includes('project:edit') ?? false,
        })),
        recipes,
        webhooks: webhooks.map(toMaskedWebhook),
      },
    },
    200
  );
});
