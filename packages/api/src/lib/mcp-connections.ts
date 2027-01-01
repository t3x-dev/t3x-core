import { randomBytes } from 'node:crypto';
import { API_KEY_VALUE_PREFIX } from '@t3x-dev/core';
import {
  type AnyDB,
  createApiKey,
  type DelegationMode,
  findApiKeyById,
  findConnectionProjectAccess,
  findConversationById,
  findCurrentBranch,
  findTurnByHash,
  findYSchemaValidationRunById,
  lockAgentDelegation,
  readAgentDelegation,
  recordAgentDelegation,
  resolveRepositoryProject,
  revokeApiKey,
  selectConnectedApps,
} from '@t3x-dev/storage';
import type { Context } from 'hono';
import {
  activeGrant,
  assertCanDelegate,
  delegationScopes,
  RepositoryDelegationError,
  type StoredDelegation,
} from './repository-agent-delegation';
import { delegatedBranchProject, delegatedDiffProject } from './repository-delegation-surface';

/**
 * One app connection can reach several projects. The app holds only the connection's key, which has
 * no project grant and so cannot read or change anything itself. For each project it reaches there
 * is a separate key with one project grant. A request is handed to the key of the project it names,
 * so every existing single-project check applies to it unchanged.
 */
const lockConnections = (db: AnyDB, userId: string, clientId: string) =>
  lockAgentDelegation(db, 'connections', userId, clientId);

/** Live access of one app for this person. A new approval can replace it. */
export async function findAppAccess(db: AnyDB, userId: string, clientId: string) {
  return (await selectConnectedApps(db, userId)).filter((app) => app.clientId === clientId);
}

/** A new approval by the same person for the same app replaces its earlier connection. */
export async function replaceAppConnections(
  db: AnyDB,
  userId: string,
  clientId: string,
  includeSingleProjects: boolean
) {
  await lockConnections(db, userId, clientId);
  for (const app of await findAppAccess(db, userId, clientId))
    if (app.projectId === null || includeSingleProjects) await revokeApiKey(db, app.id, 'rotated');
}

async function addProject(db: AnyDB, connection: StoredDelegation, projectId: string) {
  if (!connection.userId || !connection.expiresAt)
    throw new RepositoryDelegationError(409, 'Invalid stored connection');
  // The key may ask for more than the person has here. Each request is held to their current role.
  await assertCanDelegate(db, { projectId, userId: connection.userId }, 'project:read');
  const key = await createApiKey(db, {
    name: connection.agentName,
    projectId,
    userId: connection.userId,
    delegatorUserId: connection.userId,
    principalKind: 'agent',
    credentialKind: 'mcp',
    // Nobody receives this value. The key works only through its connection.
    keyValue: API_KEY_VALUE_PREFIX + randomBytes(32).toString('base64url'),
    expiresAt: connection.expiresAt,
    transitionScopes: delegationScopes(connection.mode),
    machineGrantRole: connection.mode === 'read' ? 'viewer' : 'editor',
    repositoryDelegation: true,
  });
  await recordAgentDelegation(
    db,
    key.id,
    connection.clientId,
    {
      branch: (await findCurrentBranch(db, projectId))?.name ?? 'main',
      branchOnly: false,
      mode: connection.mode,
      schemaWrite: connection.schemaWrite,
      days: 0,
    },
    { connectionId: connection.id, branchWork: connection.branchWork }
  );
}

export async function issueAppConnection(
  db: AnyDB,
  input: {
    userId: string;
    clientId: string;
    agentName: string;
    projects: 'all' | string[];
    mode: DelegationMode;
    schemaWrite: boolean;
    days: number;
  }
) {
  return db.transaction(async (t) => {
    const tx = t as AnyDB;
    await replaceAppConnections(tx, input.userId, input.clientId, true);
    const credential = API_KEY_VALUE_PREFIX + randomBytes(32).toString('base64url');
    const key = await createApiKey(tx, {
      name: input.agentName,
      userId: input.userId,
      delegatorUserId: input.userId,
      principalKind: 'agent',
      credentialKind: 'mcp',
      keyValue: credential,
      expiresAt: new Date(Date.now() + input.days * 86_400_000),
      transitionScopes: delegationScopes(input.mode),
      appConnection: true,
    });
    await recordAgentDelegation(
      tx,
      key.id,
      input.clientId,
      {
        branch: 'main',
        branchOnly: false,
        mode: input.mode,
        schemaWrite: input.schemaWrite,
        days: input.days,
      },
      { allProjects: input.projects === 'all', branchWork: true }
    );
    const connection = await readAgentDelegation(tx, key.id);
    if (!connection) throw new RepositoryDelegationError(409, 'Connection could not be recorded');
    if (input.projects !== 'all')
      for (const projectId of input.projects) await addProject(tx, connection, projectId);
    return { credential, grant: { id: key.id } };
  });
}

/** The key for one project of a live connection, or null when the connection cannot reach it. */
export async function connectionProjectKey(
  db: AnyDB,
  connection: StoredDelegation,
  projectId: string
): Promise<string | null> {
  const known = await findConnectionProjectAccess(db, connection.id, projectId);
  // Access that a person removed stays removed, also for a connection to all projects.
  if (known) return activeGrant(known) ? known.id : null;
  const { userId, clientId } = connection;
  if (!connection.allProjects || !userId) return null;
  try {
    return await db.transaction(async (t) => {
      const tx = t as AnyDB;
      await lockConnections(tx, userId, clientId);
      const current = await readAgentDelegation(tx, connection.id, true);
      if (!activeGrant(current)) return null;
      if (!(await findConnectionProjectAccess(tx, connection.id, projectId)))
        await addProject(tx, current, projectId);
      const added = await findConnectionProjectAccess(tx, connection.id, projectId);
      return activeGrant(added) ? added.id : null;
    });
  } catch (error) {
    if (error instanceof RepositoryDelegationError) return null;
    throw error;
  }
}

/** Give every all-projects connection its key for this project, so settings can show and stop it. */
export async function showAllProjectConnections(db: AnyDB, userId: string, projectId: string) {
  for (const app of await selectConnectedApps(db, userId))
    if (app.allProjects) await connectionProjectKey(db, app, projectId);
}

export async function listConnectedApps(db: AnyDB, userId: string) {
  return selectConnectedApps(db, userId);
}

/** A person can always disconnect their own app, also after losing access to a project. */
export async function disconnectApp(db: AnyDB, userId: string, id: string) {
  await db.transaction(async (t) => {
    const tx = t as AnyDB;
    const app = await readAgentDelegation(tx, id);
    if (!app || app.userId !== userId || app.connectionId)
      throw new RepositoryDelegationError(404, 'Connected app not found');
    await lockConnections(tx, userId, app.clientId);
    await revokeApiKey(tx, id, 'manual');
  });
}

/** What a visitor of a public project does. The routes check that the project is public. */
const VISITOR =
  /^explore\/projects\/[^/]+\/(?:issues(?:\/\d+(?:\/events)?)?|pull-requests\/\d+(?:\/comments)?)$/;

/** `undefined`: the request names no project. `null`: what it names does not exist. */
async function requestedProject(c: Context, db: AnyDB): Promise<string | null | undefined> {
  const path = c.req.path.replace(/^\/(?:api\/)?v1\//, '');
  const diffProject = await delegatedDiffProject(c, path);
  if (diffProject !== undefined) return diffProject;
  const branchProject = await delegatedBranchProject(c, path);
  if (branchProject !== undefined) return branchProject;
  const [collection, first, second, ...rest] = path.split('/').map((part) => {
    try {
      return decodeURIComponent(part);
    } catch {
      return part;
    }
  });
  if (collection === 'projects') return first;
  if (collection === 'repositories' && first && second && !rest.length)
    return (await resolveRepositoryProject(db, first, second))?.projectId ?? null;
  const conversationId =
    collection === 'conversations' ? first : first ? undefined : c.req.query('conversation_id');
  if (conversationId) return (await findConversationById(db, conversationId))?.projectId ?? null;
  if (collection === 'turns' && first) return (await findTurnByHash(db, first))?.projectId ?? null;
  if (collection === 'yschema-validation-runs' && first)
    return (await findYSchemaValidationRunById(db, first))?.project_id ?? null;
  return c.req.query('project_id');
}

const accountReads = new Set([
  'auth/me/credential',
  'projects',
  'yschema/catalog',
  'explore/schema-release',
  'llm/models',
]);

/**
 * Decide which key a connection's request uses. This only selects the key. The caller must still
 * run the ordinary single-project check with it, which compares the request with its one project.
 */
export async function resolveConnectionRequest(c: Context, db: AnyDB, id: string) {
  const connection = await readAgentDelegation(db, id);
  if (!activeGrant(connection) || !connection.userId) return null;
  const projectId = await requestedProject(c, db);
  if (projectId === undefined) {
    const read = c.req.method === 'GET' || c.req.method === 'HEAD';
    const path = c.req.path.replace(/^\/(?:api\/)?v1\//, '');
    // A visitor needs no access to the project, so there is no key for it. Reading is free.
    if (VISITOR.test(path) && (read || (connection.allProjects && connection.mode !== 'read')))
      return { connection, key: null };
    // A new project is the person's own, so this request carries their rights. An app that was
    // kept to chosen projects cannot make another one.
    if (c.req.method === 'POST' && path === 'projects')
      return connection.allProjects && connection.mode === 'commit'
        ? { connection, key: null, asPerson: true }
        : null;
    return read && accountReads.has(path) ? { connection, key: null } : null;
  }
  const keyId = projectId && (await connectionProjectKey(db, connection, projectId));
  const key = keyId ? await findApiKeyById(db, keyId) : null;
  return key ? { connection, key } : null;
}
