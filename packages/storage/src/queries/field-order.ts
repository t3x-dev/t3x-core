import { eq } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import { projectFieldOrders } from '../schema';

/** The order people wrote names in. Null until a change of their own is committed. */
export async function findWrittenFieldOrder(
  db: AnyDB,
  projectId: string,
  { lock = false }: { lock?: boolean } = {}
): Promise<unknown[] | null> {
  const query = db
    .select({ fieldOrder: projectFieldOrders.fieldOrder })
    .from(projectFieldOrders)
    .where(eq(projectFieldOrders.projectId, projectId));
  const [row] = lock ? await query.for('update') : await query;
  return row?.fieldOrder ?? null;
}

export async function saveWrittenFieldOrder(
  db: AnyDB,
  projectId: string,
  fieldOrder: unknown[]
): Promise<void> {
  await db
    .insert(projectFieldOrders)
    .values({ projectId, fieldOrder })
    .onConflictDoUpdate({ target: projectFieldOrders.projectId, set: { fieldOrder } });
}
