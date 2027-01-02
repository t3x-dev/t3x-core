import {
  type AnyDB,
  findBranchByName,
  findCurrentBranch,
  findProjects,
  getRepositoryAddress,
  getRepositoryAddresses,
  readMcpPreselection,
  resolveRepositoryProject,
} from '@t3x-dev/storage';
import type { Context } from 'hono';
import { z } from 'zod';
import {
  AuthorizationError,
  type authorizationRequest,
  delegationModes,
  digest,
  scopeAllows,
  type WorkMode,
} from './mcp-authorization';
import { findAppAccess } from './mcp-connections';
import { contentSchemaReadiness } from './open-workspace';
import {
  evaluateProjectAccess,
  getProjectListAuthority,
  listAuthorizedProjectActionsForPage,
} from './project-access';
import { connectAction, previewRepositoryAgentDelegation } from './repository-agent-delegation';

type OAuthRequest = ReturnType<typeof authorizationRequest>;
export const delegationDays = z.union([z.literal(1), z.literal(7), z.literal(30), z.literal(180)]);

export async function canDelegate(db: AnyDB, userId: string, projectId: string) {
  const result = await evaluateProjectAccess(
    db,
    projectId,
    { userId, principalKind: 'human', projectId: null },
    'project:read'
  );
  if (!result.allowed) throw new AuthorizationError(404, 'Repository unavailable for delegation.');
  return result.project;
}

async function canEdit(db: AnyDB, userId: string, projectId: string) {
  const principal = { userId, principalKind: 'human' as const, projectId: null };
  return (await evaluateProjectAccess(db, projectId, principal, connectAction('commit'))).allowed;
}

async function resolveSelection(
  db: AnyDB,
  userId: string,
  repository: string | null,
  projectId: string | null
) {
  if (repository !== null) {
    const parts = repository.split('/');
    if (parts.length !== 2 || parts.some((part) => !part.trim()))
      throw new AuthorizationError(400, 'Use a repository address in owner/name format.');
    const named = await resolveRepositoryProject(db, parts[0], parts[1]);
    if (!named || (projectId && projectId !== named.projectId))
      throw new AuthorizationError(404, 'Repository unavailable for delegation.');
    return canDelegate(db, userId, named.projectId);
  }
  return projectId ? canDelegate(db, userId, projectId) : null;
}

export async function repositoryChoices(c: Context, db: AnyDB) {
  const authority = getProjectListAuthority(c);
  if (!authority) return [];
  const repositories: { id: string; name: string; readOnly?: true }[] = [];
  let cursor: string | null = '';
  do {
    const page: { items: { projectId: string; name: string }[]; next_cursor: string | null } =
      await findProjects(db, {
        authority,
        required_action: 'project:read',
        cursor,
        limit: 100,
      });
    const addresses = await getRepositoryAddresses(
      db,
      page.items.map((p) => p.projectId)
    );
    const actions = await listAuthorizedProjectActionsForPage(
      c,
      db,
      page.items.map((p) => p.projectId)
    );
    repositories.push(
      ...page.items.map((p) => ({
        id: p.projectId,
        name: addresses.get(p.projectId)?.canonical_path?.slice(1) ?? p.name,
        ...(!actions.get(p.projectId)?.includes(connectAction('commit')) && {
          readOnly: true as const,
        }),
      }))
    );
    cursor = page.next_cursor;
  } while (cursor);
  return repositories;
}

export async function selectionForRequest(
  db: AnyDB,
  userId: string,
  request: OAuthRequest,
  params: URLSearchParams
) {
  const chosen = params.get('useSelection');
  if (request.preselection && chosen && request.preselection !== chosen) {
    throw new AuthorizationError(409, 'The saved selection does not match this request.');
  }
  const selectionId = request.preselection ?? chosen;
  const saved = selectionId === null ? null : await readMcpPreselection(db, selectionId, userId);
  const projectId = params.get('projectId');
  if (
    selectionId !== null &&
    (!saved ||
      saved.clientId !== request.client.client_id ||
      (request.branch !== null && request.branch !== saved.branch) ||
      (projectId !== null && projectId !== saved.projectId))
  ) {
    throw new AuthorizationError(404, 'Saved selection unavailable for this connection.');
  }
  const project = await resolveSelection(
    db,
    userId,
    request.repository,
    saved?.projectId ?? projectId
  );
  const branch =
    request.branch ??
    saved?.branch ??
    (project && (await findCurrentBranch(db, project.projectId))?.name) ??
    'main';
  if (project && !(await findBranchByName(db, project.projectId, branch)))
    throw new AuthorizationError(404, 'Branch not found.');
  return { project, branch, saved };
}
type Selection = Awaited<ReturnType<typeof selectionForRequest>>;

export const MAX_SELECTED_PROJECTS = 40;
export type ProjectAccess = { all: boolean; projects: { id: string; name: string }[] };

/** An app that names its own project or branch gets exactly that one. */
export const allowsSeveralProjects = (request: OAuthRequest) =>
  !request.repository && !request.branch && !request.preselection;

/** Read a choice of all or several projects. Null means the request is for a single project. */
export async function projectAccessForRequest(
  db: AnyDB,
  userId: string,
  request: OAuthRequest,
  params: URLSearchParams
): Promise<ProjectAccess | null> {
  const value = params.get('projects');
  if (value === null) return null;
  if (!allowsSeveralProjects(request) || params.has('projectId') || params.has('useSelection'))
    throw new AuthorizationError(400, 'This request is for one project.');
  if (value === 'all') return { all: true, projects: [] };
  const ids = [...new Set(value.split(','))].filter(Boolean).sort();
  if (!ids.length || ids.length > MAX_SELECTED_PROJECTS)
    throw new AuthorizationError(400, `Choose up to ${MAX_SELECTED_PROJECTS} projects.`);
  const found = [];
  for (const id of ids) found.push(await canDelegate(db, userId, id));
  const addresses = await getRepositoryAddresses(db, ids);
  return {
    all: false,
    projects: found.map((project) => ({
      id: project.projectId,
      name: addresses.get(project.projectId)?.canonical_path?.slice(1) ?? project.name,
    })),
  };
}

const PREPARES = 'The Agent can prepare changes. A person commits them.';

const severalProjectsDetail: Record<WorkMode, string> = {
  read: 'The Agent can read content and history. It cannot change anything.',
  prepare: PREPARES,
  commit:
    'The Agent commits on branches, never straight to main, and opens pull requests. It asks you before it merges, and merges only in projects where AI apps may merge.',
};

async function describeTarget(
  db: AnyDB,
  userId: string,
  project: NonNullable<Selection['project']>,
  branch: string,
  mode: WorkMode,
  deployment: WorkMode,
  options: { branchOnly: boolean; schemaWrite: boolean; days: number }
) {
  const target = await findBranchByName(db, project.projectId, branch);
  if (!target) throw new AuthorizationError(404, 'Branch not found.');
  const effective = await previewRepositoryAgentDelegation(db, {
    projectId: project.projectId,
    options: { mode, branch, ...options },
  });
  const address = await getRepositoryAddress(db, project);
  let outcome: string;
  let detail: string;
  if (mode === 'read') {
    outcome = 'read_only';
    detail =
      deployment === 'read'
        ? 'This MCP connection can read repository content and history. Its editing tools are unavailable.'
        : 'The requested access covers reading content and history.';
  } else if (effective.outcome === 'commit') {
    outcome = 'eligible';
    detail = options.branchOnly
      ? 'The Agent can commit its own changes to this branch after checks pass.'
      : 'The Agent commits on a branch, never straight to main, and opens pull requests. It asks you before it merges.';
  } else {
    outcome = 'protected';
    detail =
      effective.outcome === 'review' || options.branchOnly
        ? PREPARES
        : 'The Agent commits on a branch, never straight to main, and opens pull requests. A person merges them.';
  }
  let readinessDetail: string | undefined;
  if (mode !== 'read') {
    const schema = await contentSchemaReadiness(
      db,
      project.projectId,
      { kind: 'human', id: userId },
      branch,
      target.headCommitHash
    );
    if (schema === 'unbound')
      readinessDetail =
        'The Agent can collect sources now. Choose a Schema before its first content commit.';
    if (schema === 'first-schema')
      readinessDetail = 'This Workspace has a selected Schema. You commit the first Schema.';
    if (schema === 'unresolved')
      readinessDetail = 'The Workspace Schema needs attention before content can be verified.';
  }
  return {
    id: project.projectId,
    name: address.canonical_path?.slice(1) ?? project.name,
    branch,
    outcome,
    detail,
    ...(readinessDetail && { readinessDetail }),
  };
}

export async function consentTerms(
  db: AnyDB,
  userId: string,
  request: OAuthRequest,
  params: URLSearchParams,
  deployment: WorkMode,
  selection: Selection,
  access: ProjectAccess | null
) {
  const scope = scopeAllows(deployment, request.mode) ? request.mode : deployment;
  // Write is the default. The project says whether an app may merge.
  const requested = z.enum(delegationModes).parse(params.get('requestedMode') ?? scope);
  const { project, branch, saved } = selection;
  // Someone who can only read a project cannot hand out more than reading it.
  const readOnly = project !== null && !(await canEdit(db, userId, project.projectId));
  const mode = readOnly ? 'read' : scopeAllows(scope, requested) ? requested : scope;
  const flag = (name: string, initial: boolean) =>
    z.enum(['true', 'false']).parse(params.get(name) ?? String(initial)) === 'true';
  const schemaWrite = flag('schemaWrite', true) && mode !== 'read';
  const days = delegationDays.parse(Number(params.get('days') ?? 7));
  const branchOnly = flag('branchOnly', false);
  const selected = project
    ? await describeTarget(db, userId, project, branch, mode, deployment, {
        branchOnly,
        schemaWrite,
        days,
      })
    : null;
  // One project replaces this app's access to it and any wider connection. A wider choice replaces all.
  const existing =
    project || access
      ? (await findAppAccess(db, userId, request.client.client_id)).filter(
          (app) => access || app.projectId === null || app.projectId === project?.projectId
        )
      : [];
  const priorGrant = existing[0]
    ? {
        id: existing[0].id,
        clientName: existing[0].agentName,
        wider: Boolean(access) || existing.some((app) => app.projectId === null),
      }
    : null;
  const several = access && { ...access, detail: severalProjectsDetail[mode] };
  const hash = digest(
    JSON.stringify([
      request.client.client_name,
      selected,
      scope,
      mode,
      schemaWrite,
      days,
      branchOnly,
      saved?.id ?? null,
      priorGrant,
      existing.map((app) => [app.id, app.revision]),
      several,
    ])
  );
  return { selected, several, scope, mode, schemaWrite, days, branchOnly, priorGrant, hash };
}
