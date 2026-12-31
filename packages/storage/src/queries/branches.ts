/**
 * Branches Queries
 *
 * CRUD operations for branches using Drizzle ORM.
 */

import { generateBranchId } from '@t3x-dev/core';
import { and, desc, eq, inArray, isNotNull, lt, or, sql } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import { type Branch, branches } from '../schema';
import { transitionPolicyBindings } from '../schema-transition-commits';
import { drafts } from '../schema-trees';
import { type CursorPage, decodeCursor, toCursorPage } from './pagination';

export interface CreateBranchInput {
  projectId: string;
  name: string;
  /** Exact CommitV2 digest for a historical branch point. Omit to inherit the parent head. */
  headCommitHash?: string;
  parentBranch?: string;
  description?: string;
}

export interface ListBranchesOptions {
  projectId: string;
  limit?: number;
  offset?: number;
  /** Opaque cursor for keyset pagination. Empty string = first page in cursor mode. */
  cursor?: string;
}

/**
 * Insert a new branch
 *
 * Fix 5: Wrap the count + insert inside a transaction to prevent a TOCTOU race
 * where two concurrent insertBranch calls both observe count=0 and both try to
 * set isCurrent=1.
 */
export async function insertBranch(db: AnyDB, input: CreateBranchInput): Promise<Branch> {
  const branchId = generateBranchId();
  const now = new Date();

  return db.transaction(async (tx) => {
    // Check if this is the first branch for the project (inside transaction)
    const [countResult] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(branches)
      .where(eq(branches.projectId, input.projectId));

    const isCurrent = Number(countResult?.count ?? 0) === 0 ? 1 : 0;

    // An explicit historical branch point wins over the parent's mutable head.
    // Application/API callers verify that the Commit belongs to this project.
    let headCommitHash: string | null = input.headCommitHash ?? null;
    if (input.headCommitHash === undefined && input.parentBranch) {
      const parent = await findBranchByName(tx as AnyDB, input.projectId, input.parentBranch);
      headCommitHash = parent?.headCommitHash ?? null;
    }

    const [branch] = await tx
      .insert(branches)
      .values({
        branchId,
        projectId: input.projectId,
        name: input.name,
        parentBranch: input.parentBranch ?? null,
        headCommitHash,
        description: input.description ?? null,
        isCurrent,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    return branch;
  });
}

/**
 * Find branch by project and name
 */
export async function findBranchByName(
  db: AnyDB,
  projectId: string,
  name: string
): Promise<Branch | null> {
  const [branch] = await db
    .select()
    .from(branches)
    .where(and(eq(branches.projectId, projectId), eq(branches.name, name)))
    .limit(1);

  return branch ?? null;
}

/** A branch whose name differs at most in capital letters. */
export async function findBranchLike(
  db: AnyDB,
  projectId: string,
  name: string
): Promise<Branch | null> {
  const [branch] = await db
    .select()
    .from(branches)
    .where(
      and(eq(branches.projectId, projectId), sql`lower(${branches.name}) = lower(${name}::text)`)
    )
    .limit(1);
  return branch ?? null;
}

/**
 * Find branches by project
 */
export async function findBranchesByProject(
  db: AnyDB,
  options: ListBranchesOptions & { cursor: string }
): Promise<CursorPage<Branch>>;
export async function findBranchesByProject(
  db: AnyDB,
  options: Omit<ListBranchesOptions, 'cursor'>
): Promise<Branch[]>;
export async function findBranchesByProject(
  db: AnyDB,
  options: ListBranchesOptions
): Promise<Branch[] | CursorPage<Branch>> {
  const limit = options.limit ?? 100;

  if (options.cursor !== undefined) {
    // Cursor pagination mode (uses updatedAt DESC, branchId DESC for stable keyset)
    const conditions = [eq(branches.projectId, options.projectId)];

    if (options.cursor !== '') {
      const { t, k } = decodeCursor(options.cursor);
      const cursorDate = new Date(t);
      // Keyset: (updated_at < t) OR (updated_at = t AND branch_id < k)
      conditions.push(
        or(
          lt(branches.updatedAt, cursorDate),
          and(eq(branches.updatedAt, cursorDate), lt(branches.branchId, k))
        )!
      );
    }

    const rows = await db
      .select()
      .from(branches)
      .where(and(...conditions))
      .orderBy(desc(branches.updatedAt), desc(branches.branchId))
      .limit(limit + 1);

    return toCursorPage(rows, limit, (b) => ({
      t: b.updatedAt.toISOString(),
      k: b.branchId,
    }));
  }

  // Legacy offset/limit mode
  const offset = options.offset ?? 0;
  return db
    .select()
    .from(branches)
    .where(eq(branches.projectId, options.projectId))
    .orderBy(desc(branches.isCurrent), desc(branches.updatedAt))
    .limit(limit)
    .offset(offset);
}

/**
 * Find current branch for project
 */
export async function findCurrentBranch(db: AnyDB, projectId: string): Promise<Branch | null> {
  const [branch] = await db
    .select()
    .from(branches)
    .where(and(eq(branches.projectId, projectId), eq(branches.isCurrent, 1)))
    .limit(1);

  return branch ?? null;
}

/**
 * Switch to a different branch
 *
 * Fix 2: Make atomic. Both UPDATE statements (unset all current, set target
 * current) are wrapped in a single transaction so no window exists where zero
 * or two branches are simultaneously marked as current.
 */
export async function switchBranch(
  db: AnyDB,
  projectId: string,
  branchName: string
): Promise<Branch | null> {
  const branch = await findBranchByName(db, projectId, branchName);
  if (!branch) return null;

  return db.transaction(async (tx) => {
    const now = new Date();

    // Unset current on all branches
    await tx
      .update(branches)
      .set({ isCurrent: 0, updatedAt: now })
      .where(eq(branches.projectId, projectId));

    // Set current on target branch
    const [updated] = await tx
      .update(branches)
      .set({ isCurrent: 1, updatedAt: now })
      .where(and(eq(branches.projectId, projectId), eq(branches.name, branchName)))
      .returning();

    return updated ?? null;
  });
}

/** True when another branch has this commit too, so nothing gets lost without this one. */
export async function isCommitOnAnotherBranch(
  db: AnyDB,
  projectId: string,
  branchName: string,
  commit: string
): Promise<boolean> {
  const rows = (await db.execute(sql`
    WITH RECURSIVE history(digest) AS (
      SELECT ${branches.headCommitHash} FROM ${branches}
      WHERE ${branches.projectId} = ${projectId} AND ${branches.name} <> ${branchName}
        AND ${branches.headCommitHash} IS NOT NULL
      UNION
      SELECT parent.value ->> 'digest'
      FROM history
      JOIN transition_commits member
        ON member.project_id = ${projectId} AND member.digest = history.digest
      JOIN transition_objects object ON object.digest = member.digest
      CROSS JOIN LATERAL jsonb_array_elements(object.canonical_json::jsonb -> 'parents') parent
    )
    SELECT 1 FROM history WHERE digest = ${commit} LIMIT 1
  `)) as unknown as unknown[] | { rows: unknown[] };
  return (Array.isArray(rows) ? rows : rows.rows).length > 0;
}

/** Holds a branch still for the rest of the caller's transaction. */
export async function lockBranch(
  db: AnyDB,
  projectId: string,
  branchName: string
): Promise<Branch | null> {
  const [branch] = await db
    .select()
    .from(branches)
    .where(and(eq(branches.projectId, projectId), eq(branches.name, branchName)))
    .for('update');
  return branch ?? null;
}

/**
 * Takes away the name of a branch and its rule. Its commits stay, and its drafts are put aside
 * until a branch gets this name again. The caller checks first that nothing gets lost.
 */
export async function deleteBranch(
  db: AnyDB,
  projectId: string,
  branchName: string
): Promise<boolean> {
  if (branchName === 'main') return false;
  return db.transaction(async (rawTx) => {
    const tx = rawTx as AnyDB;
    const branch = await lockBranch(tx, projectId, branchName);
    if (!branch) return false;
    await tx
      .update(drafts)
      .set({ status: 'abandoned', updatedAt: new Date() })
      .where(
        and(
          eq(drafts.projectId, projectId),
          eq(drafts.targetBranch, branchName),
          eq(drafts.status, 'editing'),
          isNotNull(drafts.workspaceId)
        )
      );
    await tx
      .delete(transitionPolicyBindings)
      .where(
        and(
          eq(transitionPolicyBindings.projectId, projectId),
          eq(transitionPolicyBindings.refName, branchName)
        )
      );
    await tx.delete(branches).where(eq(branches.branchId, branch.branchId));
    if (branch.isCurrent === 1) {
      await ensureMainBranch(tx, projectId);
      await switchBranch(tx, projectId, 'main');
    }
    return true;
  });
}

/** The drafts that were put aside when a branch with this name was deleted. */
export async function listDraftsOfDeletedBranch(
  db: AnyDB,
  projectId: string,
  branchName: string
): Promise<{ id: string; workspaceId: string }[]> {
  const own = `workspace_branch:${encodeURIComponent(branchName)}`;
  const rows = await db
    .select({
      id: drafts.id,
      workspaceId: drafts.workspaceId,
      owner: sql<string>`COALESCE(${drafts.ownerPrincipalKind} || ':' || ${drafts.ownerPrincipalId}, ${drafts.id})`,
    })
    .from(drafts)
    .where(
      and(
        eq(drafts.projectId, projectId),
        eq(drafts.targetBranch, branchName),
        eq(drafts.status, 'abandoned')
      )
    )
    .orderBy(desc(sql`${drafts.workspaceId} = ${own}`), desc(drafts.updatedAt));
  const owners = new Set<string>();
  // Nobody can have two drafts on one branch.
  return rows.flatMap(({ id, workspaceId, owner }) => {
    if (!workspaceId || (workspaceId !== own && !workspaceId.startsWith(`${own}:`))) return [];
    if (owners.has(owner)) return [];
    owners.add(owner);
    return [{ id, workspaceId }];
  });
}

/** Everybody finds the draft again that they had on this branch. */
export async function reopenDrafts(db: AnyDB, ids: readonly string[]): Promise<void> {
  if (!ids.length) return;
  await db
    .update(drafts)
    .set({ status: 'editing', updatedAt: new Date() })
    .where(and(inArray(drafts.id, [...ids]), eq(drafts.status, 'abandoned')));
}

/**
 * Ensure main branch exists for project
 */
export async function ensureMainBranch(db: AnyDB, projectId: string): Promise<Branch> {
  const main = await findBranchByName(db, projectId, 'main');
  if (main) return main;

  return db.transaction(async (tx) => {
    const transactionDB = tx as AnyDB;
    const existing = await findBranchByName(transactionDB, projectId, 'main');

    if (existing) {
      return existing;
    }

    const [countResult] = await transactionDB
      .select({ count: sql<number>`count(*)::int` })
      .from(branches)
      .where(eq(branches.projectId, projectId));
    const now = new Date();
    const [created] = await transactionDB
      .insert(branches)
      .values({
        branchId: generateBranchId(),
        projectId,
        name: 'main',
        parentBranch: null,
        headCommitHash: null,
        description: null,
        isCurrent: Number(countResult?.count ?? 0) === 0 ? 1 : 0,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing({ target: [branches.projectId, branches.name] })
      .returning();

    if (created) return created;

    const concurrent = await findBranchByName(transactionDB, projectId, 'main');
    if (!concurrent) {
      throw new Error(`Failed to ensure main branch for project ${projectId}`);
    }
    return concurrent;
  });
}
