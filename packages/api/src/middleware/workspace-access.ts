import {
  findWorkspaceDraftForOwner,
  findWorkspaceDraftOwner,
  type WorkspaceOwner,
} from '@t3x-dev/storage';
import type { Context, Next } from 'hono';
import { isAuthenticationDisabled } from '../lib/auth-config';
import { logAuthorizationDenial } from '../lib/authorization-denial-audit';
import { getDB } from '../lib/db';
import { createError } from '../lib/errors';
import { projectActionForRequest } from '../lib/project-access';
import { isPendingSchemaRead, timeRepositoryRead } from '../lib/repository-read-timing';
import { getRequestPrincipal } from '../lib/request-principal';
import type { AppEnv } from '../types';

/**
 * Resolve Workspace ownership from trusted authentication state. A user-bound
 * Web/CLI/MCP credential acts for the same human owner while its machine actor
 * remains separately recorded by the authoring/Transition ledgers.
 */
export function workspaceOwnerFromContext(c: Context): WorkspaceOwner | null {
  if (isAuthenticationDisabled()) return null;
  const owner = getRequestPrincipal(c)?.workspaceOwner;
  return owner ? { kind: owner.kind, id: owner.principal_id } : null;
}

function decoded(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

async function workspaceRouteIdentity(
  c: Context
): Promise<{ projectId: string; workspaceId: string } | null> {
  const path = c.req.path;
  const workspace = path.match(/^\/(?:api\/)?v1\/projects\/([^/]+)\/workspaces\/([^/]+)(?:\/|$)/);
  const schemaStudio = path.match(
    /^\/(?:api\/)?v1\/projects\/([^/]+)\/schema-studio\/(?:preparation|publish|edit-candidates|pending)\/([^/]+)(?:\/|$)/
  );
  const match = workspace ?? schemaStudio;
  if (match) {
    const projectId = decoded(match[1]!);
    const workspaceId = decoded(match[2]!);
    return projectId && workspaceId ? { projectId, workspaceId } : null;
  }

  const project = path.match(/^\/(?:api\/)?v1\/projects\/([^/]+)(?:\/|$)/);
  const projectId = project ? decoded(project[1]!) : null;
  if (!projectId) return null;
  const queryWorkspaceId = c.req.query('workspace_id') ?? c.req.query('workspaceId');
  if (queryWorkspaceId) return { projectId, workspaceId: queryWorkspaceId };

  if (!c.req.header('content-type')?.toLowerCase().includes('application/json')) return null;
  try {
    const body = (await c.req.raw.clone().json()) as Record<string, unknown>;
    const workspaceId = body.workspace_id ?? body.workspaceId;
    return typeof workspaceId === 'string' && workspaceId ? { projectId, workspaceId } : null;
  } catch {
    return null;
  }
}

/** The routes that address one fixed Review and never the live Draft behind it. */
async function addressesFixedReview(c: Context): Promise<boolean> {
  const route = c.req.path.match(
    /^\/(?:api\/)?v1\/projects\/[^/]+\/workspaces\/[^/]+\/transition\/(.+)$/
  )?.[1];
  if (c.req.method === 'GET')
    return (
      /^review-snapshots\/rvs_[0-9a-f]{32}$/.test(route ?? '') ||
      (route === 'review-snapshots/latest' && Boolean(c.req.query('transition_id')))
    );
  if (c.req.method !== 'POST' || route !== 'decide') return false;
  try {
    const body = (await c.req.raw.clone().json()) as Record<string, unknown>;
    // Without a Transition, the command would build a Review from the caller's content.
    return typeof body.transition_id === 'string' && body.content === undefined;
  } catch {
    return false;
  }
}

export function denyForeignWorkspace(
  c: Context,
  identity: { projectId: string; workspaceId: string }
) {
  logAuthorizationDenial({
    principal: getRequestPrincipal(c),
    action: projectActionForRequest(c),
    resource: { kind: 'workspace', id: identity.workspaceId, project_id: identity.projectId },
    reason: 'workspace_owner_mismatch',
  });
  return c.json(createError('NOT_FOUND', 'Workspace not found'), 404);
}

/**
 * Fail closed before any exact Workspace route can project private metadata.
 * Missing Workspaces continue to the route so the canonical save/create path
 * can create a principal-bound Workspace. A fixed Review of someone else's
 * Workspace continues too: its route admits only project editors and leaves
 * everything private out of the answer.
 */
export async function workspaceAccessMiddleware(c: Context<AppEnv>, next: Next) {
  if (isAuthenticationDisabled()) return next();
  const identity = await workspaceRouteIdentity(c);
  if (!identity) return next();
  const owner = workspaceOwnerFromContext(c);
  if (!owner) {
    logAuthorizationDenial({
      principal: getRequestPrincipal(c),
      action: projectActionForRequest(c),
      resource: { kind: 'workspace', id: identity.workspaceId, project_id: identity.projectId },
      reason: 'missing_workspace_owner',
    });
    return c.json(createError('FORBIDDEN', 'Access denied'), 403);
  }
  const db = await getDB();
  if (isPendingSchemaRead(c)) {
    // Reuse the exact owner-scoped read in the handler without loading a foreign draft.
    const draft = await timeRepositoryRead(c, 'owned_workspace', () =>
      findWorkspaceDraftForOwner(db, identity.projectId, identity.workspaceId, owner)
    );
    if (draft) {
      c.set('pendingSchemaWorkspace', draft);
      return next();
    }
    // Keep the existing denial audit and missing-workspace response on misses.
  }
  const storedOwner = await findWorkspaceDraftOwner(db, identity.projectId, identity.workspaceId);
  if (
    storedOwner !== undefined &&
    (storedOwner === null || storedOwner.kind !== owner.kind || storedOwner.id !== owner.id)
  ) {
    if (storedOwner === null || !(await addressesFixedReview(c)))
      return denyForeignWorkspace(c, identity);
    c.set('sharedReview', true);
  }
  return next();
}
