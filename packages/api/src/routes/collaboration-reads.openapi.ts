import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  COLLABORATION_CONTRACT_VERSION,
  type CollaborationPrincipalView,
  ListNamespaceAccountsResponseSchema,
  ListNamespaceInvitationsResponseSchema,
  ListNamespaceMembersResponseSchema,
  ListProjectGuestsResponseSchema,
  ListProjectInvitationsResponseSchema,
  ListReceivedCollaborationInvitationsResponseSchema,
  ResolveCollaborationUsersResponseSchema,
  ResolveProjectActorsResponseSchema,
  SearchCollaborationUsersResponseSchema,
} from '@t3x-dev/api-client';
import {
  findNamespaceById,
  findUserById,
  findUserProfilesByIds,
  listNamespaceAccountFacts,
  listNamespaceInvitationViews,
  listNamespaceMemberViews,
  listProjectGrantViews,
  listProjectInvitationViews,
  listProjectMachineActors,
  listReceivedInvitationViews,
  type StoredNamespaceMemberView,
  type StoredPrincipalProfile,
  type StoredProjectGrantView,
  searchUserProfiles,
} from '@t3x-dev/storage';
import { getDB } from '../lib/db';
import { errorResponse, zodErrorHook } from '../lib/errors';
import {
  assertNamespaceAccess,
  authorizedNamespaceActionsFromFacts,
  getNamespaceCredentialScope,
  getNamespacePrincipal,
  listAuthorizedNamespaceActions,
} from '../lib/namespace-access';
import { assertProjectAccess, listAuthorizedProjectActions } from '../lib/project-access';
import { ErrorResponseSchema, SuccessResponseSchema } from '../schemas/common';

export const collaborationReadRoutes = new OpenAPIHono({ defaultHook: zodErrorHook });

const IdParamSchema = z.object({ id: z.string().trim().min(1).max(200) });
const UserSearchQuerySchema = z.object({ q: z.string().trim().min(2).max(64) });

function principalView(profile: StoredPrincipalProfile): CollaborationPrincipalView {
  return profile.kind === 'human'
    ? {
        kind: 'human',
        principal_id: profile.principalId,
        display_name: profile.displayName,
        email: profile.email,
        avatar_url: profile.avatarUrl || null,
      }
    : {
        kind: profile.kind,
        principal_id: profile.principalId,
        display_name: profile.displayName,
      };
}

function memberView({ membership, principal }: StoredNamespaceMemberView) {
  return {
    membership_id: membership.membershipId,
    namespace_id: membership.namespaceId,
    principal: principalView(principal),
    role: membership.role as 'owner' | 'admin' | 'editor' | 'viewer',
    status: membership.status as 'active' | 'revoked',
    created_at: membership.createdAt.toISOString(),
    updated_at: membership.updatedAt.toISOString(),
  };
}

function grantView({ grant, principal }: StoredProjectGrantView) {
  return {
    grant_id: grant.grantId,
    project_id: grant.projectId,
    principal: principalView(principal),
    role: grant.role as 'admin' | 'editor' | 'viewer',
    status: grant.status as 'active' | 'revoked',
    created_at: grant.createdAt.toISOString(),
    updated_at: grant.updatedAt.toISOString(),
    expires_at: grant.expiresAt?.toISOString() ?? null,
  };
}

const listAccountsRoute = createRoute({
  method: 'get',
  path: '/v1/namespaces',
  tags: ['Collaboration'],
  summary: 'List the current principal namespace accounts',
  responses: {
    200: {
      description: 'Current namespace accounts and server-authorized actions',
      content: {
        'application/json': { schema: SuccessResponseSchema(ListNamespaceAccountsResponseSchema) },
      },
    },
  },
});

collaborationReadRoutes.openapi(listAccountsRoute, async (c) => {
  const principal = getNamespacePrincipal(c);
  if (!principal || principal.kind !== 'human') {
    return c.json({
      success: true as const,
      data: { version: COLLABORATION_CONTRACT_VERSION, namespaces: [] },
    });
  }

  const accounts = await listNamespaceAccountFacts(await getDB(), {
    kind: principal.kind,
    principalId: principal.principal_id,
  });
  const credentialScope = getNamespaceCredentialScope(c);
  const visibleAccounts = credentialScope?.project_id
    ? []
    : credentialScope?.namespace_id
      ? accounts.filter(({ namespace }) => namespace.namespaceId === credentialScope.namespace_id)
      : accounts;
  return c.json({
    success: true as const,
    data: {
      version: COLLABORATION_CONTRACT_VERSION,
      namespaces: visibleAccounts.map(({ namespace, membership, principal: profile }) => ({
        namespace: {
          namespace_id: namespace.namespaceId,
          slug: namespace.slug,
          kind: namespace.kind as 'personal' | 'organization',
          display_name: namespace.displayName,
        },
        current_membership: memberView({ membership, principal: profile }),
        authorized_actions: authorizedNamespaceActionsFromFacts(
          principal,
          namespace.namespaceId,
          membership,
          credentialScope
        ),
      })),
    },
  });
});

const searchUsersRoute = createRoute({
  method: 'get',
  path: '/v1/users/search',
  tags: ['Collaboration'],
  summary: 'Search registered users for collaboration',
  request: { query: UserSearchQuerySchema },
  responses: {
    200: {
      description: 'Safe collaborator search results',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(SearchCollaborationUsersResponseSchema),
        },
      },
    },
    403: {
      description: 'Authentication required',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

collaborationReadRoutes.openapi(searchUsersRoute, async (c) => {
  const principal = getNamespacePrincipal(c);
  if (!principal || principal.kind !== 'human') {
    return errorResponse(c, 'FORBIDDEN', 'A signed-in user is required');
  }
  const { q } = c.req.valid('query');
  const results = await searchUserProfiles(await getDB(), q, {
    excludeUserId: principal.principal_id,
    limit: 8,
  });
  return c.json({
    success: true as const,
    data: {
      users: results.map((user) => ({
        user_id: user.id,
        username: user.username,
        display_name: user.name,
        avatar_url: user.avatarUrl || null,
      })),
    },
  });
});

const resolveUsersRoute = createRoute({
  method: 'post',
  path: '/v1/users/resolve',
  tags: ['Collaboration'],
  summary: 'Resolve public usernames from recorded user IDs',
  request: {
    body: {
      content: {
        'application/json': {
          schema: z
            .object({ ids: z.array(z.string().trim().min(1).max(200)).min(1).max(100) })
            .strict(),
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Public usernames for known user IDs',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(ResolveCollaborationUsersResponseSchema),
        },
      },
    },
    403: {
      description: 'Authentication required',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

collaborationReadRoutes.openapi(resolveUsersRoute, async (c) => {
  const principal = getNamespacePrincipal(c);
  if (!principal || principal.kind !== 'human') {
    return errorResponse(c, 'FORBIDDEN', 'A signed-in user is required');
  }
  const users = await findUserProfilesByIds(await getDB(), [...new Set(c.req.valid('json').ids)]);
  return c.json({
    success: true as const,
    data: {
      users: users.map((user) => ({
        user_id: user.id,
        username: user.username,
        display_name: user.name,
        avatar_url: user.avatarUrl || null,
        namespace: user.namespace,
      })),
    },
  });
});

const MACHINE_ACTOR = /^(agent|service):api-key:(.+)$/;

const resolveProjectActorsRoute = createRoute({
  method: 'get',
  path: '/v1/projects/{id}/actors',
  tags: ['Collaboration'],
  summary: 'Name the agents and services recorded in a project',
  request: {
    params: IdParamSchema,
    query: z.object({
      ids: z
        .string()
        .min(1)
        .max(15_000)
        .transform((value) => [...new Set(value.split(','))])
        .pipe(z.array(z.string().min(1).max(300)).max(50)),
    }),
  },
  responses: {
    200: {
      description: 'Names for actors whose credential belongs to this project',
      content: {
        'application/json': { schema: SuccessResponseSchema(ResolveProjectActorsResponseSchema) },
      },
    },
    403: {
      description: 'Project access denied',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Project not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

collaborationReadRoutes.openapi(resolveProjectActorsRoute, async (c) => {
  const db = await getDB();
  const { id } = c.req.valid('param');
  const access = await assertProjectAccess(c, db, id, 'project:read');
  if (access instanceof Response) return access;
  const recorded = c.req.valid('query').ids.flatMap((actorId) => {
    const [, kind, keyId] = MACHINE_ACTOR.exec(actorId) ?? [];
    return kind && keyId ? [{ actorId, kind, keyId }] : [];
  });
  const keys = await listProjectMachineActors(
    db,
    id,
    recorded.map((actor) => actor.keyId)
  );
  return c.json(
    {
      success: true as const,
      data: {
        actors: recorded.flatMap(({ actorId, kind, keyId }) => {
          const key = keys.find((entry) => entry.id === keyId && entry.kind === kind);
          return key
            ? [
                {
                  actor_id: actorId,
                  kind: kind as 'agent' | 'service',
                  name: key.name,
                  delegator: key.delegator
                    ? { user_id: key.delegator.id, username: key.delegator.username }
                    : null,
                },
              ]
            : [];
        }),
      },
    },
    200
  );
});

const listReceivedInvitationsRoute = createRoute({
  method: 'get',
  path: '/v1/invitations',
  tags: ['Collaboration'],
  summary: 'List invitations received by the current user',
  responses: {
    200: {
      description: 'Pending invitations for the authenticated user',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(ListReceivedCollaborationInvitationsResponseSchema),
        },
      },
    },
    403: {
      description: 'Authentication required',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

collaborationReadRoutes.openapi(listReceivedInvitationsRoute, async (c) => {
  const principal = getNamespacePrincipal(c);
  if (!principal || principal.kind !== 'human') {
    return errorResponse(c, 'FORBIDDEN', 'A signed-in user is required');
  }
  const db = await getDB();
  const user = await findUserById(db, principal.principal_id);
  const invitations = await listReceivedInvitationViews(db, {
    userId: principal.principal_id,
    verifiedEmail: user?.email_verified ? user.email : null,
  });
  return c.json({
    success: true as const,
    data: {
      invitations: invitations.map(({ invitation, namespace, project }) => ({
        invitation,
        namespace: { slug: namespace.slug, display_name: namespace.displayName },
        project,
      })),
    },
  });
});

const listMembersRoute = createRoute({
  method: 'get',
  path: '/v1/namespaces/{id}/members',
  tags: ['Collaboration'],
  summary: 'List namespace members',
  request: { params: IdParamSchema },
  responses: {
    200: {
      description: 'Namespace member projection',
      content: {
        'application/json': { schema: SuccessResponseSchema(ListNamespaceMembersResponseSchema) },
      },
    },
    403: {
      description: 'Access denied',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Namespace not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

collaborationReadRoutes.openapi(listMembersRoute, async (c) => {
  const db = await getDB();
  const { id } = c.req.valid('param');
  const namespace = await findNamespaceById(db, id);
  if (!namespace) return errorResponse(c, 'NOT_FOUND', 'Namespace not found');
  const denied = await assertNamespaceAccess(c, db, namespace, 'namespace:members:read');
  if (denied) return denied;

  return c.json({
    success: true as const,
    data: {
      version: COLLABORATION_CONTRACT_VERSION,
      namespace_id: id,
      authorized_actions: await listAuthorizedNamespaceActions(c, db, namespace),
      members: (await listNamespaceMemberViews(db, id)).map(memberView),
    },
  });
});

const listNamespaceInvitationsRoute = createRoute({
  method: 'get',
  path: '/v1/namespaces/{id}/invitations',
  tags: ['Collaboration'],
  summary: 'List namespace invitations',
  request: { params: IdParamSchema },
  responses: {
    200: {
      description: 'Safe namespace invitation projection',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(ListNamespaceInvitationsResponseSchema),
        },
      },
    },
    403: {
      description: 'Access denied',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Namespace not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

collaborationReadRoutes.openapi(listNamespaceInvitationsRoute, async (c) => {
  const db = await getDB();
  const { id } = c.req.valid('param');
  const namespace = await findNamespaceById(db, id);
  if (!namespace) return errorResponse(c, 'NOT_FOUND', 'Namespace not found');
  const denied = await assertNamespaceAccess(c, db, namespace, 'namespace:invitations:manage');
  if (denied) return denied;

  return c.json({
    success: true as const,
    data: {
      version: COLLABORATION_CONTRACT_VERSION,
      target_kind: 'namespace' as const,
      namespace_id: id,
      project_id: null,
      authorized_actions: await listAuthorizedNamespaceActions(c, db, namespace),
      invitations: await listNamespaceInvitationViews(db, id),
    },
  });
});

const listProjectGuestsRoute = createRoute({
  method: 'get',
  path: '/v1/projects/{id}/guests',
  tags: ['Collaboration'],
  summary: 'List project-scoped guests',
  request: { params: IdParamSchema },
  responses: {
    200: {
      description: 'Project guest projection',
      content: {
        'application/json': { schema: SuccessResponseSchema(ListProjectGuestsResponseSchema) },
      },
    },
    403: {
      description: 'Access denied',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Project not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

collaborationReadRoutes.openapi(listProjectGuestsRoute, async (c) => {
  const db = await getDB();
  const { id } = c.req.valid('param');
  const project = await assertProjectAccess(c, db, id, 'project:guests:manage');
  if (project instanceof Response) return project;
  if (!project.namespaceId) return errorResponse(c, 'FORBIDDEN', 'Project access denied');

  return c.json({
    success: true as const,
    data: {
      version: COLLABORATION_CONTRACT_VERSION,
      namespace_id: project.namespaceId,
      project_id: project.projectId,
      authorized_actions: await listAuthorizedProjectActions(c, db, id),
      guests: (await listProjectGrantViews(db, id)).map(grantView),
    },
  });
});

const listProjectInvitationsRoute = createRoute({
  method: 'get',
  path: '/v1/projects/{id}/invitations',
  tags: ['Collaboration'],
  summary: 'List project-scoped invitations',
  request: { params: IdParamSchema },
  responses: {
    200: {
      description: 'Safe project invitation projection',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(ListProjectInvitationsResponseSchema),
        },
      },
    },
    403: {
      description: 'Access denied',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Project not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

collaborationReadRoutes.openapi(listProjectInvitationsRoute, async (c) => {
  const db = await getDB();
  const { id } = c.req.valid('param');
  const project = await assertProjectAccess(c, db, id, 'project:guests:manage');
  if (project instanceof Response) return project;
  if (!project.namespaceId) return errorResponse(c, 'FORBIDDEN', 'Project access denied');

  return c.json({
    success: true as const,
    data: {
      version: COLLABORATION_CONTRACT_VERSION,
      target_kind: 'project' as const,
      namespace_id: project.namespaceId,
      project_id: project.projectId,
      authorized_actions: await listAuthorizedProjectActions(c, db, id),
      invitations: (await listProjectInvitationViews(db, id)).filter(
        (invitation) => invitation.target.kind === 'project'
      ),
    },
  });
});
