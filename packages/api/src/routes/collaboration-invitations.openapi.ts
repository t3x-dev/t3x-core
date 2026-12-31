import { randomUUID } from 'node:crypto';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  AcceptCollaborationInvitationRequestSchema,
  AcceptCollaborationInvitationResponseSchema,
  CollaborationMutationResultSchema,
  CreateCollaborationInvitationResponseSchema,
  CreateNamespaceInvitationRequestSchema,
  CreateProjectInvitationRequestSchema,
} from '@t3x-dev/api-client';
import {
  assertInvitationExpiry,
  assertInvitationMayBeAccepted,
  buildProjectTransferPlan,
  CollaborationInvariantError,
  type HumanPrincipalDto,
  NAMESPACE_ROLE_ACTIONS,
  type NamespaceRole,
} from '@t3x-dev/application';
import {
  type AnyDB,
  CollaborationStorageError,
  createPostgresCollaborationLifecycleUnitOfWork,
  findCollaborationInvitationViewById,
  findCollaborationInvitationViewByTokenHash,
  findNamespaceById,
  findNamespaceMembershipForPrincipal,
  findPersonalNamespaceByOwner,
  findProjectById,
  findUserById,
  findUserByUsername,
  lockCollaborationNamespace,
  repositoryPathError,
  type StoredCollaborationInvitationDto,
  type StoredCollaborationPrincipalDto,
} from '@t3x-dev/storage';
import type { Context } from 'hono';
import { mutation, principalView } from '../lib/collaboration-command-view';
import {
  hashCollaborationInvitationToken,
  issueCollaborationInvitationToken,
} from '../lib/collaboration-invitation-token';
import { getDB } from '../lib/db';
import { hasDbErrorCode } from '../lib/db-errors';
import { errorResponse, zodErrorHook } from '../lib/errors';
import { GuestPolicyDeniedError, getGuestPolicy, guestPolicyDenied } from '../lib/guest-policy';
import { assertNamespaceAccess, getNamespacePrincipal } from '../lib/namespace-access';
import { assertProjectAccess } from '../lib/project-access';
import {
  getProjectLifecyclePolicy,
  PROJECT_LIFECYCLE_POLICY_VERSION,
  ProjectLifecyclePolicyDeniedError,
} from '../lib/project-lifecycle-policy';
import { letIn } from '../lib/shared-main';
import { ErrorResponseSchema, SuccessResponseSchema } from '../schemas/common';

export const collaborationInvitationRoutes = new OpenAPIHono({ defaultHook: zodErrorHook });

const IdParamSchema = z.object({ id: z.string().trim().min(1).max(200) });

class InvitationRouteError extends Error {
  constructor(
    readonly code: 'NOT_FOUND' | 'FORBIDDEN' | 'HASH_CONFLICT',
    message: string
  ) {
    super(message);
  }
}

function invitationError(c: Parameters<typeof errorResponse>[0], error: unknown) {
  if (error instanceof GuestPolicyDeniedError) return guestPolicyDenied(c, error);
  if (error instanceof ProjectLifecyclePolicyDeniedError) {
    return c.json(
      { success: false as const, error: { code: error.code, message: error.message } },
      error.status === 403 ? 403 : 409
    );
  }
  const pathError = repositoryPathError(error);
  if (pathError?.code === 'NAME_OCCUPIED') {
    return errorResponse(
      c,
      'NAME_OCCUPIED',
      'You already have a repository with this name. Rename yours, then accept again.'
    );
  }
  if (pathError) return errorResponse(c, pathError.code, pathError.message);
  if (error instanceof InvitationRouteError) {
    return errorResponse(c, error.code, error.message);
  }
  if (error instanceof CollaborationInvariantError) {
    if (error.code === 'INVITATION_RECIPIENT_MISMATCH') {
      return errorResponse(c, 'FORBIDDEN', error.message, { reason: error.code });
    }
    return errorResponse(c, 'HASH_CONFLICT', error.message, { reason: error.code });
  }
  if (error instanceof CollaborationStorageError) {
    const code = error.code === 'NAMESPACE_NOT_FOUND' ? 'NOT_FOUND' : 'HASH_CONFLICT';
    return errorResponse(c, code, error.message, { reason: error.code });
  }
  if (hasDbErrorCode(error, '23505')) {
    return errorResponse(
      c,
      'HASH_CONFLICT',
      'This user already has a pending invitation. Revoke it before creating a new one.'
    );
  }
  const message = error instanceof Error ? error.message : 'Invitation mutation failed';
  return errorResponse(c, 'UPDATE_FAILED', message);
}

function safeInvitation(input: {
  invitationId: string;
  target: StoredCollaborationInvitationDto['target'];
  recipient: StoredCollaborationInvitationDto['recipient'];
  role: 'owner' | 'admin' | 'editor' | 'viewer';
  actor: StoredCollaborationPrincipalDto;
  evaluatedAt: string;
  expiresAt: string;
}): StoredCollaborationInvitationDto {
  return {
    invitation_id: input.invitationId,
    target: input.target,
    recipient: input.recipient,
    role: input.role,
    status: 'pending',
    created_by: input.actor,
    created_at: input.evaluatedAt,
    updated_at: input.evaluatedAt,
    expires_at: input.expiresAt,
    accepted_at: null,
    accepted_by_user_id: null,
    revoked_at: null,
    expired_at: null,
  } as StoredCollaborationInvitationDto;
}

function storeInvitation(
  c: Context,
  db: AnyDB,
  invitation: StoredCollaborationInvitationDto & { token_hash: string }
) {
  const namespaceId = invitation.target.namespace_id;
  return getGuestPolicy(c).execute(db, { namespaceId }, (guarded) =>
    createPostgresCollaborationLifecycleUnitOfWork(guarded).transaction(async (transaction) => {
      await transaction.lockNamespace(namespaceId);
      await transaction.createInvitation(invitation);
    })
  );
}

function acceptStoredInvitation(
  c: Context,
  db: AnyDB,
  invitation: StoredCollaborationInvitationDto,
  actor: HumanPrincipalDto
) {
  if (invitation.target.kind === 'project' && invitation.role === 'owner') {
    return acceptProjectOffer(c, db, invitation, invitation.target, actor);
  }
  return getGuestPolicy(c).execute(db, { namespaceId: invitation.target.namespace_id }, (guarded) =>
    letIn(
      guarded,
      invitation.target.kind === 'project'
        ? { projectId: invitation.target.project_id }
        : { namespaceId: invitation.target.namespace_id },
      (tx) => acceptGuardedInvitation(tx, invitation, actor)
    )
  );
}

/** An offer needs somebody who can receive the repository, in an account of their own. */
async function assertMayBeOfferedTo(db: AnyDB, userId: string | null, namespaceId: string) {
  const account = userId ? await findPersonalNamespaceByOwner(db, userId) : null;
  if (!account) {
    throw new InvitationRouteError(
      'HASH_CONFLICT',
      'Only a person with their own account can receive this repository.'
    );
  }
  if (account.namespaceId === namespaceId) {
    throw new InvitationRouteError('HASH_CONFLICT', 'This person already owns the repository.');
  }
}

/** Move an offered repository to the account of the person who accepts it. */
async function acceptProjectOffer(
  c: Context,
  db: AnyDB,
  offer: StoredCollaborationInvitationDto,
  {
    project_id: projectId,
    namespace_id: sourceNamespaceId,
  }: { project_id: string; namespace_id: string },
  actor: HumanPrincipalDto
) {
  const evaluatedAt = new Date().toISOString();
  // The limits of the new account are checked next, so a stranger must stop here.
  assertInvitationMayBeAccepted({
    invitation: offer,
    actor,
    verified_emails: [],
    evaluated_at: evaluatedAt,
  });
  const account = await findPersonalNamespaceByOwner(db, actor.principal_id);
  const project = await findProjectById(db, projectId);
  if (!account || !project || project.namespaceId !== sourceNamespaceId) {
    throw new InvitationRouteError('NOT_FOUND', 'This repository is no longer available.');
  }
  const targetNamespaceId = account.namespaceId;
  const plan = buildProjectTransferPlan({
    project_id: projectId,
    source_namespace_id: sourceNamespaceId,
    target_namespace_id: targetNamespaceId,
  });

  const move = async (guarded: AnyDB) => {
    // Somebody who left the account since must not be able to give its repositories away.
    const sender = await findNamespaceMembershipForPrincipal(guarded, {
      namespaceId: sourceNamespaceId,
      principal: {
        kind: offer.created_by.kind,
        principalId: offer.created_by.principal_id,
      },
    });
    if (
      sender?.status !== 'active' ||
      !NAMESPACE_ROLE_ACTIONS[sender.role as NamespaceRole].includes('project:transfer')
    ) {
      throw new InvitationRouteError(
        'HASH_CONFLICT',
        'The person who offered this repository can no longer give it away.'
      );
    }
    await createPostgresCollaborationLifecycleUnitOfWork(guarded).transaction(
      async (transaction) => {
        const invitation = await transaction.findInvitationByIdForUpdate(offer.invitation_id);
        if (!invitation) throw new InvitationRouteError('NOT_FOUND', 'Invitation not found');
        assertInvitationMayBeAccepted({
          invitation,
          actor,
          verified_emails: [],
          evaluated_at: evaluatedAt,
        });
        await transaction.acceptInvitation({
          invitationId: invitation.invitation_id,
          acceptedByUserId: actor.principal_id,
          acceptedAt: evaluatedAt,
        });
        await transaction.applyProjectTransfer(plan);
      }
    );
  };

  await getProjectLifecyclePolicy(c).execute(
    {
      contractVersion: PROJECT_LIFECYCLE_POLICY_VERSION,
      operation: 'transfer',
      namespaceId: targetNamespaceId,
      projects: [
        {
          projectId,
          fromNamespaceId: sourceNamespaceId,
          fromVisibility: project.visibility,
          toVisibility: project.visibility,
        },
      ],
      actor: { kind: 'human', id: actor.principal_id },
    },
    () =>
      db.transaction(async (tx: AnyDB) => {
        // Two repositories that cross each other must take these locks in the same order.
        for (const id of [sourceNamespaceId, targetNamespaceId].sort()) {
          await lockCollaborationNamespace(tx, id);
        }
        await getGuestPolicy(c).execute(tx, { namespaceId: targetNamespaceId }, move);
      })
  );
  return {
    authority: {
      kind: 'project_ownership' as const,
      project_id: projectId,
      namespace_id: targetNamespaceId,
    },
    mutation: mutation('invitation.accept', evaluatedAt),
  };
}

async function acceptGuardedInvitation(
  db: AnyDB,
  firstRead: StoredCollaborationInvitationDto,
  actor: HumanPrincipalDto
) {
  const user = await findUserById(db, actor.principal_id);
  const verifiedEmails = user?.email_verified && user.email ? [user.email] : [];
  const evaluatedAt = new Date().toISOString();
  const authority = await createPostgresCollaborationLifecycleUnitOfWork(db).transaction(
    async (transaction) => {
      await transaction.lockNamespace(firstRead.target.namespace_id);
      const invitation = await transaction.findInvitationByIdForUpdate(firstRead.invitation_id);
      if (!invitation || invitation.target.namespace_id !== firstRead.target.namespace_id) {
        throw new InvitationRouteError('NOT_FOUND', 'Invitation not found');
      }
      assertInvitationMayBeAccepted({
        invitation,
        actor,
        verified_emails: verifiedEmails,
        evaluated_at: evaluatedAt,
      });

      if (invitation.role === 'owner') {
        throw new InvitationRouteError('HASH_CONFLICT', 'This invitation changed. Open it again.');
      }
      const materialized =
        invitation.target.kind === 'namespace'
          ? {
              kind: 'namespace_membership' as const,
              membership: await transaction.upsertNamespaceMembership({
                namespaceId: invitation.target.namespace_id,
                principal: actor,
                role: invitation.role,
              }),
            }
          : {
              kind: 'project_grant' as const,
              grant: await transaction.upsertProjectGrant({
                namespaceId: invitation.target.namespace_id,
                projectId: invitation.target.project_id,
                principal: actor,
                role: invitation.role,
                expiresAt: null,
              }),
            };
      await transaction.acceptInvitation({
        invitationId: invitation.invitation_id,
        acceptedByUserId: actor.principal_id,
        acceptedAt: evaluatedAt,
      });
      return materialized;
    }
  );

  return {
    authority:
      authority.kind === 'namespace_membership'
        ? {
            kind: authority.kind,
            membership: {
              ...authority.membership,
              principal: principalView(authority.membership.principal),
            },
          }
        : {
            kind: authority.kind,
            grant: {
              ...authority.grant,
              principal: principalView(authority.grant.principal),
            },
          },
    mutation: mutation('invitation.accept', evaluatedAt),
  };
}

const createNamespaceInvitationRoute = createRoute({
  method: 'post',
  path: '/v1/namespaces/{id}/invitations',
  tags: ['Collaboration'],
  summary: 'Create a recipient-bound namespace invitation',
  request: {
    params: IdParamSchema,
    body: { content: { 'application/json': { schema: CreateNamespaceInvitationRequestSchema } } },
  },
  responses: {
    201: {
      description: 'Namespace invitation created',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(CreateCollaborationInvitationResponseSchema),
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
    409: {
      description: 'Invitation conflict',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

collaborationInvitationRoutes.openapi(createNamespaceInvitationRoute, async (c) => {
  const db = await getDB();
  const { id } = c.req.valid('param');
  const namespace = await findNamespaceById(db, id);
  if (!namespace) return errorResponse(c, 'NOT_FOUND', 'Namespace not found');
  const denied = await assertNamespaceAccess(c, db, namespace, 'namespace:invitations:manage');
  if (denied) return denied;
  const actor = getNamespacePrincipal(c);
  if (!actor) return errorResponse(c, 'FORBIDDEN', 'Authenticated principal required');
  const evaluatedAt = new Date().toISOString();

  try {
    const input = c.req.valid('json');
    assertInvitationExpiry({ expires_at: input.expires_at, evaluated_at: evaluatedAt });
    const issued = issueCollaborationInvitationToken();
    const invitation = safeInvitation({
      invitationId: `inv_${randomUUID().replaceAll('-', '')}`,
      target: { kind: 'namespace', namespace_id: id, project_id: null },
      recipient: {
        user_id: input.recipient.user_id,
        email: input.recipient.email?.trim().toLowerCase() ?? null,
      },
      role: input.role,
      actor,
      evaluatedAt,
      expiresAt: input.expires_at,
    });
    await storeInvitation(c, db, { ...invitation, token_hash: issued.tokenHash });
    return c.json(
      {
        success: true as const,
        data: {
          invitation,
          delivery: invitation.recipient.user_id
            ? { mode: 'inbox' as const, token: null }
            : { mode: 'manual' as const, token: issued.token },
          mutation: mutation('invitation.create', evaluatedAt),
        },
      },
      201
    );
  } catch (error) {
    return invitationError(c, error);
  }
});

const createProjectInvitationRoute = createRoute({
  method: 'post',
  path: '/v1/projects/{id}/invitations',
  tags: ['Collaboration'],
  summary: 'Create a recipient-bound project invitation',
  request: {
    params: IdParamSchema,
    body: { content: { 'application/json': { schema: CreateProjectInvitationRequestSchema } } },
  },
  responses: {
    201: {
      description: 'Project invitation created',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(CreateCollaborationInvitationResponseSchema),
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
    409: {
      description: 'Invitation conflict',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

collaborationInvitationRoutes.openapi(createProjectInvitationRoute, async (c) => {
  const db = await getDB();
  const { id } = c.req.valid('param');
  const input = c.req.valid('json');
  const offer = input.role === 'owner';
  const project = await assertProjectAccess(
    c,
    db,
    id,
    offer ? 'project:transfer' : 'project:guests:manage'
  );
  if (project instanceof Response) return project;
  if (!project.namespaceId) return errorResponse(c, 'FORBIDDEN', 'Project access denied');
  const actor = getNamespacePrincipal(c);
  if (!actor) return errorResponse(c, 'FORBIDDEN', 'Authenticated principal required');
  const evaluatedAt = new Date().toISOString();

  try {
    assertInvitationExpiry({ expires_at: input.expires_at, evaluated_at: evaluatedAt });
    const recipient =
      'username' in input.recipient ? await findUserByUsername(db, input.recipient.username) : null;
    if ('username' in input.recipient && !recipient) {
      throw new InvitationRouteError('NOT_FOUND', 'Invitation recipient not found');
    }
    const userId = recipient?.id ?? ('user_id' in input.recipient ? input.recipient.user_id : null);
    if (offer) await assertMayBeOfferedTo(db, userId, project.namespaceId);
    const issued = issueCollaborationInvitationToken();
    const invitation = safeInvitation({
      invitationId: `inv_${randomUUID().replaceAll('-', '')}`,
      target: { kind: 'project', namespace_id: project.namespaceId, project_id: id },
      recipient: {
        user_id: userId,
        email:
          !offer && 'email' in input.recipient
            ? (input.recipient.email?.trim().toLowerCase() ?? null)
            : null,
      },
      role: input.role,
      actor,
      evaluatedAt,
      expiresAt: input.expires_at,
    });
    await storeInvitation(c, db, { ...invitation, token_hash: issued.tokenHash });
    return c.json(
      {
        success: true as const,
        data: {
          invitation,
          delivery: invitation.recipient.user_id
            ? { mode: 'inbox' as const, token: null }
            : { mode: 'manual' as const, token: issued.token },
          mutation: mutation('invitation.create', evaluatedAt),
        },
      },
      201
    );
  } catch (error) {
    return invitationError(c, error);
  }
});

const revokeInvitationRoute = createRoute({
  method: 'delete',
  path: '/v1/invitations/{id}',
  tags: ['Collaboration'],
  summary: 'Revoke one invitation through its stored target authority',
  request: { params: IdParamSchema },
  responses: {
    200: {
      description: 'Invitation revoked or already revoked',
      content: {
        'application/json': { schema: SuccessResponseSchema(CollaborationMutationResultSchema) },
      },
    },
    403: {
      description: 'Access denied',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Invitation not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    409: {
      description: 'Invitation conflict',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

collaborationInvitationRoutes.openapi(revokeInvitationRoute, async (c) => {
  const db = await getDB();
  const { id } = c.req.valid('param');
  const invitation = await findCollaborationInvitationViewById(db, id);
  if (!invitation) return errorResponse(c, 'NOT_FOUND', 'Invitation not found');

  if (invitation.target.kind === 'namespace') {
    const namespace = await findNamespaceById(db, invitation.target.namespace_id);
    if (!namespace) return errorResponse(c, 'NOT_FOUND', 'Invitation target not found');
    const denied = await assertNamespaceAccess(c, db, namespace, 'namespace:invitations:manage');
    if (denied) return denied;
  } else {
    const project = await assertProjectAccess(
      c,
      db,
      invitation.target.project_id,
      'project:guests:manage'
    );
    if (project instanceof Response) return project;
    if (project.namespaceId !== invitation.target.namespace_id) {
      return errorResponse(c, 'FORBIDDEN', 'Invitation target mismatch');
    }
  }

  const evaluatedAt = new Date().toISOString();
  try {
    const outcome = await createPostgresCollaborationLifecycleUnitOfWork(db).transaction(
      async (transaction) => {
        await transaction.lockNamespace(invitation.target.namespace_id);
        const current = await transaction.findInvitationByIdForUpdate(id);
        if (!current || current.target.namespace_id !== invitation.target.namespace_id) {
          throw new InvitationRouteError('NOT_FOUND', 'Invitation not found');
        }
        if (current.status === 'revoked') return 'unchanged' as const;
        await transaction.revokeInvitation(id, evaluatedAt);
        return 'applied' as const;
      }
    );
    return c.json({
      success: true as const,
      data: mutation('invitation.revoke', evaluatedAt, outcome),
    });
  } catch (error) {
    return invitationError(c, error);
  }
});

const acceptInvitationRoute = createRoute({
  method: 'post',
  path: '/v1/invitations/accept',
  tags: ['Collaboration'],
  summary: 'Accept an invitation as its recipient',
  request: {
    body: {
      content: { 'application/json': { schema: AcceptCollaborationInvitationRequestSchema } },
    },
  },
  responses: {
    200: {
      description: 'Invitation accepted and authority materialized atomically',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(AcceptCollaborationInvitationResponseSchema),
        },
      },
    },
    403: {
      description: 'Recipient mismatch',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Invitation not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    409: {
      description: 'Invitation conflict',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

collaborationInvitationRoutes.openapi(acceptInvitationRoute, async (c) => {
  const db = await getDB();
  const actor = getNamespacePrincipal(c);
  if (!actor || actor.kind !== 'human') {
    return errorResponse(c, 'FORBIDDEN', 'A signed-in user is required');
  }
  const humanActor: HumanPrincipalDto = {
    kind: 'human',
    principal_id: actor.principal_id,
  };
  const { token } = c.req.valid('json');
  const tokenHash = hashCollaborationInvitationToken(token);
  if (!tokenHash) return errorResponse(c, 'NOT_FOUND', 'Invitation not found');
  const firstRead = await findCollaborationInvitationViewByTokenHash(db, tokenHash);
  if (!firstRead) return errorResponse(c, 'NOT_FOUND', 'Invitation not found');

  try {
    return c.json({
      success: true as const,
      data: await acceptStoredInvitation(c, db, firstRead, humanActor),
    });
  } catch (error) {
    return invitationError(c, error);
  }
});

const acceptInvitationByIdRoute = createRoute({
  method: 'post',
  path: '/v1/invitations/{id}/accept',
  tags: ['Collaboration'],
  summary: 'Accept an inbox invitation as its recipient',
  request: { params: IdParamSchema },
  responses: {
    200: {
      description: 'Invitation accepted and authority materialized atomically',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(AcceptCollaborationInvitationResponseSchema),
        },
      },
    },
    403: {
      description: 'Recipient mismatch',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Invitation not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    409: {
      description: 'Invitation conflict',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

collaborationInvitationRoutes.openapi(acceptInvitationByIdRoute, async (c) => {
  const actor = getNamespacePrincipal(c);
  if (!actor || actor.kind !== 'human') {
    return errorResponse(c, 'FORBIDDEN', 'A signed-in user is required');
  }
  const db = await getDB();
  const invitation = await findCollaborationInvitationViewById(db, c.req.valid('param').id);
  if (!invitation) return errorResponse(c, 'NOT_FOUND', 'Invitation not found');
  try {
    return c.json({
      success: true as const,
      data: await acceptStoredInvitation(c, db, invitation, {
        kind: 'human',
        principal_id: actor.principal_id,
      }),
    });
  } catch (error) {
    return invitationError(c, error);
  }
});

const declineInvitationRoute = createRoute({
  method: 'post',
  path: '/v1/invitations/{id}/decline',
  tags: ['Collaboration'],
  summary: 'Decline an inbox invitation as its recipient',
  request: { params: IdParamSchema },
  responses: {
    200: {
      description: 'Invitation declined',
      content: {
        'application/json': { schema: SuccessResponseSchema(CollaborationMutationResultSchema) },
      },
    },
    403: {
      description: 'Recipient mismatch',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Invitation not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    409: {
      description: 'Invitation conflict',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

collaborationInvitationRoutes.openapi(declineInvitationRoute, async (c) => {
  const actor = getNamespacePrincipal(c);
  if (!actor || actor.kind !== 'human') {
    return errorResponse(c, 'FORBIDDEN', 'A signed-in user is required');
  }
  const db = await getDB();
  const id = c.req.valid('param').id;
  const firstRead = await findCollaborationInvitationViewById(db, id);
  if (!firstRead) return errorResponse(c, 'NOT_FOUND', 'Invitation not found');
  const user = await findUserById(db, actor.principal_id);
  const evaluatedAt = new Date().toISOString();
  try {
    await createPostgresCollaborationLifecycleUnitOfWork(db).transaction(async (transaction) => {
      await transaction.lockNamespace(firstRead.target.namespace_id);
      const invitation = await transaction.findInvitationByIdForUpdate(id);
      if (!invitation || invitation.target.namespace_id !== firstRead.target.namespace_id) {
        throw new InvitationRouteError('NOT_FOUND', 'Invitation not found');
      }
      assertInvitationMayBeAccepted({
        invitation,
        actor: { kind: 'human', principal_id: actor.principal_id },
        verified_emails: user?.email_verified && user.email ? [user.email] : [],
        evaluated_at: evaluatedAt,
      });
      await transaction.revokeInvitation(id, evaluatedAt);
    });
    return c.json({
      success: true as const,
      data: mutation('invitation.revoke', evaluatedAt),
    });
  } catch (error) {
    return invitationError(c, error);
  }
});
