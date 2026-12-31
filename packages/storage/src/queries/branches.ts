/**
 * Branches Queries
 *
 * CRUD operations for branches using Drizzle ORM.
 */

import { generateBranchId } from '@t3x-dev/core';
import { and, desc, eq, lt, or, sql } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import { type Branch, branches } from '../schema';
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

/**
 * Delete a branch
 *
 * Fix 8: Wrap in transaction. The existence/currency check and the DELETE are
 * wrapped in a transaction so a concurrent switchBranch call cannot make this
 * branch current between the read and the delete.
 */
export async function deleteBranch(
  db: AnyDB,
  projectId: string,
  branchName: string
): Promise<boolean> {
  return db.transaction(async (tx) => {
    // Don't delete current branch — re-read inside the transaction
    const branch = await findBranchByName(tx as AnyDB, projectId, branchName);
    if (!branch || branch.isCurrent === 1) return false;

    const result = await tx
      .delete(branches)
      .where(and(eq(branches.projectId, projectId), eq(branches.name, branchName)))
      .returning();

    return result.length > 0;
  });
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
