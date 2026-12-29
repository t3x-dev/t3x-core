/**
 * Project Access Control
 *
 * Canonical authority model: projects belong to one namespace and current
 * namespace membership or an exact project grant authorizes the principal.
 * owner_id is historical provenance only.
 *
 * Access rules:
 * - Project not found → 404
 * - Explicit AUTH_DISABLED local mode → allow
 * - Authenticated principals load current stored membership/grant facts
 * - Machine credentials additionally require an exact project binding
 * - Otherwise → 403
 */

import {
  type CanonicalPrincipalDto,
  evaluateProjectAction,
  MEMBERSHIP_STATUSES,
  NAMESPACE_ROLES,
  type NamespaceMembershipDto,
  PRINCIPAL_KINDS,
  PROJECT_ACTIONS,
  PROJECT_GRANT_ROLES,
  type ProjectAction,
  type ProjectGrantDto,
  type TrustedNamespaceAuthorityFacts,
} from '@t3x-dev/application';
import type { ApiKeyPrincipalKind } from '@t3x-dev/core';
import type { AnyDB } from '@t3x-dev/storage';
import {
  findProjectAuthorityFacts,
  findProjectById,
  findProjectByIdIncludingDeleted,
  findProjectsAuthorityFacts,
  listTransitionCommitProjectIds,
  type NamespaceMembershipRecord,
  type ProjectGrantRecord,
  type StoredProjectAuthorityFacts,
} from '@t3x-dev/storage';
import type { Context } from 'hono';
import type { AppEnv } from '../types';
import { isAuthenticationDisabled } from './auth-config';
import { logAuthorizationDenial } from './authorization-denial-audit';
import { createError, type ErrorCode } from './errors';
import { getRequestPrincipal } from './request-principal';
import { resolveProjectRouteAction } from './route-action-policy';

export interface ProjectAccessPrincipal {
  userId: string | null | undefined;
  projectId: string | null | undefined;
  namespaceId?: string | null | undefined;
  principalKind: ApiKeyPrincipalKind | undefined;
  keyId?: string | null | undefined;
}

export type ProjectAccessDecision =
  | {
      allowed: true;
      project: NonNullable<Awaited<ReturnType<typeof findProjectById>>>;
      canEdit?: boolean;
      canManageAgentAccess?: boolean;
    }
  | {
      allowed: false;
      status: 403 | 404;
      code: 'FORBIDDEN' | 'NOT_FOUND';
      message: string;
      reason: string;
      deniedAction?: ProjectAction;
    };

function includesValue<T extends string>(values: readonly T[], value: string): value is T {
  return values.includes(value as T);
}

function canonicalPrincipal(principal: ProjectAccessPrincipal): CanonicalPrincipalDto | null {
  const kind = principal.principalKind ?? 'human';
  if (!includesValue(PRINCIPAL_KINDS, kind)) return null;
  const principalId = kind === 'human' ? principal.userId : principal.keyId;
  return principalId ? { kind, principal_id: principalId } : null;
}

function membershipDto(record: NamespaceMembershipRecord | null): NamespaceMembershipDto | null {
  if (!record) return null;
  if (
    !includesValue(PRINCIPAL_KINDS, record.principalKind) ||
    !includesValue(NAMESPACE_ROLES, record.role) ||
    !includesValue(MEMBERSHIP_STATUSES, record.status)
  ) {
    return null;
  }
  return {
    membership_id: record.membershipId,
    namespace_id: record.namespaceId,
    principal: { kind: record.principalKind, principal_id: record.principalId },
    role: record.role,
    status: record.status,
    created_at: record.createdAt.toISOString(),
    updated_at: record.updatedAt.toISOString(),
  };
}

function projectGrantDto(record: ProjectGrantRecord | null): ProjectGrantDto | null {
  if (!record) return null;
  if (
    !includesValue(PRINCIPAL_KINDS, record.principalKind) ||
    !includesValue(PROJECT_GRANT_ROLES, record.role) ||
    !includesValue(MEMBERSHIP_STATUSES, record.status)
  ) {
    return null;
  }
  return {
    grant_id: record.grantId,
    project_id: record.projectId,
    principal: { kind: record.principalKind, principal_id: record.principalId },
    role: record.role,
    status: record.status,
    created_at: record.createdAt.toISOString(),
    updated_at: record.updatedAt.toISOString(),
    expires_at: record.expiresAt?.toISOString() ?? null,
  };
}

function trustedProjectAuthorityFacts(
  stored: StoredProjectAuthorityFacts,
  principal: CanonicalPrincipalDto,
  credential: ProjectAccessPrincipal
): TrustedNamespaceAuthorityFacts | null {
  if (!stored.project.namespaceId) return null;
  return {
    principal,
    project: {
      project_id: stored.project.projectId,
      namespace_id: stored.project.namespaceId,
    },
    namespace_membership: membershipDto(stored.namespaceMembership),
    project_grant: projectGrantDto(stored.projectGrant),
    evaluated_at: new Date().toISOString(),
    ...(credential.projectId || credential.namespaceId
      ? {
          credential_scope: {
            project_id: credential.projectId ?? null,
            namespace_id: credential.namespaceId ?? null,
            actions: PROJECT_ACTIONS,
          },
        }
      : {}),
  };
}

async function evaluateProjectAccessFromFacts(
  db: AnyDB,
  projectId: string,
  principal: ProjectAccessPrincipal | undefined,
  action: ProjectAction,
  options: {
    includeDeleted?: boolean;
    allowLocalBypass?: boolean;
    includeEditPermission?: boolean;
    alsoRequireRead?: boolean;
  }
): Promise<ProjectAccessDecision> {
  if (!principal) {
    const project = await (options.includeDeleted
      ? findProjectByIdIncludingDeleted
      : findProjectById)(db, projectId);
    if (!project) {
      return {
        allowed: false,
        status: 404,
        code: 'NOT_FOUND',
        message: `Project ${projectId} not found`,
        reason: 'project_not_found',
      };
    }
    return options.allowLocalBypass
      ? { allowed: true, project, ...(options.includeEditPermission ? { canEdit: true } : {}) }
      : {
          allowed: false,
          status: 403,
          code: 'FORBIDDEN',
          message: 'Access denied',
          reason: 'missing_principal',
        };
  }

  const trustedPrincipal = canonicalPrincipal(principal);
  if (!trustedPrincipal) {
    return {
      allowed: false,
      status: 403,
      code: 'FORBIDDEN',
      message: 'Access denied',
      reason: 'invalid_principal',
    };
  }

  const facts = await findProjectAuthorityFacts(db, {
    projectId,
    principal: { kind: trustedPrincipal.kind, principalId: trustedPrincipal.principal_id },
    includeDeleted: options.includeDeleted,
  });
  if (!facts) {
    return {
      allowed: false,
      status: 404,
      code: 'NOT_FOUND',
      message: `Project ${projectId} not found`,
      reason: 'project_not_found',
    };
  }

  const authorityFacts = trustedProjectAuthorityFacts(facts, trustedPrincipal, principal);
  if (!authorityFacts) {
    return {
      allowed: false,
      status: 403,
      code: 'FORBIDDEN',
      message: 'Access denied',
      reason: 'resource_boundary_missing',
    };
  }

  const decision = evaluateProjectAction(authorityFacts, action);
  if (!decision.allowed) {
    return {
      allowed: false,
      status: 403,
      code: 'FORBIDDEN',
      message: 'Access denied',
      reason: decision.reason,
    };
  }

  if (options.alsoRequireRead) {
    const read = evaluateProjectAction(authorityFacts, 'project:read');
    if (!read.allowed)
      return {
        allowed: false,
        status: 403,
        code: 'FORBIDDEN',
        message: 'Access denied',
        reason: read.reason,
        deniedAction: 'project:read',
      };
  }

  return {
    allowed: true,
    project: facts.project,
    ...(options.includeEditPermission
      ? {
          canEdit: evaluateProjectAction(authorityFacts, 'project:edit').allowed,
          canManageAgentAccess:
            trustedPrincipal.kind === 'human' &&
            evaluateProjectAction(authorityFacts, 'project:guests:manage').allowed,
        }
      : {}),
  };
}

/**
 * Resolve one project access decision without depending on HTTP middleware.
 * HTTP routes and raw-token entry points such as WebSocket upgrades must share
 * this exact ownership and project-scoped-principal policy.
 */
export async function evaluateProjectAccess(
  db: AnyDB,
  projectId: string,
  principal: ProjectAccessPrincipal | undefined,
  action: ProjectAction = 'project:read',
  options: { allowLocalBypass?: boolean } = {}
): Promise<ProjectAccessDecision> {
  return evaluateProjectAccessFromFacts(db, projectId, principal, action, options);
}

/** Resolve the same authority decision for restore and permanent-delete paths. */
export async function evaluateProjectAccessIncludingDeleted(
  db: AnyDB,
  projectId: string,
  principal: ProjectAccessPrincipal | undefined,
  action: ProjectAction,
  options: { allowLocalBypass?: boolean } = {}
): Promise<ProjectAccessDecision> {
  return evaluateProjectAccessFromFacts(db, projectId, principal, action, {
    ...options,
    includeDeleted: true,
  });
}

export function getProjectAccessPrincipal(c: Context): ProjectAccessPrincipal | undefined {
  const principal = getRequestPrincipal(c);
  if (!principal || principal.credential.kind === 'local_dev') return undefined;
  return {
    userId: principal.userId,
    projectId: principal.credential.projectId,
    namespaceId: principal.credential.namespaceId,
    principalKind: principal.subject.kind,
    keyId: principal.subject.principal_id,
  };
}

/** Resolve all server-authorized project actions from one stored-state read. */
export async function listAuthorizedProjectActions(
  c: Context,
  db: AnyDB,
  projectId: string,
  options: { includeDeleted?: boolean } = {}
): Promise<ProjectAction[]> {
  const actions = await listAuthorizedProjectActionsForPage(c, db, [projectId], options);
  return actions.get(projectId) ?? [];
}

export async function listAuthorizedProjectActionsForPage(
  c: Context,
  db: AnyDB,
  projectIds: string[],
  options: { includeDeleted?: boolean } = {}
): Promise<Map<string, ProjectAction[]>> {
  const connection = (c as Context<AppEnv>).get('appConnection');
  const credential = connection
    ? { userId: connection.userId, projectId: null, principalKind: 'human' as const }
    : getProjectAccessPrincipal(c);
  if (!credential) {
    return isAuthenticationDisabled()
      ? new Map(projectIds.map((id) => [id, [...PROJECT_ACTIONS]]))
      : new Map();
  }

  const principal = canonicalPrincipal(credential);
  if (!principal) return new Map();
  const rows = await findProjectsAuthorityFacts(db, {
    projectIds,
    principal: { kind: principal.kind, principalId: principal.principal_id },
    includeDeleted: options.includeDeleted,
  });
  const actions = new Map<string, ProjectAction[]>();
  for (const stored of rows) {
    const facts = trustedProjectAuthorityFacts(stored, principal, credential);
    if (facts) {
      actions.set(
        stored.project.projectId,
        PROJECT_ACTIONS.filter(
          (action) =>
            (!connection ||
              action === 'project:read' ||
              (action === 'project:edit' && connection.mode !== 'read')) &&
            evaluateProjectAction(facts, action).allowed
        )
      );
    }
  }
  return actions;
}

/** Principal shape used by tenant-safe project list queries. */
export function getProjectListAuthority(c: Context):
  | {
      principal_kind: 'human' | 'agent' | 'service';
      principal_id: string;
      project_id?: string;
      namespace_id?: string;
    }
  | undefined {
  const principal = getProjectAccessPrincipal(c);
  if (!principal) return undefined;
  const canonical = canonicalPrincipal(principal);
  return canonical
    ? {
        principal_kind: canonical.kind,
        principal_id: canonical.principal_id,
        ...(principal.projectId ? { project_id: principal.projectId } : {}),
        ...(principal.namespaceId ? { namespace_id: principal.namespaceId } : {}),
      }
    : undefined;
}

/** An app connection lists its owner's projects, narrowed to those the connection may reach. */
export function getAppConnectionListAuthority(c: Context) {
  const connection = (c as Context<AppEnv>).get('appConnection');
  return (
    connection && {
      principal_kind: 'human' as const,
      principal_id: connection.userId,
      connection: { id: connection.id, all_projects: connection.allProjects },
    }
  );
}

/** Resolve the exact project action from checked route metadata, never from request JSON. */
export function projectActionForRequest(c: Context): ProjectAction {
  return resolveProjectRouteAction(c.req.method, c.req.path);
}

/**
 * Assert that the current user has access to the given project.
 *
 * Returns the project on success; throws an HTTP error response on failure.
 * Downstream handlers can use the returned project to avoid a redundant DB lookup.
 */
export async function assertProjectAccess(
  c: Context,
  db: AnyDB,
  projectId: string,
  action: ProjectAction = projectActionForRequest(c)
) {
  if (action === 'project:read' && c.req.method === 'GET') {
    const checked = (c as Context<AppEnv>).get('repositoryReadAccess');
    if (checked?.projectId === projectId && checked.project) return checked.project;
  }
  const decision = await assertProjectAccessDecision(c, db, projectId, action);
  return decision instanceof Response ? decision : decision.project;
}

/** Detail views use the same current membership and grant for both actions. */
export function assertProjectReadWithEditPermission(c: Context, db: AnyDB, projectId: string) {
  return assertProjectAccessDecision(c, db, projectId, 'project:read', {
    includeEditPermission: true,
  });
}

export function assertProjectEditAndRead(c: Context, db: AnyDB, projectId: string) {
  return assertProjectAccessDecision(c, db, projectId, 'project:edit', { alsoRequireRead: true });
}

async function assertProjectAccessDecision(
  c: Context,
  db: AnyDB,
  projectId: string,
  action: ProjectAction,
  options?: { includeEditPermission?: boolean; alsoRequireRead?: boolean }
) {
  const decision = await evaluateProjectAccessFromFacts(
    db,
    projectId,
    getProjectAccessPrincipal(c),
    action,
    {
      allowLocalBypass: isAuthenticationDisabled(),
      ...options,
    }
  );
  if (!decision.allowed) {
    if (decision.status === 403) {
      logAuthorizationDenial({
        principal: getRequestPrincipal(c),
        action: decision.deniedAction ?? action,
        resource: { kind: 'project', id: projectId },
        reason: decision.reason,
      });
    }
    return c.json(createError(decision.code, decision.message), decision.status);
  }
  return decision;
}

/**
 * Assert access to a resource whose project binding may be null.
 *
 * Authenticated callers must have a concrete project boundary. The current
 * identity model has no server-operator role that can safely own global child
 * resources, so null-project resources remain available only in the explicit
 * AUTH_DISABLED local-development mode.
 */
export async function assertResourceProjectAccess(
  c: Context,
  db: AnyDB,
  projectId: string | null | undefined
) {
  if (projectId) return assertProjectAccess(c, db, projectId);

  if (!getProjectAccessPrincipal(c)) return null;

  const action = projectActionForRequest(c);
  logAuthorizationDenial({
    principal: getRequestPrincipal(c),
    action,
    resource: { kind: 'project_resource', id: 'unbound' },
    reason: 'project_scope_required',
  });
  return c.json(createError('FORBIDDEN', 'A project-scoped resource is required'), 403);
}

/**
 * Resolve one resource ID to its stored project before evaluating authority.
 * Resource-ID routes use this helper so request payloads and path aliases can
 * never choose the project boundary that authorizes the loaded row.
 */
export async function resolveProjectResourceAccess<T>(
  c: Context,
  db: AnyDB,
  input: {
    load: () => Promise<T | null | undefined>;
    projectId: (resource: T) => string | null | undefined;
    notFoundCode: ErrorCode;
    notFoundMessage: string;
  }
): Promise<T | Response> {
  const resource = await input.load();
  if (resource === null || resource === undefined) {
    return c.json(createError(input.notFoundCode, input.notFoundMessage), 404);
  }

  const access = await assertResourceProjectAccess(c, db, input.projectId(resource));
  if (access instanceof Response) return access;
  return resource;
}

/**
 * Machine principals must not create new, unowned projects. The current
 * identity model has no server-operator role that can own such a project.
 * Human principals and AUTH_DISABLED local development may create.
 */
export function assertProjectCreationAccess(c: Context): Response | undefined {
  const principal = getRequestPrincipal(c);
  if (principal && principal.subject.kind !== 'human') {
    return c.json(createError('FORBIDDEN', 'Machine credentials cannot create projects'), 403);
  }
  return undefined;
}

/**
 * Resolve and authorize the project membership used to read one repository
 * commit. A digest can be bound to multiple projects, so callers without an
 * explicit project must fail closed instead of guessing a membership.
 */
export async function assertRepositoryCommitAccess(
  c: Context,
  db: AnyDB,
  digest: string,
  projectId?: string,
  missingInProject?: { protocol_code: 'COMMIT_NOT_FOUND' }
): Promise<string | Response> {
  if (projectId) {
    const access = await assertProjectAccess(c, db, projectId);
    if (access instanceof Response) return access;

    const memberships = await listTransitionCommitProjectIds(db, digest);
    if (!memberships.includes(projectId)) {
      return c.json(createError('NOT_FOUND', `Commit ${digest} not found`, missingInProject), 404);
    }
    return projectId;
  }

  const memberships = await listTransitionCommitProjectIds(db, digest);
  if (memberships.length === 0) {
    return c.json(createError('NOT_FOUND', `Commit ${digest} not found`), 404);
  }
  // Two people can import the same file. Only projects this person can open count here.
  const open: string[] = [];
  if (memberships.length > 1)
    for (const id of memberships)
      if (
        (
          await evaluateProjectAccess(
            db,
            id,
            getProjectAccessPrincipal(c),
            projectActionForRequest(c),
            { allowLocalBypass: isAuthenticationDisabled() }
          )
        ).allowed
      )
        open.push(id);
  if (open.length > 1) {
    return c.json(
      createError(
        'INVALID_REQUEST',
        `Commit ${digest} belongs to multiple projects; project_id is required`
      ),
      400
    );
  }

  const resolvedProjectId = open[0] ?? memberships[0]!;
  const access = await assertProjectAccess(c, db, resolvedProjectId);
  if (access instanceof Response) return access;
  return resolvedProjectId;
}

/**
 * Assert access to a project that may be soft-deleted.
 * Used by restore and permanent-delete routes where `findProjectById()`
 * would return null for deleted projects.
 */
export async function assertProjectAccessIncludingDeleted(
  c: Context,
  db: AnyDB,
  projectId: string
) {
  const decision = await evaluateProjectAccessIncludingDeleted(
    db,
    projectId,
    getProjectAccessPrincipal(c),
    projectActionForRequest(c),
    { allowLocalBypass: isAuthenticationDisabled() }
  );
  if (!decision.allowed) {
    if (decision.status === 403) {
      const action = projectActionForRequest(c);
      logAuthorizationDenial({
        principal: getRequestPrincipal(c),
        action,
        resource: { kind: 'project', id: projectId },
        reason: decision.reason,
      });
    }
    return c.json(createError(decision.code, decision.message), decision.status);
  }
  return decision.project;
}

/**
 * Extract the current user's ID from request context.
 * Returns undefined when AUTH_DISABLED (no API key / no user).
 */
export function getUserId(c: Context): string | undefined {
  return getRequestPrincipal(c)?.userId ?? undefined;
}
