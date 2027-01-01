import { sql } from 'drizzle-orm';
import type { AnyDB } from '../adapters';

export interface CheckCount {
  project_id: string;
  name: string;
  checks: number;
}

/** Checks in each repository a user owns, busiest first. A null user means local ones. */
export async function getOwnedCheckCounts(
  db: AnyDB,
  options: { user_id: string | null; from: Date; to: Date }
): Promise<CheckCount[]> {
  const rows = await db.execute(sql`
    SELECT p.project_id, p.name, COUNT(*)::int AS checks
    FROM projects p
    JOIN validation_runs t ON t.project_id = p.project_id
    WHERE t.created_at BETWEEN ${options.from.toISOString()}::timestamptz AND ${options.to.toISOString()}::timestamptz
      AND p.owner_id IS NOT DISTINCT FROM ${options.user_id}::text
    GROUP BY p.project_id, p.name
    ORDER BY checks DESC, p.name
  `);
  return rows as unknown as CheckCount[];
}
