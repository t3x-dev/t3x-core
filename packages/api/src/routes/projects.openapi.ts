/**
 * Projects Routes with OpenAPI
 */

import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  initialRepositoryReadme,
  RepositoryReadmeSchema,
  RepositoryTagsSchema,
} from '@t3x-dev/api-client';
import { inspectRepositoryName } from '@t3x-dev/application';
import {
  DEMO_WORKSPACE_FIXTURE,
  generateProjectId,
  getCanonicalModelId,
  getModelInfo,
} from '@t3x-dev/core';
import {
  claimUnownedProjects,
  DEFAULT_ORGANIZATION_NAMESPACE_SLUG,
  deleteProject,
  ensureMainBranch,
  findNamespaceBySlug,
  findPersonalNamespaceByOwner,
  findProjectById,
  findProjectListDetails,
  findProjectOrigin,
  findProjects,
  findProjectWithStats,
  findUnownedProjects,
  getRepositoryAddress,
  insertProject,
  permanentDeleteProject,
  projects,
  putBusinessRules,
  repositoryPathError,
  restoreProject,
  seedDemoWorkspace,
  updateProject,
  verifyHashChain,
} from '@t3x-dev/storage';
import { and, eq, isNull } from 'drizzle-orm';
import type { Context } from 'hono';
import { isAuthenticationDisabled } from '../lib/auth-config';
import { getDB } from '../lib/db';
import { errorResponse, zodErrorHook } from '../lib/errors';
import { GuestPolicyDeniedError, getGuestPolicy, guestPolicyDenied } from '../lib/guest-policy';
import { assertNamespaceAccess } from '../lib/namespace-access';
import { hasOperatorAccess } from '../lib/operator-access';
import {
  assertProjectAccess,
  assertProjectAccessIncludingDeleted,
  assertProjectCreationAccess,
  assertProjectReadWithEditPermission,
  getAppConnectionListAuthority,
  getProjectListAuthority,
  getUserId,
  listAuthorizedProjectActionsForPage,
} from '../lib/project-access';
import { copyIntoProject, type ProjectCopySource } from '../lib/project-copy';
import {
  getProjectLifecyclePolicy,
  PROJECT_LIFECYCLE_POLICY_VERSION,
  ProjectLifecyclePolicyDeniedError,
  resolveProjectLifecycleActor,
} from '../lib/project-lifecycle-policy';
import { createPrdStarterContent } from '../lib/project-starter';
import {
  applyProjectVisibility,
  ProjectVisibilityPolicyDeniedError,
} from '../lib/project-visibility-policy';
import { countMainFields } from '../lib/public-repository';
import { projectMetadataFields } from '../lib/repository-profile';
import { timeRepositoryRead } from '../lib/repository-read-timing';
import {
  commitRepositoryYOpsState,
  createRepositoryYOpsStateFromSemanticContent,
} from '../lib/repository-state-transition';
import { StudioError } from '../lib/studio-error';
import {
  resolveCompatibilityTransitionWriteAuthority,
  transitionApiKey,
} from '../lib/transition-authority';
import { workspaceOwnerFromContext } from '../middleware/workspace-access';
import {
  CursorPageResponseSchema,
  ErrorResponseSchema,
  IdParamSchema,
  PaginationQuerySchema,
  SuccessResponseSchema,
} from '../schemas/common';
import { NamespaceSlugSchema } from '../schemas/namespaces';
import {
  CreateProjectSchema,
  ListProjectsResponseSchema,
  ProjectSchema,
  ProjectWithCountsSchema,
  ProjectWithStatsSchema,
  UpdateProjectSchema,
} from '../schemas/projects';
import type { AppEnv } from '../types';

export const projectRoutes = new OpenAPIHono({ defaultHook: zodErrorHook });

function requireProjectOperator(c: Context): Response | null {
  if (!hasOperatorAccess(c)) {
    return errorResponse(c, 'FORBIDDEN', 'Legacy project recovery requires operator access');
  }
  return null;
}

function isDemoProject(project: { name: string; metadataJson: string | null }) {
  if (!project.metadataJson) return false;
  const metadata = JSON.parse(project.metadataJson) as Record<string, unknown>;
  return (
    metadata.demo_fixture_id === DEMO_WORKSPACE_FIXTURE.id ||
    (metadata.is_demo === true && project.name === DEMO_WORKSPACE_FIXTURE.project.name)
  );
}

function toApiProject(project: {
  projectId: string;
  namespaceId?: string | null;
  name: string;
  visibility: 'private' | 'unlisted' | 'public';
  createdAt: Date;
  metadataJson: string | null;
}) {
  return {
    project_id: project.projectId,
    name: project.name,
    visibility: project.visibility,
    created_at: project.createdAt.toISOString(),
    ...projectMetadataFields(project),
  };
}

// List projects route
const listProjectsRoute = createRoute({
  method: 'get',
  path: '/v1/projects',
  tags: ['Projects'],
  summary: 'List all projects',
  description:
    'Lists active projects by default. status=deleted lists only deleted projects the caller can restore or delete. Supports cursor-based pagination.',
  request: {
    query: PaginationQuerySchema.extend({
      cursor: z.string().optional(),
      include_counts: z.literal('false').optional(),
      include_fields: z
        .literal('true')
        .optional()
        .describe('With counts: also how many values main holds.'),
      namespace: NamespaceSlugSchema.optional(),
      q: z.string().trim().max(200).optional(),
      visibility: z.enum(['private', 'unlisted', 'public']).optional(),
      tags: z
        .union([z.string(), z.array(z.string())])
        .transform((tags) => (typeof tags === 'string' ? [tags] : tags))
        .pipe(RepositoryTagsSchema)
        .optional(),
      tag_query: z.string().trim().max(64).optional(),
      editable: z.literal('true').optional(),
      status: z.enum(['active', 'deleted']).default('active'),
      sort: z
        .enum(['updated'])
        .optional()
        .describe('With a cursor: the newest commit first. The default is the newest repository.'),
    }),
  },
  responses: {
    200: {
      description: 'List of projects',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(
            z.union([
              CursorPageResponseSchema(
                ProjectWithCountsSchema.partial({
                  conversations_count: true,
                  commits_count: true,
                  branches_count: true,
                  outputs_count: true,
                })
              ).extend({ status: z.literal('deleted').optional() }),
              ListProjectsResponseSchema,
            ])
          ),
        },
      },
    },
    403: {
      description: 'Namespace access denied',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Namespace not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    500: {
      description: 'Server error',
      content: {
        'application/json': {
          schema: ErrorResponseSchema,
        },
      },
    },
  },
});

projectRoutes.openapi(listProjectsRoute, async (c) => {
  const {
    limit,
    offset,
    cursor,
    include_counts,
    include_fields,
    namespace: namespaceSlug,
    status,
    q,
    visibility,
    tags,
    tag_query,
    editable,
    sort,
  } = c.req.valid('query');

  const enrichProjects = async (
    db: Awaited<ReturnType<typeof getDB>>,
    page: {
      projectId: string;
      name: string;
      visibility: 'private' | 'unlisted' | 'public';
      createdAt: Date;
      deletedAt: Date | null;
      metadataJson: string | null;
    }[],
    includeCounts: boolean,
    includeFields = false
  ) => {
    const projectIds = page.map((project) => project.projectId);
    const [detailsById, fieldsById, actionsById] = await Promise.all([
      timeRepositoryRead(c, 'list_metadata', () =>
        findProjectListDetails(db, projectIds, includeCounts)
      ),
      includeFields ? countMainFields(db, projectIds) : undefined,
      timeRepositoryRead(c, 'list_permissions', () =>
        listAuthorizedProjectActionsForPage(c, db, projectIds, {
          includeDeleted: status === 'deleted',
        })
      ),
    ]);
    return page.map((p) => {
      const actions = actionsById.get(p.projectId) ?? [];
      const { counts, lastChange, address } = detailsById.get(p.projectId) ?? {};
      return {
        ...(address ?? {
          namespace: null,
          canonical_path: null,
          path_status: 'pending_migration' as const,
        }),
        can_edit: actions.includes('project:edit'),
        can_delete: actions.includes('project:delete'),
        deleted_at: p.deletedAt?.toISOString() ?? null,
        ...(status === 'deleted'
          ? {
              can_restore: actions.includes('project:restore'),
              can_permanently_delete: actions.includes('project:delete'),
            }
          : {}),
        project_id: p.projectId,
        name: p.name,
        visibility: p.visibility,
        created_at: p.createdAt.toISOString(),
        ...projectMetadataFields(p),
        ...(includeCounts && {
          conversations_count: counts?.conversationsCount ?? 0,
          commits_count: counts?.commitsCount ?? 0,
          branches_count: counts?.branchesCount ?? 0,
          outputs_count: counts?.outputsCount ?? 0,
          last_change: lastChange ?? null,
          ...(fieldsById && { fields_count: fieldsById.get(p.projectId)?.fields ?? null }),
        }),
      };
    });
  };

  try {
    const db = await getDB();
    const userId = getUserId(c);
    const connected = getAppConnectionListAuthority(c);
    const authority = connected ?? getProjectListAuthority(c);
    if (!authority && !isAuthenticationDisabled()) {
      return errorResponse(c, 'FORBIDDEN', 'Project access denied');
    }
    const namespace = namespaceSlug
      ? await timeRepositoryRead(c, 'namespace_lookup', () =>
          findNamespaceBySlug(db, namespaceSlug)
        )
      : null;
    if (namespaceSlug && !namespace) {
      return errorResponse(c, 'NOT_FOUND', 'Namespace not found');
    }
    if (namespace) {
      const denied = await timeRepositoryRead(c, 'namespace_access', () =>
        assertNamespaceAccess(c, db, namespace, 'namespace:read')
      );
      if (denied) return denied;
    }
    if (status === 'active' && !namespaceSlug && !authority)
      await seedDemoWorkspaceIfEmpty(db, userId);
    const filters = {
      status,
      q,
      directory_search: true,
      visibility,
      tags,
      tag_query,
      authority,
      namespace_id: namespace?.namespaceId,
      // A connection to all projects reaches those its owner can connect an app to.
      ...(connected?.connection.all_projects
        ? { required_action: 'project:guests:manage' as const }
        : editable && status === 'active'
          ? { required_action: 'project:edit' as const }
          : {}),
    };

    // Cursor-based pagination mode
    if (cursor !== undefined) {
      const result = await timeRepositoryRead(c, 'list_page', () =>
        findProjects(db, {
          ...filters,
          cursor,
          sort,
          limit,
        })
      );
      const apiProjects = await enrichProjects(
        db,
        result.items,
        include_counts !== 'false',
        include_fields === 'true'
      );
      return c.json(
        {
          success: true as const,
          data: {
            items: apiProjects,
            next_cursor: result.next_cursor,
            has_more: result.has_more,
            ...(status === 'deleted' ? { status: 'deleted' as const } : {}),
          },
        },
        200
      );
    }

    // Legacy offset/limit mode
    const projects = await timeRepositoryRead(c, 'list_page', () =>
      findProjects(db, {
        ...filters,
        limit,
        offset,
      })
    );

    const apiProjects = await enrichProjects(db, projects, true);
    const countedProjects = apiProjects.map((project) => ({
      ...project,
      conversations_count: project.conversations_count ?? 0,
      commits_count: project.commits_count ?? 0,
      branches_count: project.branches_count ?? 0,
      outputs_count: project.outputs_count ?? 0,
    }));

    return c.json(
      {
        success: true as const,
        data: {
          projects: countedProjects,
          limit,
          offset,
          ...(status === 'deleted' ? { status: 'deleted' as const } : {}),
        },
      },
      200
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return c.json({ success: false as const, error: { code: 'LIST_FAILED', message } }, 500);
  }
});

async function seedDemoWorkspaceIfEmpty(
  db: Awaited<ReturnType<typeof getDB>>,
  userId: string | undefined
): Promise<void> {
  const conditions = [isNull(projects.deletedAt)];
  conditions.push(userId ? eq(projects.ownerId, userId) : isNull(projects.ownerId));

  const existing = await db
    .select({ projectId: projects.projectId })
    .from(projects)
    .where(and(...conditions))
    .limit(1);

  if (existing.length === 0) {
    await seedDemoWorkspace(db, { ownerId: userId ?? null });
  }
}

const unownedProjectsResponse = SuccessResponseSchema(
  z.object({ projects: z.array(ProjectSchema) })
);

const listUnownedProjectsRoute = createRoute({
  method: 'get',
  path: '/v1/projects/unowned',
  tags: ['Projects'],
  summary: 'List active legacy projects without an owner',
  description:
    'Operator-only recovery endpoint. Unowned projects are inaccessible to authenticated humans until explicitly claimed.',
  responses: {
    200: {
      description: 'Unowned projects',
      content: { 'application/json': { schema: unownedProjectsResponse } },
    },
    403: {
      description: 'Operator access required',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    500: {
      description: 'Server error',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

// @ts-expect-error - OpenAPI handler includes shared operator-denial response
projectRoutes.openapi(listUnownedProjectsRoute, async (c) => {
  const denied = requireProjectOperator(c);
  if (denied) return denied;

  try {
    const db = await getDB();
    const unowned = await findUnownedProjects(db);
    return c.json({ success: true as const, data: { projects: unowned.map(toApiProject) } }, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return c.json({ success: false as const, error: { code: 'LIST_FAILED', message } }, 500);
  }
});

const claimUnownedProjectsRoute = createRoute({
  method: 'post',
  path: '/v1/projects/claim-unowned',
  tags: ['Projects'],
  summary: 'Claim active legacy projects for the current operator',
  request: {
    body: {
      content: {
        'application/json': {
          schema: z.strictObject({ project_ids: z.array(z.string().min(1)).min(1).max(100) }),
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Projects claimed by the current operator',
      content: { 'application/json': { schema: unownedProjectsResponse } },
    },
    400: {
      description: 'Invalid request',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    403: {
      description: 'Operator access required',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    409: {
      description: 'Project capacity conflict',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    429: {
      description: 'Project admission rate limited',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    500: {
      description: 'Server error',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

projectRoutes.openapi(claimUnownedProjectsRoute, async (c) => {
  const denied = requireProjectOperator(c);
  if (denied) return denied;

  const userId = getUserId(c);
  if (!userId) {
    return errorResponse(c, 'FORBIDDEN', 'A human operator identity is required to claim projects');
  }

  try {
    const db = await getDB();
    const namespace = await findPersonalNamespaceByOwner(db, userId);
    if (!namespace) {
      return errorResponse(c, 'NOT_FOUND', 'Personal namespace not created yet');
    }
    const projectIds = c.req.valid('json').project_ids;
    const actor = resolveProjectLifecycleActor(c);
    if (!actor) return errorResponse(c, 'FORBIDDEN', 'A canonical actor is required');
    const claimed = await getProjectLifecyclePolicy(c).execute(
      {
        contractVersion: PROJECT_LIFECYCLE_POLICY_VERSION,
        operation: 'transfer',
        namespaceId: namespace.namespaceId,
        projects: projectIds.map((projectId) => ({
          projectId,
          fromNamespaceId: null,
          fromVisibility: 'private',
          toVisibility: 'private',
        })),
        actor,
      },
      () => claimUnownedProjects(db, userId, namespace.namespaceId, projectIds)
    );
    return c.json({ success: true as const, data: { projects: claimed.map(toApiProject) } }, 200);
  } catch (err) {
    const pathError = repositoryPathError(err);
    if (pathError) return errorResponse(c, pathError.code, pathError.message);
    if (err instanceof ProjectLifecyclePolicyDeniedError) {
      return c.json(
        { success: false as const, error: { code: err.code, message: err.message } },
        err.status
      );
    }
    const message = err instanceof Error ? err.message : 'Unknown error';
    return c.json({ success: false as const, error: { code: 'UPDATE_FAILED', message } }, 500);
  }
});

const ensureDemoWorkspaceRoute = createRoute({
  method: 'post',
  path: '/v1/projects/demo-workspace',
  tags: ['Projects'],
  summary: 'Create or return the bundled demo workspace',
  description:
    'Explicitly creates or restores the bundled fixture demo workspace. This is used by the first-run walkthrough and does not run during ordinary project creation.',
  responses: {
    200: {
      description: 'Demo workspace is available',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(ProjectSchema),
        },
      },
    },
    403: {
      description: 'Project admission denied',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    409: {
      description: 'Project capacity conflict',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    429: {
      description: 'Project admission rate limited',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    500: {
      description: 'Server error',
      content: {
        'application/json': {
          schema: ErrorResponseSchema,
        },
      },
    },
  },
});

projectRoutes.openapi(ensureDemoWorkspaceRoute, async (c) => {
  try {
    const db = await getDB();
    const userId = getUserId(c);
    const namespace = userId ? await findPersonalNamespaceByOwner(db, userId) : null;
    if (userId && !namespace) {
      return errorResponse(c, 'NOT_FOUND', 'Personal namespace not created yet');
    }
    if (namespace) {
      const denied = await assertNamespaceAccess(c, db, namespace, 'project:create');
      if (denied) return denied;
    }
    const existingProjects = await findProjects(db, {
      limit: 100,
      ...(userId ? { authority: getProjectListAuthority(c) } : {}),
    });
    const existingDemo = existingProjects.find(isDemoProject);
    if (existingDemo) {
      return c.json(
        {
          success: true as const,
          data: {
            ...toApiProject(existingDemo),
            ...(await getRepositoryAddress(db, existingDemo)),
          },
        },
        200
      );
    }

    const projectId = generateProjectId();
    const actor = resolveProjectLifecycleActor(c);
    if (!actor) return errorResponse(c, 'FORBIDDEN', 'A canonical actor is required');
    const mutate = () =>
      seedDemoWorkspace(db, {
        projectId,
        ownerId: userId ?? null,
        namespaceId: namespace?.namespaceId,
        resetDeleted: true,
      });
    const result = namespace
      ? await getProjectLifecyclePolicy(c).execute(
          {
            contractVersion: PROJECT_LIFECYCLE_POLICY_VERSION,
            operation: 'create',
            namespaceId: namespace.namespaceId,
            projects: [
              {
                projectId,
                fromNamespaceId: null,
                fromVisibility: null,
                toVisibility: 'private',
              },
            ],
            actor,
          },
          mutate
        )
      : await mutate();
    if (result.project) {
      return c.json(
        {
          success: true as const,
          data: {
            ...toApiProject(result.project),
            ...(await getRepositoryAddress(db, result.project)),
          },
        },
        200
      );
    }

    return c.json(
      {
        success: false as const,
        error: {
          code: 'DEMO_SEED_SKIPPED',
          message: 'Demo workspace could not be created. Reset the local demo seed and try again.',
        },
      },
      500
    );
  } catch (err) {
    const pathError = repositoryPathError(err);
    if (pathError) return errorResponse(c, pathError.code, pathError.message);
    if (err instanceof ProjectLifecyclePolicyDeniedError) {
      return c.json(
        { success: false as const, error: { code: err.code, message: err.message } },
        err.status
      );
    }
    const message = err instanceof Error ? err.message : 'Unknown error';
    return c.json({ success: false as const, error: { code: 'DEMO_SEED_FAILED', message } }, 500);
  }
});

// Create project route
const createProjectRoute = createRoute({
  method: 'post',
  path: '/v1/projects',
  tags: ['Projects'],
  summary: 'Create a new project',
  request: {
    body: {
      content: {
        'application/json': {
          schema: CreateProjectSchema,
        },
      },
    },
  },
  responses: {
    201: {
      description: 'Project created',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(ProjectSchema),
        },
      },
    },
    400: {
      description: 'Invalid request',
      content: {
        'application/json': {
          schema: ErrorResponseSchema,
        },
      },
    },
    403: {
      description: 'Project creation or publication is not authorized',
      content: {
        'application/json': {
          schema: ErrorResponseSchema,
        },
      },
    },
    404: {
      description: 'Namespace not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    409: {
      description: 'Project capacity conflict',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    429: {
      description: 'Project admission rate limited',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    500: {
      description: 'Server error',
      content: {
        'application/json': {
          schema: ErrorResponseSchema,
        },
      },
    },
  },
});

projectRoutes.openapi(createProjectRoute, async (c) => {
  const body = c.req.valid('json');
  const naming = inspectRepositoryName(body.name);
  if (!naming.valid)
    return c.json(
      { success: false as const, error: { code: naming.code!, message: naming.message! } },
      400
    );
  body.name = naming.name;
  if ([body.starter, body.template, body.copy].filter(Boolean).length > 1)
    return errorResponse(c, 'INVALID_REQUEST', 'Choose one thing to start from.');
  const visibility = body.visibility ?? 'private';
  if (visibility === 'public') {
    if (!body.confirm_publication)
      return errorResponse(
        c,
        'INVALID_REQUEST',
        'Public visibility requires explicit publication confirmation'
      );
    if (body.starter || body.template || body.copy || body.initialize_readme)
      return errorResponse(c, 'INVALID_REQUEST', 'Only an empty project can be created public.');
  } else if (body.confirm_publication || body.public_reading !== undefined) {
    return errorResponse(c, 'INVALID_REQUEST', 'Publication options require public visibility.');
  }
  const source: ProjectCopySource | undefined = body.template
    ? { kind: 'template', ...body.template }
    : body.copy && { kind: 'project', projectId: body.copy.project_id };

  const readme = body.initialize_readme
    ? initialRepositoryReadme(body.name, body.metadata?.description)
    : '';
  const readmeCheck = RepositoryReadmeSchema.safeParse(readme);
  if (!readmeCheck.success)
    return c.json(
      {
        success: false as const,
        error: { code: 'INVALID_INPUT', message: readmeCheck.error.issues[0]!.message },
      },
      400
    );

  const denied = assertProjectCreationAccess(c);
  if (denied) return denied;

  try {
    const db = await getDB();
    const userId = getUserId(c);
    const namespace = body.namespace
      ? await findNamespaceBySlug(db, body.namespace)
      : userId
        ? await findPersonalNamespaceByOwner(db, userId)
        : await findNamespaceBySlug(db, DEFAULT_ORGANIZATION_NAMESPACE_SLUG);
    if (!namespace) {
      return errorResponse(
        c,
        'NOT_FOUND',
        userId ? 'Personal namespace not created yet' : 'Namespace not found'
      );
    }
    const namespaceDenied = await assertNamespaceAccess(c, db, namespace, 'project:create');
    if (namespaceDenied) return namespaceDenied;
    if (visibility === 'public') {
      const denied = await assertNamespaceAccess(c, db, namespace, 'project:visibility:manage');
      if (denied) return denied;
    }
    const actor = resolveProjectLifecycleActor(c);
    if (!actor) return errorResponse(c, 'FORBIDDEN', 'A canonical actor is required');
    const projectId = generateProjectId();
    const project = await getProjectLifecyclePolicy(c).execute(
      {
        contractVersion: PROJECT_LIFECYCLE_POLICY_VERSION,
        operation: 'create',
        namespaceId: namespace.namespaceId,
        projects: [
          {
            projectId,
            fromNamespaceId: null,
            fromVisibility: null,
            toVisibility: visibility,
          },
        ],
        actor,
      },
      () =>
        db.transaction(async (transaction) => {
          const created = await insertProject(transaction, {
            projectId,
            name: body.name,
            metadata: body.metadata,
            repositoryProfile:
              body.initialize_readme || body.tags !== undefined
                ? { readme, tags: body.tags ?? [] }
                : undefined,
            ownerId: userId,
            namespaceId: namespace.namespaceId,
          });

          // Bootstrap the default 'main' branch in the same transaction so a
          // host never commits capacity for a partially-created repository.
          await ensureMainBranch(transaction, created.projectId);
          if (visibility === 'public') {
            const published = await applyProjectVisibility(c, transaction, {
              projectId,
              namespaceId: namespace.namespaceId,
              expectedVisibility: 'private',
              visibility,
              publicReading: body.public_reading,
              actor,
              publicationConfirmed: body.confirm_publication === true,
            });
            if (!published?.event || published.project.visibility !== 'public')
              throw new Error('Initial publication did not complete');
            return published.project;
          }
          if (body.starter === 'prd-v1') {
            const authority = await resolveCompatibilityTransitionWriteAuthority({
              db: transaction,
              apiKey: transitionApiKey(c),
              projectId: created.projectId,
              refName: 'main',
            });
            await commitRepositoryYOpsState({
              db: transaction,
              projectId: created.projectId,
              refName: 'main',
              expectedHead: null,
              target: createRepositoryYOpsStateFromSemanticContent(
                createPrdStarterContent(body.name)
              ),
              actor: authority.principal.actor,
              policyBindingSource: 'server-selected',
              ...(authority.policyBinding === null
                ? {}
                : { policyBinding: authority.policyBinding }),
              intent: 'Start from the product requirements template',
            });
          }
          if (source)
            await copyIntoProject(c, transaction, {
              projectId: created.projectId,
              owner: workspaceOwnerFromContext(c),
              source,
              withContent: (body.template ?? body.copy)!.with_content,
            });
          // Starting from something also fills in the description, tags and README.
          return (source && (await findProjectById(transaction, projectId))) || created;
        })
    );

    const apiProject = {
      ...(await getRepositoryAddress(db, project)),
      project_id: project.projectId,
      name: project.name,
      visibility: project.visibility,
      public_reading: project.publicReading,
      created_at: project.createdAt.toISOString(),
      ...projectMetadataFields(project),
    };

    return c.json({ success: true as const, data: apiProject }, 201);
  } catch (err) {
    const pathError = repositoryPathError(err);
    if (pathError) return errorResponse(c, pathError.code, pathError.message);
    if (err instanceof GuestPolicyDeniedError) return guestPolicyDenied(c, err);
    if (
      err instanceof ProjectLifecyclePolicyDeniedError ||
      err instanceof ProjectVisibilityPolicyDeniedError
    ) {
      return c.json(
        { success: false as const, error: { code: err.code, message: err.message } },
        err.status
      );
    }
    if (err instanceof StudioError) return errorResponse(c, err.code, err.message);
    const message = err instanceof Error ? err.message : 'Unknown error';
    return c.json({ success: false as const, error: { code: 'CREATE_FAILED', message } }, 500);
  }
});

// Get project by ID route
const getProjectRoute = createRoute({
  method: 'get',
  path: '/v1/projects/{id}',
  tags: ['Projects'],
  summary: 'Get project by ID with optional statistics',
  request: {
    params: IdParamSchema,
    query: z.object({ include_stats: z.enum(['true', 'false']).optional() }),
  },
  responses: {
    200: {
      description: 'Project details',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(z.union([ProjectWithStatsSchema, ProjectSchema])),
        },
      },
    },
    404: {
      description: 'Project not found',
      content: {
        'application/json': {
          schema: ErrorResponseSchema,
        },
      },
    },
    500: {
      description: 'Server error',
      content: {
        'application/json': {
          schema: ErrorResponseSchema,
        },
      },
    },
  },
});

// @ts-expect-error - OpenAPI handler return type
projectRoutes.openapi(getProjectRoute, async (c) => {
  const { id } = c.req.valid('param');

  try {
    const db = await getDB();

    // Access control check
    const checkedAccess = (c as Context<AppEnv>).get('repositoryReadAccess');
    const accessResult =
      checkedAccess?.projectId === id
        ? checkedAccess
        : await timeRepositoryRead(c, 'project_access', () =>
            assertProjectReadWithEditPermission(c, db, id)
          );
    if (accessResult instanceof Response) return accessResult;

    const includeStats = c.req.valid('query').include_stats !== 'false';
    const detailed = includeStats
      ? await timeRepositoryRead(c, 'project_details', () => findProjectWithStats(db, id))
      : null;
    const project = includeStats
      ? detailed
      : (accessResult.project ?? (await findProjectById(db, id)));

    if (!project) {
      return c.json(
        {
          success: false as const,
          error: { code: 'NOT_FOUND', message: `Project ${id} not found` },
        },
        404
      );
    }

    const stats = detailed?.stats;
    const [origin, address] = await Promise.all([
      findProjectOrigin(db, id),
      detailed?.address ??
        timeRepositoryRead(c, 'project_details', () => getRepositoryAddress(db, project)),
    ]);
    const apiProject = {
      ...(origin && {
        started_from: {
          kind: origin.sourceKind,
          name: origin.sourceName,
          version: origin.sourceVersion,
          title: origin.sourceTitle,
          with_content: origin.withContent,
          checkpoint_commit: origin.checkpointCommit,
        },
      }),
      ...address,
      project_id: project.projectId,
      name: project.name,
      visibility: project.visibility,
      public_reading: project.publicReading,
      created_at: project.createdAt.toISOString(),
      ...projectMetadataFields(project),
      provider_config: project.providerConfig ? JSON.parse(project.providerConfig) : null,
      ...(stats && {
        conversations_count: stats.conversationsCount,
        turns_count: stats.turnsCount,
        commits_count: stats.commitsCount,
        branches_count: stats.branchesCount,
        drafts_count: stats.draftsCount,
        outputs_count: stats.outputsCount,
      }),
      extraction_style: project.extractionStyle ?? null,
      namespace_id: project.namespaceId ?? null,
      can_edit: accessResult.canEdit === true,
      can_delete: accessResult.canDelete === true,
      can_manage_agent_access: accessResult.canManageAgentAccess === true,
    };

    return c.json({ success: true as const, data: apiProject }, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return c.json({ success: false as const, error: { code: 'GET_FAILED', message } }, 500);
  }
});

// Update project route
const updateProjectRoute = createRoute({
  method: 'put',
  path: '/v1/projects/{id}',
  tags: ['Projects'],
  summary: 'Update a project',
  request: {
    params: IdParamSchema,
    body: {
      content: {
        'application/json': {
          schema: UpdateProjectSchema,
        },
      },
    },
  },
  responses: {
    409: {
      description: 'Repository path occupied',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    200: {
      description: 'Project updated',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(ProjectSchema),
        },
      },
    },
    400: {
      description: 'Invalid request (e.g., unknown model)',
      content: {
        'application/json': {
          schema: ErrorResponseSchema,
        },
      },
    },
    404: {
      description: 'Project not found',
      content: {
        'application/json': {
          schema: ErrorResponseSchema,
        },
      },
    },
    500: {
      description: 'Server error',
      content: {
        'application/json': {
          schema: ErrorResponseSchema,
        },
      },
    },
  },
});

projectRoutes.openapi(updateProjectRoute, async (c) => {
  const { id } = c.req.valid('param');
  const body = c.req.valid('json');
  if (body.name !== undefined) {
    const naming = inspectRepositoryName(body.name);
    if (!naming.valid)
      return c.json(
        { success: false as const, error: { code: naming.code!, message: naming.message! } },
        400
      );
    body.name = naming.name;
  }
  const canonicalDefaultModel =
    body.default_model == null ? body.default_model : getCanonicalModelId(body.default_model);

  try {
    const db = await getDB();

    // Access control check
    const accessResult = await assertProjectAccess(c, db, id);
    if (accessResult instanceof Response) return accessResult;

    // Validate default_model against catalog if provided
    if (body.default_model != null && !getModelInfo(body.default_model)) {
      return c.json(
        {
          success: false as const,
          error: { code: 'INVALID_MODEL', message: `Unknown model: ${body.default_model}` },
        },
        400
      );
    }

    const project = await updateProject(db, id, {
      name: body.name,
      metadata: body.metadata,
      repositoryProfile: body.repository_profile,
      providerConfig:
        body.provider_config === undefined
          ? undefined
          : body.provider_config === null
            ? null
            : JSON.stringify(body.provider_config),
      defaultProvider: body.default_provider,
      defaultModel: canonicalDefaultModel,
      extractionStyle: body.extraction_style,
    });

    if (!project) {
      return c.json(
        {
          success: false as const,
          error: { code: 'NOT_FOUND', message: `Project ${id} not found` },
        },
        404
      );
    }

    const apiProject = {
      ...(await getRepositoryAddress(db, project)),
      project_id: project.projectId,
      name: project.name,
      visibility: project.visibility,
      public_reading: project.publicReading,
      created_at: project.createdAt.toISOString(),
      ...projectMetadataFields(project),
      provider_config: project.providerConfig ? JSON.parse(project.providerConfig) : null,
      default_provider: project.defaultProvider ?? null,
      default_model: project.defaultModel ?? null,
      extraction_style: project.extractionStyle ?? null,
    };

    return c.json({ success: true as const, data: apiProject }, 200);
  } catch (err) {
    const pathError = repositoryPathError(err);
    if (pathError) return errorResponse(c, pathError.code, pathError.message);
    const message = err instanceof Error ? err.message : 'Unknown error';
    return c.json({ success: false as const, error: { code: 'UPDATE_FAILED', message } }, 500);
  }
});

// Delete project route
const deleteProjectRoute = createRoute({
  method: 'delete',
  path: '/v1/projects/{id}',
  tags: ['Projects'],
  summary: 'Delete a project',
  description:
    'Soft-deletes a project by default, preserving its data and all address claims for restoration. Use ?permanent=true for irreversible deletion and release of its current and historical names.',
  request: {
    params: IdParamSchema,
    query: z.object({
      permanent: z.string().optional(),
      only_if_deleted: z.literal('true').optional(),
    }),
  },
  responses: {
    200: {
      description: 'Project deleted',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(
            z.object({ deleted: z.literal(true), project_id: z.string() })
          ),
        },
      },
    },
    409: {
      description: 'Repository is no longer deleted',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    403: {
      description: 'Access denied',
      content: {
        'application/json': {
          schema: ErrorResponseSchema,
        },
      },
    },
    404: {
      description: 'Project not found',
      content: {
        'application/json': {
          schema: ErrorResponseSchema,
        },
      },
    },
    500: {
      description: 'Server error',
      content: {
        'application/json': {
          schema: ErrorResponseSchema,
        },
      },
    },
  },
});

projectRoutes.openapi(deleteProjectRoute, async (c) => {
  const { id } = c.req.valid('param');
  const { permanent, only_if_deleted } = c.req.valid('query');

  try {
    const db = await getDB();

    if (permanent === 'true') {
      // Permanent delete: need access control including soft-deleted projects
      const accessResult = await assertProjectAccessIncludingDeleted(c, db, id);
      if (accessResult instanceof Response) return accessResult;

      const deleted = await permanentDeleteProject(db, id, {
        onlyIfDeleted: only_if_deleted === 'true',
      });
      if (!deleted) {
        if (only_if_deleted === 'true') {
          return c.json(
            {
              success: false as const,
              error: {
                code: 'REPOSITORY_STATE_CHANGED',
                message: 'Repository is no longer deleted. Refresh the list before continuing.',
              },
            },
            409
          );
        }
        return c.json(
          {
            success: false as const,
            error: { code: 'NOT_FOUND', message: `Project ${id} not found` },
          },
          404
        );
      }
    } else {
      // Soft delete
      const accessResult = await assertProjectAccess(c, db, id);
      if (accessResult instanceof Response) return accessResult;

      const deleted = await deleteProject(db, id);
      if (!deleted) {
        return c.json(
          {
            success: false as const,
            error: { code: 'NOT_FOUND', message: `Project ${id} not found` },
          },
          404
        );
      }
    }

    return c.json(
      { success: true as const, data: { deleted: true as const, project_id: id } },
      200
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return c.json({ success: false as const, error: { code: 'DELETE_FAILED', message } }, 500);
  }
});

// Restore project route
const restoreProjectRoute = createRoute({
  method: 'post',
  path: '/v1/projects/{id}/restore',
  tags: ['Projects'],
  summary: 'Restore a soft-deleted project with its original identity and address claims',
  request: {
    params: IdParamSchema,
  },
  responses: {
    400: {
      description: 'Repository name needs migration',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    200: {
      description: 'Project restored',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(ProjectSchema),
        },
      },
    },
    403: {
      description: 'Access denied',
      content: {
        'application/json': {
          schema: ErrorResponseSchema,
        },
      },
    },
    404: {
      description: 'Project not found or not deleted',
      content: {
        'application/json': {
          schema: ErrorResponseSchema,
        },
      },
    },
    409: {
      description: 'Project lifecycle conflict',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    429: {
      description: 'Project admission rate limited',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    500: {
      description: 'Server error',
      content: {
        'application/json': {
          schema: ErrorResponseSchema,
        },
      },
    },
  },
});

projectRoutes.openapi(restoreProjectRoute, async (c) => {
  const { id } = c.req.valid('param');

  try {
    const db = await getDB();

    // Access control: must check against the deleted row
    const accessResult = await assertProjectAccessIncludingDeleted(c, db, id);
    if (accessResult instanceof Response) return accessResult;
    const { namespaceId } = accessResult;
    const mutate = () =>
      namespaceId
        ? getGuestPolicy(c).execute(db, { namespaceId }, (guarded) => restoreProject(guarded, id))
        : restoreProject(db, id);
    let restored: Awaited<ReturnType<typeof restoreProject>>;
    if (accessResult.namespaceId) {
      const actor = resolveProjectLifecycleActor(c);
      if (!actor) return errorResponse(c, 'FORBIDDEN', 'A canonical actor is required');
      restored = await getProjectLifecyclePolicy(c).execute(
        {
          contractVersion: PROJECT_LIFECYCLE_POLICY_VERSION,
          operation: 'restore',
          namespaceId: accessResult.namespaceId,
          projects: [
            {
              projectId: accessResult.projectId,
              fromNamespaceId: accessResult.namespaceId,
              fromVisibility: accessResult.visibility,
              toVisibility: accessResult.visibility,
            },
          ],
          actor,
        },
        mutate
      );
    } else {
      // Namespace-less projects are supported only by the local/legacy OSS path.
      restored = await mutate();
    }
    if (!restored) {
      return c.json(
        {
          success: false as const,
          error: { code: 'NOT_FOUND', message: `Project ${id} not found or not deleted` },
        },
        404
      );
    }

    const apiProject = {
      ...(await getRepositoryAddress(db, restored)),
      project_id: restored.projectId,
      name: restored.name,
      visibility: restored.visibility,
      created_at: restored.createdAt.toISOString(),
      ...projectMetadataFields(restored),
    };

    return c.json({ success: true as const, data: apiProject }, 200);
  } catch (err) {
    const pathError = repositoryPathError(err);
    if (pathError) return errorResponse(c, pathError.code, pathError.message);
    if (err instanceof GuestPolicyDeniedError) return guestPolicyDenied(c, err);
    if (err instanceof ProjectLifecyclePolicyDeniedError) {
      return c.json(
        { success: false as const, error: { code: err.code, message: err.message } },
        err.status
      );
    }
    const message = err instanceof Error ? err.message : 'Unknown error';
    return c.json({ success: false as const, error: { code: 'RESTORE_FAILED', message } }, 500);
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// Hash Chain Verification (Upgrade #6)
// ═══════════════════════════════════════════════════════════════════════════

const VerifyChainResultSchema = z.object({
  valid: z.boolean(),
  total: z.number(),
  verified_depth: z.number(),
  entry_points: z.number(),
  errors: z.object({
    hash_mismatch: z.array(z.string()),
    parent_not_found: z.array(z.string()),
    other: z.array(z.string()),
  }),
  merkle_roots: z.record(z.string(), z.string()),
  merkle_mismatches: z.array(z.string()),
  truncated: z.boolean(),
  verified_at: z.string(),
});

const verifyProjectRoute = createRoute({
  method: 'get',
  path: '/v1/projects/{id}/verify',
  tags: ['Projects'],
  summary: 'Verify hash chain integrity for a project',
  request: {
    params: IdParamSchema,
  },
  responses: {
    200: {
      description: 'Verification result',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(VerifyChainResultSchema),
        },
      },
    },
    404: {
      description: 'Project not found',
      content: {
        'application/json': {
          schema: ErrorResponseSchema,
        },
      },
    },
    500: {
      description: 'Server error',
      content: {
        'application/json': {
          schema: ErrorResponseSchema,
        },
      },
    },
  },
});

// @ts-expect-error - OpenAPI handler return type
projectRoutes.openapi(verifyProjectRoute, async (c) => {
  const { id } = c.req.valid('param');

  try {
    const db = await getDB();

    // Access control check
    const accessResult = await assertProjectAccess(c, db, id);
    if (accessResult instanceof Response) return accessResult;

    const result = await verifyHashChain(db, id);

    return c.json({ success: true as const, data: result }, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return c.json({ success: false as const, error: { code: 'VERIFY_FAILED', message } }, 500);
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// Business Rules
// ═══════════════════════════════════════════════════════════════════════════

const BusinessRuleSchema = z.object({
  id: z.string().min(1),
  type: z.enum(['rule', 'llm']),
  rule: z.string().optional(),
  prompt: z.string().optional(),
  message: z.string().optional(),
  severity: z.enum(['error', 'warning']),
});

const putBusinessRulesRoute = createRoute({
  method: 'put',
  path: '/v1/projects/{id}/business-rules',
  tags: ['Projects'],
  summary: 'Update project business rules',
  request: {
    params: IdParamSchema,
    body: {
      content: {
        'application/json': {
          schema: z.strictObject({ rules: z.array(BusinessRuleSchema) }),
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Updated business rules',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(z.object({ rules: z.array(BusinessRuleSchema) })),
        },
      },
    },
    404: {
      description: 'Project not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

// @ts-expect-error - OpenAPI handler return type
projectRoutes.openapi(putBusinessRulesRoute, async (c) => {
  const { id } = c.req.valid('param');
  const { rules } = c.req.valid('json');
  try {
    const db = await getDB();

    // Access control check
    const accessResult = await assertProjectAccess(c, db, id);
    if (accessResult instanceof Response) return accessResult;

    const updated = await putBusinessRules(db, id, rules);
    return c.json({ success: true as const, data: { rules: updated } }, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return c.json({ success: false as const, error: { code: 'PUT_RULES_FAILED', message } }, 500);
  }
});
