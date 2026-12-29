import { eq } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import { projectOrigins } from '../schema';

export type ProjectOrigin = typeof projectOrigins.$inferSelect;

/** Written once, with the project's first commit. */
export async function insertProjectOrigin(
  db: AnyDB,
  origin: Omit<ProjectOrigin, 'createdAt'>
): Promise<void> {
  await db.insert(projectOrigins).values(origin);
}

export async function findProjectOrigin(
  db: AnyDB,
  projectId: string
): Promise<ProjectOrigin | null> {
  const [row] = await db
    .select()
    .from(projectOrigins)
    .where(eq(projectOrigins.projectId, projectId));
  return row ?? null;
}
