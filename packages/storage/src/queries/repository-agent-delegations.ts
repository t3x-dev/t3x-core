import type { TransitionScope } from '@t3x-dev/core';
import { and, desc, eq, gt, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import { projects } from '../schema';
import { apiKeys, projectGrants, repositoryAgentDelegations, users } from '../schema-trees';
import { revokeApiKey } from './api-keys';
import { findUserProfilesByIds } from './users';

export type DelegationMode = 'read' | 'prepare' | 'commit';
export interface DelegationOptions {
  branch: string;
  branchOnly: boolean;
  mode: DelegationMode;
  schemaWrite: boolean;
  days: number;
}

const columns = {
  id: apiKeys.id,
  clientId: repositoryAgentDelegations.clientId,
  revision: repositoryAgentDelegations.revision,
  projectId: apiKeys.projectId,
  userId: apiKeys.userId,
  agentName: apiKeys.name,
  branch: repositoryAgentDelegations.branch,
  branchOnly: repositoryAgentDelegations.branchOnly,
  mode: repositoryAgentDelegations.mode,
  schemaWrite: repositoryAgentDelegations.schemaWrite,
  branchWork: repositoryAgentDelegations.branchWork,
  expiresAt: apiKeys.expiresAt,
  revokedAt: apiKeys.revokedAt,
  createdAt: apiKeys.createdAt,
  connectionId: repositoryAgentDelegations.connectionId,
  allProjects: repositoryAgentDelegations.allProjects,
};
const usable = () =>
  and(
    isNull(apiKeys.revokedAt),
    or(isNull(apiKeys.expiresAt), gt(apiKeys.expiresAt, sql`clock_timestamp()`))
  );

export async function readAgentDelegation(db: AnyDB, id: string, lock = false) {
  const query = db
    .select(columns)
    .from(repositoryAgentDelegations)
    .innerJoin(apiKeys, eq(apiKeys.id, repositoryAgentDelegations.keyId))
    .where(eq(apiKeys.id, id))
    .limit(1);
  const [row] = await (lock ? query.for('share') : query);
  return row ?? null;
}

export async function selectAgentDelegations(db: AnyDB, projectId: string, userId: string) {
  return db
    .select(columns)
    .from(repositoryAgentDelegations)
    .innerJoin(apiKeys, eq(apiKeys.id, repositoryAgentDelegations.keyId))
    .where(and(eq(apiKeys.projectId, projectId), eq(apiKeys.userId, userId)))
    .orderBy(desc(apiKeys.createdAt));
}

/** What a person's connected apps can reach now: whole connections and single-project grants. */
export async function selectConnectedApps(db: AnyDB, userId: string) {
  const apps = await db
    .select(columns)
    .from(repositoryAgentDelegations)
    .innerJoin(apiKeys, eq(apiKeys.id, repositoryAgentDelegations.keyId))
    .where(
      and(eq(apiKeys.userId, userId), isNull(repositoryAgentDelegations.connectionId), usable())
    )
    .orderBy(desc(apiKeys.createdAt));
  if (!apps.length) return [];
  const ids = apps.map((app) => app.id);
  const reached = await db
    .select({
      id: apiKeys.id,
      connectionId: repositoryAgentDelegations.connectionId,
      projectId: projects.projectId,
      name: projects.name,
    })
    .from(repositoryAgentDelegations)
    .innerJoin(apiKeys, eq(apiKeys.id, repositoryAgentDelegations.keyId))
    .innerJoin(projects, and(eq(projects.projectId, apiKeys.projectId), isNull(projects.deletedAt)))
    .where(
      and(
        or(
          inArray(repositoryAgentDelegations.keyId, ids),
          inArray(repositoryAgentDelegations.connectionId, ids)
        ),
        usable()
      )
    )
    .orderBy(projects.name);
  return apps.map((app) => ({
    ...app,
    projects: reached
      .filter((item) => item.id === app.id || item.connectionId === app.id)
      .map(({ projectId, name }) => ({ id: projectId, name })),
  }));
}

/** The newest access a connection has or had to one project. A removed one stays removed. */
export async function findConnectionProjectAccess(
  db: AnyDB,
  connectionId: string,
  projectId: string
) {
  const [row] = await db
    .select(columns)
    .from(repositoryAgentDelegations)
    .innerJoin(apiKeys, eq(apiKeys.id, repositoryAgentDelegations.keyId))
    .where(
      and(
        eq(repositoryAgentDelegations.connectionId, connectionId),
        eq(apiKeys.projectId, projectId)
      )
    )
    .orderBy(desc(apiKeys.createdAt))
    .limit(1);
  return row ?? null;
}

/**
 * The owner's switch "AI apps may merge". `earlier` is what it says for keys and connections from
 * before branch work: they keep the rights they had, and get none in a new project by themselves.
 */
export async function appsMayMerge(db: AnyDB, projectId: string) {
  const [project] = await db
    .select({ allowed: projects.appsMayMerge, earlier: projects.appsMayApprove })
    .from(projects)
    .where(and(eq(projects.projectId, projectId), isNull(projects.deletedAt)));
  return project ?? { allowed: false, earlier: false };
}

/**
 * Off ends it for every app. On is for apps that bring their work through a pull request: keys and
 * connections from before could commit straight to main, so only `straightToMain` turns that on.
 * It holds for the whole project: every key and every connection from before gets that right with it.
 */
export async function setAppsMayMerge(
  db: AnyDB,
  projectId: string,
  allowed: boolean,
  { straightToMain = false } = {}
) {
  await db
    .update(projects)
    .set({
      appsMayMerge: allowed,
      ...(!allowed || straightToMain ? { appsMayApprove: allowed } : {}),
    })
    .where(and(eq(projects.projectId, projectId), isNull(projects.deletedAt)));
}

/** Names for recorded agents and services. Revoked keys still name their past work. */
export async function listProjectMachineActors(db: AnyDB, projectId: string, keyIds: string[]) {
  if (!keyIds.length) return [];
  const keys = await db
    .select({
      id: apiKeys.id,
      kind: apiKeys.principalKind,
      name: apiKeys.name,
      delegatorUserId: apiKeys.delegatorUserId,
    })
    .from(apiKeys)
    .where(
      and(
        inArray(apiKeys.id, keyIds),
        // An app of a visitor has no key for this project. Whoever asks knows its id from a record.
        or(eq(apiKeys.projectId, projectId), eq(apiKeys.credentialKind, 'mcp')),
        ne(apiKeys.principalKind, 'human')
      )
    );
  const people = await findUserProfilesByIds(db, [
    ...new Set(keys.flatMap((key) => key.delegatorUserId ?? [])),
  ]);
  return keys.map(({ delegatorUserId, ...key }) => ({
    ...key,
    delegator: people.find((person) => person.id === delegatorUserId) ?? null,
  }));
}

/** The person that an app works or worked for, as a recorded actor. Null for anyone else. */
export async function findAppOwner(db: AnyDB, actorId: string) {
  const [, keyId] = actorId.match(/^agent:api-key:(.+)$/) ?? [];
  if (!keyId) return null;
  const [key] = await db
    .select({ owner: apiKeys.delegatorUserId })
    .from(apiKeys)
    .where(eq(apiKeys.id, keyId));
  return key?.owner ? `user:${key.owner}` : null;
}

/** An answer can get lost, and several windows of an app can renew at the same moment. */
const RENEWAL_GRACE = 10 * 60_000;

/**
 * Use up a renewal token. Gives the number of the next one, or null when this one is no longer
 * good. A token that comes back long after it was used may be stolen, so that ends the access.
 */
export async function renewAgentDelegation(db: AnyDB, keyId: string, renewal: number) {
  const mine = eq(repositoryAgentDelegations.keyId, keyId);
  const [next] = await db
    .update(repositoryAgentDelegations)
    .set({ renewal: renewal + 1, renewedAt: new Date() })
    .where(and(mine, eq(repositoryAgentDelegations.renewal, renewal)))
    .returning({ renewal: repositoryAgentDelegations.renewal });
  if (next) return next.renewal;
  const [now] = await db
    .select({
      renewal: repositoryAgentDelegations.renewal,
      renewedAt: repositoryAgentDelegations.renewedAt,
    })
    .from(repositoryAgentDelegations)
    .where(mine);
  if (!now?.renewedAt) return null;
  if (Date.now() - now.renewedAt.getTime() > RENEWAL_GRACE) {
    await revokeApiKey(db, keyId, 'renewal_reused');
    return null;
  }
  return now.renewal === renewal + 1 ? now.renewal : null;
}

/** What apps are called, and for whom they work. Apps without a person are left out. */
export async function findAppNames(db: AnyDB, keyIds: string[]) {
  if (!keyIds.length) return [];
  return db
    .select({ id: apiKeys.id, name: apiKeys.name, username: users.username })
    .from(apiKeys)
    .innerJoin(users, eq(users.id, apiKeys.delegatorUserId))
    .where(and(inArray(apiKeys.id, keyIds), eq(apiKeys.credentialKind, 'mcp')));
}

/** Serialize rotation, revocation and permission edits for one client and delegator. */
export async function lockAgentDelegation(
  db: AnyDB,
  projectId: string,
  userId: string,
  clientId: string
) {
  const subject = JSON.stringify([projectId, userId, clientId]);
  await db.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${subject}, 190))`);
}
export async function recordAgentDelegation(
  db: AnyDB,
  keyId: string,
  clientId: string,
  options: DelegationOptions,
  connection: { connectionId?: string; allProjects?: boolean; branchWork?: boolean } = {}
) {
  await db.insert(repositoryAgentDelegations).values({
    keyId,
    clientId,
    branch: options.branch,
    branchOnly: options.branchOnly,
    mode: options.mode,
    schemaWrite: options.schemaWrite,
    ...connection,
  });
}
export async function adjustAgentDelegation(
  db: AnyDB,
  id: string,
  projectId: string,
  options: DelegationOptions,
  expiresAt: Date,
  scopes: TransitionScope[]
) {
  const [active] = await db
    .update(apiKeys)
    .set({ expiresAt, transitionScopes: scopes })
    .where(and(eq(apiKeys.id, id), isNull(apiKeys.revokedAt)))
    .returning({ id: apiKeys.id });
  if (!active) return false;
  await db
    .update(repositoryAgentDelegations)
    .set({
      mode: options.mode,
      schemaWrite: options.schemaWrite,
      branch: options.branch,
      branchOnly: options.branchOnly,
      revision: sql`${repositoryAgentDelegations.revision} + 1`,
    })
    .where(eq(repositoryAgentDelegations.keyId, id));
  await db
    .update(projectGrants)
    .set({ role: options.mode === 'read' ? 'viewer' : 'editor', updatedAt: new Date() })
    .where(
      and(
        eq(projectGrants.projectId, projectId),
        eq(projectGrants.principalKind, 'agent'),
        eq(projectGrants.principalId, id)
      )
    );
  return true;
}
