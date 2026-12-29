import { and, eq } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import { pageDesigns } from '../schema';

export type PageDesignRecord = typeof pageDesigns.$inferSelect;
export type PageDesignStatus = PageDesignRecord['status'];

type Transactional = { transaction: <T>(run: (tx: AnyDB) => Promise<T>) => Promise<T> };

export function listPageDesigns(db: AnyDB, projectId: string): Promise<PageDesignRecord[]> {
  return db.select().from(pageDesigns).where(eq(pageDesigns.projectId, projectId));
}

/** A newer proposal takes the place of the one still waiting. The design in use stays. */
export async function proposePageDesign(
  db: AnyDB,
  input: { projectId: string; digest: string; source: string; createdBy: string }
) {
  const values = { ...input, status: 'proposed' as const, createdAt: new Date() };
  await db
    .insert(pageDesigns)
    .values(values)
    .onConflictDoUpdate({ target: [pageDesigns.projectId, pageDesigns.status], set: values });
}

const matches = (projectId: string, status: PageDesignStatus, digest: string) =>
  and(
    eq(pageDesigns.projectId, projectId),
    eq(pageDesigns.status, status),
    eq(pageDesigns.digest, digest)
  );

/** Approves the exact design the person saw. False when another one has taken its place. */
export function approvePageDesign(
  db: AnyDB,
  input: { projectId: string; digest: string; approvedBy: string }
): Promise<boolean> {
  return (db as unknown as Transactional).transaction(async (tx) => {
    const [proposed] = await tx
      .select({ digest: pageDesigns.digest })
      .from(pageDesigns)
      .where(matches(input.projectId, 'proposed', input.digest))
      .for('update');
    if (!proposed) return false;
    await tx
      .delete(pageDesigns)
      .where(and(eq(pageDesigns.projectId, input.projectId), eq(pageDesigns.status, 'approved')));
    await tx
      .update(pageDesigns)
      .set({ status: 'approved', approvedBy: input.approvedBy, approvedAt: new Date() })
      .where(matches(input.projectId, 'proposed', input.digest));
    return true;
  });
}

export async function removePageDesign(
  db: AnyDB,
  input: { projectId: string; status: PageDesignStatus; digest: string }
): Promise<boolean> {
  const removed = await db
    .delete(pageDesigns)
    .where(matches(input.projectId, input.status, input.digest))
    .returning({ digest: pageDesigns.digest });
  return removed.length > 0;
}
