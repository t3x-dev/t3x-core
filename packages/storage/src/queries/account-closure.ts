import {
  and,
  asc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lte,
  notExists,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import {
  changeSources,
  contentSnapshots,
  conversations,
  exploreLikes,
  globalSettings,
  lastSeenVersions,
  namespaces,
  projects,
  savedDraftMoves,
  templateAuditLog,
  templates,
  yschemaArtifacts,
} from '../schema';
import { transitionProposalMemberships as proposals } from '../schema-transition-commits';
import {
  accounts,
  apiKeys,
  collaborationInvitations,
  connectedAppRequests,
  drafts,
  namespaceMemberships,
  pins,
  projectGrants,
  sessions,
  users,
} from '../schema-trees';
import { ConversationHistoryReferencedError, deleteConversation } from './conversations';
import { permanentDeleteProject } from './projects';
import { revokeUserSessions } from './sessions';

/** How long a deleted account or repository can come back. */
export const DELETION_GRACE_DAYS = 30;

const DELETED_NAME = 'Deleted user';
const BATCH = 50;

export const deletionCutoff = (now: Date): Date =>
  new Date(now.getTime() - DELETION_GRACE_DAYS * 24 * 60 * 60 * 1000);

async function lockPerson(tx: AnyDB, userId: string) {
  const [person] = await tx
    .select({ email: users.email, closedAt: users.closedAt, erasedAt: users.erasedAt })
    .from(users)
    .where(eq(users.id, userId))
    .for('update');
  return person ?? null;
}

const personalNamespaces = (tx: AnyDB, userId: string) =>
  tx
    .select({ id: namespaces.namespaceId })
    .from(namespaces)
    .where(and(eq(namespaces.ownerUserId, userId), eq(namespaces.kind, 'personal')));

const ownedBy = (userId: string): SQL | undefined =>
  or(eq(apiKeys.userId, userId), eq(apiKeys.delegatorUserId, userId));

/**
 * Close an account at once. Everything that belongs to it gets the same moment, so opening it
 * again brings back exactly this and not what the person had already deleted before.
 */
export async function closeAccount(
  db: AnyDB,
  userId: string,
  now = new Date()
): Promise<{ closedAt: Date; endedSessions: string[] } | null> {
  return db.transaction(async (tx) => {
    const person = await lockPerson(tx, userId);
    if (!person || person.erasedAt) return null;
    if (person.closedAt) return { closedAt: person.closedAt, endedSessions: [] };

    const mine = personalNamespaces(tx, userId);
    await tx.update(users).set({ closedAt: now }).where(eq(users.id, userId));
    await tx
      .update(projects)
      .set({ deletedAt: now })
      .where(and(inArray(projects.namespaceId, mine), isNull(projects.deletedAt)));
    await tx
      .update(contentSnapshots)
      .set({ withdrawnAt: now, withdrawnBy: userId })
      .where(
        and(inArray(contentSnapshots.namespaceId, mine), isNull(contentSnapshots.withdrawnAt))
      );
    await tx
      .update(yschemaArtifacts)
      .set({ archivedAt: now })
      .where(
        and(
          inArray(yschemaArtifacts.publisherNamespaceId, mine),
          isNull(yschemaArtifacts.archivedAt)
        )
      );
    await tx
      .update(collaborationInvitations)
      .set({ status: 'revoked', revokedAt: now, updatedAt: now })
      .where(
        and(
          inArray(collaborationInvitations.namespaceId, mine),
          eq(collaborationInvitations.status, 'pending')
        )
      );

    // Keys and connected apps do not come back, so an old secret never works again.
    await tx
      .update(apiKeys)
      .set({ revokedAt: now, revocationReason: 'account_closed' })
      .where(and(ownedBy(userId), isNull(apiKeys.revokedAt)));
    await tx.execute(sql`DELETE FROM mcp_preselections WHERE user_id = ${userId}`);
    await tx.execute(sql`DELETE FROM mcp_authorization_attempts WHERE user_id = ${userId}`);
    const endedSessions = await revokeUserSessions(tx, userId, { now });
    return { closedAt: now, endedSessions };
  });
}

/** Open a closed account again. Returns false when it was not closed or is already erased. */
export async function reopenAccount(db: AnyDB, userId: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const person = await lockPerson(tx, userId);
    if (!person?.closedAt || person.erasedAt) return false;
    const { closedAt } = person;
    const mine = personalNamespaces(tx, userId);
    await tx.update(users).set({ closedAt: null }).where(eq(users.id, userId));
    await tx
      .update(projects)
      .set({ deletedAt: null })
      .where(and(inArray(projects.namespaceId, mine), eq(projects.deletedAt, closedAt)));
    await tx
      .update(contentSnapshots)
      .set({ withdrawnAt: null, withdrawnBy: null })
      .where(
        and(inArray(contentSnapshots.namespaceId, mine), eq(contentSnapshots.withdrawnAt, closedAt))
      );
    await tx
      .update(yschemaArtifacts)
      .set({ archivedAt: null })
      .where(
        and(
          inArray(yschemaArtifacts.publisherNamespaceId, mine),
          eq(yschemaArtifacts.archivedAt, closedAt)
        )
      );
    return true;
  });
}

/** Drafts and chats that nobody else could read go too, unless a proposal or the history needs them. */
async function deletePrivateWork(tx: AnyDB, userId: string): Promise<void> {
  const unsent = await tx
    .delete(drafts)
    .where(
      and(
        eq(drafts.ownerPrincipalKind, 'human'),
        eq(drafts.ownerPrincipalId, userId),
        sql`COALESCE(${drafts.workspaceStateJson}->>'status', 'draft') <> 'committed'`,
        notExists(
          tx
            .select({ id: proposals.transitionId })
            .from(proposals)
            .where(
              and(
                eq(proposals.projectId, drafts.projectId),
                eq(proposals.workspaceId, drafts.workspaceId)
              )
            )
        )
      )
    )
    .returning({ projectId: drafts.projectId, workspaceId: drafts.workspaceId });
  for (const { projectId, workspaceId } of unsent) {
    if (!projectId || !workspaceId) continue;
    for (const table of [changeSources, savedDraftMoves])
      await tx
        .delete(table)
        .where(and(eq(table.projectId, projectId), eq(table.workspaceId, workspaceId)));
  }
  const chats = await tx
    .select({ id: conversations.conversationId })
    .from(conversations)
    .where(
      and(
        eq(conversations.ownerPrincipalKind, 'human'),
        eq(conversations.ownerPrincipalId, userId),
        eq(conversations.visibility, 'private')
      )
    );
  for (const chat of chats) {
    try {
      await deleteConversation(tx, chat.id);
    } catch (error) {
      if (!(error instanceof ConversationHistoryReferencedError)) throw error;
    }
  }
}

/**
 * Remove everything personal of an account that was closed before `closedBefore`. The row of the
 * person stays, empty, because payments and the history of other repositories point to its ID.
 * Their address stays taken, so nobody can pretend to be them.
 */
export async function eraseAccount(
  db: AnyDB,
  userId: string,
  input: { closedBefore: Date; now?: Date }
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const person = await lockPerson(tx, userId);
    if (!person?.closedAt || person.erasedAt || person.closedAt > input.closedBefore) return false;

    const mine = personalNamespaces(tx, userId);
    const owned = await tx
      .select({ id: projects.projectId })
      .from(projects)
      .where(inArray(projects.namespaceId, mine));
    for (const { id } of owned) await permanentDeleteProject(tx, id);
    await deletePrivateWork(tx, userId);

    await tx.delete(contentSnapshots).where(inArray(contentSnapshots.namespaceId, mine));
    const keys = tx.select({ id: apiKeys.id }).from(apiKeys).where(ownedBy(userId));
    await tx
      .delete(projectGrants)
      .where(or(eq(projectGrants.principalId, userId), inArray(projectGrants.principalId, keys)));
    await tx.delete(namespaceMemberships).where(eq(namespaceMemberships.principalId, userId));
    await tx.delete(connectedAppRequests).where(eq(connectedAppRequests.userId, userId));
    await tx.delete(apiKeys).where(ownedBy(userId));
    await tx
      .delete(collaborationInvitations)
      .where(
        or(
          eq(collaborationInvitations.recipientUserId, userId),
          eq(collaborationInvitations.acceptedByUserId, userId),
          inArray(collaborationInvitations.namespaceId, mine),
          person.email ? eq(collaborationInvitations.recipientEmail, person.email) : undefined
        )
      );
    await tx.delete(exploreLikes).where(eq(exploreLikes.personId, userId));
    await tx.delete(lastSeenVersions).where(eq(lastSeenVersions.personId, userId));
    await tx.delete(pins).where(eq(pins.pinnedBy, userId));
    await tx.delete(templateAuditLog).where(eq(templateAuditLog.ownerId, userId));
    await tx.delete(templates).where(eq(templates.ownerId, userId));
    // Settings of a person or their space carry the ID in the key.
    await tx.delete(globalSettings).where(sql`strpos(${globalSettings.key}, ${userId}) > 0`);
    await tx.delete(sessions).where(eq(sessions.userId, userId));
    await tx.delete(accounts).where(eq(accounts.userId, userId));
    await tx
      .update(namespaces)
      .set({ displayName: DELETED_NAME })
      .where(inArray(namespaces.namespaceId, mine));
    await tx
      .update(users)
      .set({
        email: null,
        emailVerified: false,
        name: null,
        avatarUrl: null,
        username: null,
        passwordHash: null,
        defaultExtractionStyle: null,
        defaultProvider: null,
        defaultModel: null,
        erasedAt: input.now ?? new Date(),
      })
      .where(eq(users.id, userId));
    return true;
  });
}

/** Accounts whose time to come back is over, the oldest first. */
export async function findAccountsToErase(
  db: AnyDB,
  input: { closedBefore: Date; limit?: number }
): Promise<string[]> {
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(and(lte(users.closedAt, input.closedBefore), isNull(users.erasedAt)))
    .orderBy(asc(users.closedAt), asc(users.id))
    .limit(input.limit ?? BATCH);
  return rows.map(({ id }) => id);
}

/**
 * Erase repositories that were deleted before `deletedBefore`. Those of a closed account wait for
 * that account. One that fails is reported and does not stop the others.
 */
export async function eraseDeletedProjects(
  db: AnyDB,
  input: {
    deletedBefore: Date;
    limit?: number;
    onError: (projectId: string, error: unknown) => void;
  }
): Promise<number> {
  const rows = await db
    .select({ id: projects.projectId })
    .from(projects)
    .where(
      and(
        lte(projects.deletedAt, input.deletedBefore),
        notExists(
          db
            .select({ id: users.id })
            .from(namespaces)
            .innerJoin(users, eq(users.id, namespaces.ownerUserId))
            .where(and(eq(namespaces.namespaceId, projects.namespaceId), isNotNull(users.closedAt)))
        )
      )
    )
    .orderBy(asc(projects.deletedAt), asc(projects.projectId))
    .limit(input.limit ?? BATCH);
  let erased = 0;
  for (const { id } of rows) {
    try {
      if (await permanentDeleteProject(db, id, { onlyIfDeleted: true })) erased += 1;
    } catch (error) {
      input.onError(id, error);
    }
  }
  return erased;
}

/** True from the moment a person deletes their account, also after everything is erased. */
export async function isAccountClosed(db: AnyDB, userId: string): Promise<boolean> {
  const [person] = await db
    .select({ closedAt: users.closedAt })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return Boolean(person?.closedAt);
}
