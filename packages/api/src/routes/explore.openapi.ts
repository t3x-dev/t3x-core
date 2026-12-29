import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  ExploreSchemaReleaseSchema,
  PublicCatalogTagSuggestionsSchema,
  PublicProjectDetailSchema,
  PublicProjectPageSchema,
  PublicRepositorySchema,
  SchemaTargetPageSchema,
} from '@t3x-dev/api-client';
import {
  decodeCursor,
  findProjectById,
  findProjects,
  getRepositoryAddress,
  getRepositoryAddresses,
  listPublicCatalogTagSuggestions,
  listPublicSchemaContentCases,
  listYSchemaCatalogReleases,
  resolveRepositoryProjectWithAddress,
} from '@t3x-dev/storage';
import { sha256CompositionValue } from '@t3x-dev/yschema';
import type { Context } from 'hono';
import { isAuthenticationDisabled } from '../lib/auth-config';
import { getDB } from '../lib/db';
import { errorResponse, zodErrorHook } from '../lib/errors';
import {
  assertProjectAccess,
  evaluateProjectAccess,
  getProjectAccessPrincipal,
  getProjectListAuthority,
  listAuthorizedProjectActionsForPage,
} from '../lib/project-access';
import { descriptionLimit, publicCard } from '../lib/public-project-card';
import { countMainFields, readPublicRepository, sharesValues } from '../lib/public-repository';
import { visitorManifest } from '../lib/public-schema-projection';
import { projectMetadataFields } from '../lib/repository-profile';
import { timeRepositoryRead } from '../lib/repository-read-timing';
import { schemaEcosystemStarters } from '../lib/schema-ecosystem-starters';
import { readReleaseNodeProvenance } from '../lib/schema-node-provenance';
import { resolveStudioSource } from '../lib/schema-studio';
import { ErrorResponseSchema, SuccessResponseSchema } from '../schemas/common';

export const exploreRoutes = new OpenAPIHono({ defaultHook: zodErrorHook });
const pageQuery = z.object({
  cursor: z
    .string()
    .max(2048)
    .default('')
    .refine((value) => {
      if (!value) return true;
      try {
        decodeCursor(value);
        return true;
      } catch {
        return false;
      }
    }, 'Invalid cursor'),
  limit: z.coerce.number().int().min(1).max(100).default(24),
  q: z.string().trim().max(200).optional(),
});
// OpenAPI names a recursive child by reference. The client keeps the recursive validator.
const publicTree = z
  .object({
    key: z.string(),
    slots: z.record(z.string(), z.unknown()),
    children: z
      .array(z.unknown())
      .openapi({ type: 'array', items: { $ref: '#/components/schemas/PublicRepositoryTree' } }),
  })
  .openapi('PublicRepositoryTree');
const sharedValues = PublicRepositorySchema.shape.values.unwrap();
const publicRepositoryDocument = PublicRepositorySchema.extend({
  values: sharedValues
    .extend({
      content: sharedValues.shape.content
        .unwrap()
        .extend({ trees: z.array(publicTree) })
        .nullable(),
    })
    .nullable(),
});
const errors = {
  400: {
    description: 'Invalid request',
    content: { 'application/json': { schema: ErrorResponseSchema } },
  },
  403: {
    description: 'Access denied',
    content: { 'application/json': { schema: ErrorResponseSchema } },
  },
  404: {
    description: 'Unavailable or no longer authorized',
    content: { 'application/json': { schema: ErrorResponseSchema } },
  },
};
const publicProjectsRoute = createRoute({
  method: 'get',
  path: '/v1/explore/projects',
  tags: ['Explore'],
  summary: 'Browse public repository introductions without granting project access',
  request: { query: pageQuery.extend({ tag: z.string().trim().max(64).optional() }).strict() },
  responses: {
    ...errors,
    200: {
      description: 'Public repository cards',
      content: { 'application/json': { schema: SuccessResponseSchema(PublicProjectPageSchema) } },
    },
  },
});
const publicProjectRoute = createRoute({
  method: 'get',
  path: '/v1/explore/projects/{projectId}',
  tags: ['Explore'],
  summary: 'Read a public repository introduction, not its State or private metadata',
  request: { params: z.object({ projectId: z.string().min(1) }) },
  responses: {
    ...errors,
    200: {
      description: 'Public repository introduction',
      content: { 'application/json': { schema: SuccessResponseSchema(PublicProjectDetailSchema) } },
    },
  },
});
const visitorProjectsRoute = createRoute({
  ...publicProjectsRoute,
  path: '/v1/public/explore/projects',
});
const visitorProjectRoute = createRoute({
  ...publicProjectRoute,
  path: '/v1/public/explore/projects/{projectId}',
});
const visitorRepositoryRoute = createRoute({
  method: 'get',
  path: '/v1/public/explore/repositories/{owner}/{name}',
  tags: ['Explore'],
  summary: 'Read what a public repository shares at its own address',
  request: {
    params: z.object({ owner: z.string().min(1), name: z.string().min(1) }),
    query: z.object({
      values: z
        .literal('false')
        .optional()
        .describe('Read the introduction only, for example to check that the project is public.'),
    }),
  },
  responses: {
    ...errors,
    200: {
      description:
        'Introduction, and the values, Schema and history of main when the owner shares them',
      content: {
        'application/json': { schema: SuccessResponseSchema(publicRepositoryDocument) },
      },
    },
  },
});
const publicTagSuggestionsRoute = createRoute({
  method: 'get',
  path: '/v1/public/explore/tags',
  tags: ['Explore'],
  summary: 'Suggest tags from currently public works of one object type',
  request: {
    query: z
      .object({
        type: z.enum(['schemas', 'content', 'projects']),
        q: z.string().trim().max(64).optional(),
        limit: z.coerce.number().int().min(1).max(50).default(20),
      })
      .strict(),
  },
  responses: {
    ...errors,
    200: {
      description: 'Case-insensitive tag identities with first stored spelling',
      content: {
        'application/json': { schema: SuccessResponseSchema(PublicCatalogTagSuggestionsSchema) },
      },
    },
  },
});
const schemaTargetsRoute = createRoute({
  method: 'get',
  path: '/v1/explore/schema-targets',
  tags: ['Explore'],
  summary: 'Find editable projects for explicit Schema Studio destination selection',
  request: { query: pageQuery.strict() },
  responses: {
    ...errors,
    200: {
      description: 'Editable targets',
      content: { 'application/json': { schema: SuccessResponseSchema(SchemaTargetPageSchema) } },
    },
  },
});
const exactReleaseQuery = z
  .object({
    canonicalName: z.string().min(1).max(200),
    version: z
      .string()
      .min(1)
      .max(100)
      .refine((value) => value !== 'latest', 'An exact version is required'),
    expectedHash: z
      .string()
      .regex(/^sha256:[0-9a-f]{64}$/)
      .optional(),
  })
  .strict();
const schemaReleaseRoute = createRoute({
  method: 'get',
  path: '/v1/explore/schema-release',
  tags: ['Explore'],
  summary: 'Read an exact authorized release without a destination project',
  request: {
    query: exactReleaseQuery
      .extend({
        sourceProjectId: z.string().min(1).optional(),
        catalogProjectId: z.string().min(1).optional(),
      })
      .strict()
      .refine((query) => query.expectedHash || !(query.sourceProjectId || query.catalogProjectId), {
        message: 'An exact hash is required for project-scoped releases',
        path: ['expectedHash'],
      }),
  },
  responses: {
    ...errors,
    200: {
      description: 'Integrity-verified published release',
      content: {
        'application/json': { schema: SuccessResponseSchema(ExploreSchemaReleaseSchema) },
      },
    },
  },
});
const visitorSchemaReleaseRoute = createRoute({
  ...schemaReleaseRoute,
  path: '/v1/public/explore/schema-release',
  summary: 'Read the published definition of an exact public registry release',
  request: { query: exactReleaseQuery },
});

async function projectIntroductions(
  c: Context,
  query: z.infer<typeof pageQuery> & { tag?: string },
  visitor: boolean
) {
  const db = await getDB();
  const page = await timeRepositoryRead(c, 'public_projects_page', () =>
    findProjects(db, {
      ...query,
      visibility: 'public',
      directory_search: true,
      public_description_limit: descriptionLimit,
    })
  );
  const ids = page.items.map((project) => project.projectId);
  const [addresses, counts, actions] = await Promise.all([
    timeRepositoryRead(c, 'public_projects_addresses', () => getRepositoryAddresses(db, ids)),
    timeRepositoryRead(c, 'public_projects_fields', () =>
      countMainFields(
        db,
        page.items.filter(sharesValues).map((project) => project.projectId)
      )
    ),
    visitor
      ? undefined
      : timeRepositoryRead(c, 'public_projects_access', () =>
          listAuthorizedProjectActionsForPage(c, db, ids)
        ),
  ]);
  const items = page.items.map((project) =>
    publicCard(
      project,
      addresses.get(project.projectId),
      actions?.get(project.projectId)?.includes('project:read') ?? false,
      counts.get(project.projectId)
    )
  );
  c.header('Cache-Control', 'private, no-store');
  return c.json(
    { success: true as const, data: PublicProjectPageSchema.parse({ ...page, items }) },
    200
  );
}
exploreRoutes.openapi(publicProjectsRoute, (c) =>
  projectIntroductions(c, c.req.valid('query'), false)
);
exploreRoutes.openapi(visitorProjectsRoute, (c) =>
  projectIntroductions(c, c.req.valid('query'), true)
);
exploreRoutes.openapi(publicTagSuggestionsRoute, async (c) => {
  const query = c.req.valid('query');
  const db = await getDB();
  const items = await listPublicCatalogTagSuggestions(db, query.type, query.q, query.limit);
  c.header('Cache-Control', 'private, no-store');
  return c.json(
    { success: true as const, data: PublicCatalogTagSuggestionsSchema.parse({ items }) },
    200
  );
});

async function projectIntroduction(c: Context, projectId: string, visitor: boolean) {
  const db = await getDB();
  const project = await findProjectById(db, projectId);
  c.header('Cache-Control', 'private, no-store');
  if (!project || project.visibility !== 'public')
    return errorResponse(c, 'NOT_FOUND', 'Public project unavailable');
  const [address, counts, authorized] = await Promise.all([
    getRepositoryAddress(db, project),
    countMainFields(db, sharesValues(project) ? [project.projectId] : []),
    visitor ? undefined : listAuthorizedProjectActionsForPage(c, db, [project.projectId]),
  ]);
  const actions = authorized?.get(project.projectId) ?? [];
  const canRead = actions.includes('project:read');
  const canOpenSettings = actions.some(
    (action) => action !== 'project:read' && action !== 'project:edit'
  );
  const card = publicCard(project, address, canRead, counts.get(project.projectId));
  const { repository_profile } = projectMetadataFields(project.metadataJson);
  return c.json(
    {
      success: true as const,
      data: PublicProjectDetailSchema.parse({
        ...card,
        readme: repository_profile.readme,
        access: {
          readable: [
            'overview',
            'published-schemas',
            'published-content',
            ...(canRead ? (['state', 'branches', 'history'] as const) : []),
          ],
          actions: [
            ...(actions.includes('project:edit') ? (['edit-repository'] as const) : []),
            ...(canOpenSettings ? (['open-settings'] as const) : []),
          ],
        },
      }),
    },
    200
  );
}
exploreRoutes.openapi(publicProjectRoute, (c) =>
  projectIntroduction(c, c.req.valid('param').projectId, false)
);
exploreRoutes.openapi(visitorProjectRoute, (c) =>
  projectIntroduction(c, c.req.valid('param').projectId, true)
);
exploreRoutes.openapi(visitorRepositoryRoute, async (c) => {
  const { owner, name } = c.req.valid('param');
  const introductionOnly = c.req.valid('query').values === 'false';
  c.header('Cache-Control', 'private, no-store');
  const db = await getDB();
  const found = await resolveRepositoryProjectWithAddress(db, owner, name);
  // A private project answers exactly like one that does not exist.
  if (found?.project.visibility !== 'public')
    return errorResponse(c, 'NOT_FOUND', 'Public project unavailable');
  return c.json(
    {
      success: true as const,
      data: await readPublicRepository(db, found.project, found.address, introductionOnly),
    },
    200
  );
});
exploreRoutes.openapi(schemaTargetsRoute, async (c) => {
  const db = await getDB();
  const authority = getProjectListAuthority(c);
  if (!authority && !isAuthenticationDisabled())
    return errorResponse(c, 'FORBIDDEN', 'Project access denied');
  const page = await findProjects(db, {
    ...c.req.valid('query'),
    authority,
    required_action: 'project:edit',
  });
  // Re-evaluate canonical authority as well as the SQL capability predicate.
  const targets = await Promise.all(
    page.items.map(async (project) => {
      const access = await evaluateProjectAccess(
        db,
        project.projectId,
        getProjectAccessPrincipal(c),
        'project:edit',
        { allowLocalBypass: isAuthenticationDisabled() }
      );
      if (!access.allowed) return null;
      const address = await getRepositoryAddress(db, project);
      return { projectId: project.projectId, name: project.name, namespace: address.namespace };
    })
  );
  c.header('Cache-Control', 'private, no-store');
  return c.json(
    {
      success: true as const,
      data: SchemaTargetPageSchema.parse({
        ...page,
        items: targets.filter((item) => item !== null),
      }),
    },
    200
  );
});
exploreRoutes.openapi(schemaReleaseRoute, async (c) => {
  const query = c.req.valid('query');
  const db = await getDB();
  c.header('Cache-Control', 'private, no-store');
  const catalogProject = query.sourceProjectId ?? query.catalogProjectId;
  if (catalogProject) {
    const access = await assertProjectAccess(c, db, catalogProject, 'project:read');
    if (access instanceof Response)
      return errorResponse(c, 'NOT_FOUND', 'Release unavailable or no longer authorized');
  }
  const page = await listYSchemaCatalogReleases(db, {
    project_id: catalogProject,
    canonical_name: query.canonicalName,
    exact_version: query.version,
    exact_hash: query.expectedHash,
    limit: 1,
  });
  const item = page.items[0];
  if (
    !item ||
    (!query.expectedHash && item.identity.ownerProjectId !== null) ||
    (query.sourceProjectId && item.identity.ownerProjectId !== query.sourceProjectId)
  )
    return errorResponse(c, 'NOT_FOUND', 'Release unavailable');
  const view = await resolveStudioSource(c, db, {
    sourceProjectId: item.identity.ownerProjectId,
    canonicalName: query.canonicalName,
    version: query.version,
    artifactHash: query.expectedHash ?? item.release.hash,
  });
  if (!view)
    return errorResponse(c, 'NOT_FOUND', 'This release is unavailable or no longer authorized.');
  return c.json(
    {
      success: true as const,
      data: ExploreSchemaReleaseSchema.parse({
        item,
        artifactHash: view.artifactHash,
        readme: typeof view.manifest.readme === 'string' ? view.manifest.readme : null,
        manifest: view.manifest,
        nodeProvenance: await readReleaseNodeProvenance(c, db, view.manifest),
        contentCases: await listPublicSchemaContentCases(db, {
          canonicalName: query.canonicalName,
          version: query.version,
          artifactHash: view.artifactHash,
        }),
      }),
    },
    200
  );
});

exploreRoutes.openapi(visitorSchemaReleaseRoute, async (c) => {
  c.header('Cache-Control', 'private, no-store');
  const { canonicalName, version, expectedHash } = c.req.valid('query');
  const db = await getDB();
  const page = await listYSchemaCatalogReleases(db, {
    registry_only: true,
    canonical_name: canonicalName,
    exact_version: version,
    exact_hash: expectedHash,
    limit: 1,
  });
  const item = page.items[0];
  if (!item) return errorResponse(c, 'NOT_FOUND', 'Release unavailable');
  const view = await resolveStudioSource(c, db, {
    sourceProjectId: null,
    canonicalName,
    version,
    artifactHash: item.release.hash,
  });
  if (!view) return errorResponse(c, 'NOT_FOUND', 'Release unavailable');
  const definition = visitorManifest.safeParse(view.manifest);
  if (!definition.success) return errorResponse(c, 'NOT_FOUND', 'Release unavailable');
  // These examples are shipped by T3X. Match the complete release before displaying a sample.
  const starter = schemaEcosystemStarters.find(
    (item) => item.canonicalName === canonicalName && item.version === version
  );
  const sample =
    starter && (await sha256CompositionValue(starter)) === view.artifactHash
      ? starter.starter
      : undefined;
  return c.json(
    {
      success: true as const,
      data: ExploreSchemaReleaseSchema.parse({
        item,
        artifactHash: view.artifactHash,
        readme: definition.data.readme ?? null,
        manifest: { ...definition.data, ...(sample ? { starter: sample } : {}) },
        contentCases: await listPublicSchemaContentCases(db, {
          canonicalName,
          version,
          artifactHash: view.artifactHash,
        }),
      }),
    },
    200
  );
});
