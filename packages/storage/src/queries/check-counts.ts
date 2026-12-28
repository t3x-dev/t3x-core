import { sql } from 'drizzle-orm';
import type { AnyDB } from '../adapters';

export interface CheckCount {
  project_id: string;
  name: string;
  checks: number;
}

/** Checks and runs in each repository a user owns, busiest first. A null user means local ones. */
export async function getOwnedCheckCounts(
  db: AnyDB,
  options: { user_id: string | null; from: Date; to: Date }
): Promise<CheckCount[]> {
  const between = sql`t.created_at BETWEEN ${options.from.toISOString()}::timestamptz AND ${options.to.toISOString()}::timestamptz`;
  const rows = await db.execute(sql`
    SELECT p.project_id, p.name, COUNT(*)::int AS checks
    FROM projects p
    JOIN (
      SELECT t.project_id FROM validation_runs t WHERE ${between}
      UNION ALL SELECT t.project_id FROM runs t WHERE ${between}
    ) run ON run.project_id = p.project_id
    WHERE p.owner_id IS NOT DISTINCT FROM ${options.user_id}::text
    GROUP BY p.project_id, p.name
    ORDER BY checks DESC, p.name
  `);
  return rows as unknown as CheckCount[];
}
