import { sql } from 'drizzle-orm';
import type { AnyDB } from '../adapters';

/*
 * Saved history is stored once by its content, so two repositories can share it and nothing
 * cascades from a repository. These two steps remove what only an erased repository used.
 */

const DIGEST = 'sha256:[0-9a-f]{64}';

/** Every place that points to saved history. */
const referenced = sql`
  SELECT project_id, digest FROM transition_commits
  UNION ALL SELECT project_id, decision_digest FROM transition_decision_authorizations
  UNION ALL SELECT project_id, decision_digest FROM transition_decision_ledger
  UNION ALL SELECT project_id, proposal_digest FROM transition_proposal_memberships
  UNION ALL SELECT project_id, effect_digest FROM transition_proposal_memberships
  UNION ALL SELECT project_id, result_digest FROM transition_command_receipts
    WHERE result_digest IS NOT NULL
  UNION ALL SELECT proposal.project_id, statement.statement_digest
    FROM transition_statement_memberships AS statement
    JOIN transition_proposal_memberships AS proposal USING (transition_id)`;

async function digests(db: AnyDB, query: ReturnType<typeof sql>): Promise<string[]> {
  const result = (await db.execute(query)) as unknown;
  const rows = (Array.isArray(result) ? result : (result as { rows: unknown[] }).rows) as {
    digest: string;
  }[];
  return rows.map((row) => row.digest);
}

/** Everything the history of a repository consists of. Read this before the repository goes. */
export function findProjectHistory(db: AnyDB, projectId: string): Promise<string[]> {
  return digests(
    db,
    sql`WITH RECURSIVE used(digest) AS (
        SELECT digest FROM (${referenced}) AS root WHERE root.project_id = ${projectId}
        UNION
        SELECT found.match[1] FROM used
          JOIN transition_objects AS object ON object.digest = used.digest
          CROSS JOIN LATERAL regexp_matches(object.canonical_json, ${DIGEST}, 'g') AS found(match)
      )
      SELECT object.digest FROM transition_objects AS object JOIN used USING (digest)`
  );
}

/** Delete the part of `history` that nothing else uses. Call this after the repository is gone. */
export async function deleteUnusedHistory(tx: AnyDB, history: string[]): Promise<void> {
  if (!history.length) return;
  // Saving the same content again would keep the old row, so nobody may save until this is done.
  await tx.execute(sql`SET LOCAL lock_timeout = '5s'`);
  await tx.execute(sql`LOCK TABLE transition_objects IN SHARE ROW EXCLUSIVE MODE`);
  await tx.execute(sql`
    WITH RECURSIVE candidate AS (
      SELECT value AS digest FROM jsonb_array_elements_text(${JSON.stringify(history)}::jsonb)
    ), kept(digest) AS (
      SELECT digest FROM (
        SELECT root.digest FROM (${referenced}) AS root
        UNION
        SELECT found.match[1] FROM transition_objects AS object
          CROSS JOIN LATERAL regexp_matches(object.canonical_json, ${DIGEST}, 'g') AS found(match)
          WHERE object.digest NOT IN (SELECT digest FROM candidate)
      ) AS elsewhere WHERE digest IN (SELECT digest FROM candidate)
      UNION
      SELECT found.match[1] FROM kept
        JOIN transition_objects AS object ON object.digest = kept.digest
        CROSS JOIN LATERAL regexp_matches(object.canonical_json, ${DIGEST}, 'g') AS found(match)
    )
    DELETE FROM transition_objects
      WHERE digest IN (SELECT digest FROM candidate EXCEPT SELECT digest FROM kept)`);
}
