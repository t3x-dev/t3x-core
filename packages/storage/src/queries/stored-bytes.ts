import { eq, inArray, isNull, type SQL, sql } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import { projects } from '../schema';

export interface StoredBytes {
  project_id: string;
  /** Uploaded files, the text read from them, pictures in its content, and its logo. */
  files: number;
  /** Chat messages, with edits made to them. */
  chats: number;
  /** Commits, drafts, reviews and run results. */
  history: number;
  total: number;
}

const size = (...columns: string[]) =>
  sql.raw(columns.map((column) => `COALESCE(pg_column_size(${column}), 0)`).join(' + '));

/**
 * How much content each project keeps, as the database stores it. Indexes and row overhead are
 * left out. Column sizes come from the row, so large files and texts are never read. An object that
 * two projects share counts for both, and once within a project.
 */
export async function getStoredBytes(
  db: AnyDB,
  projectIds: readonly string[]
): Promise<StoredBytes[]> {
  if (projectIds.length === 0) return [];
  const picked = inArray(projects.projectId, [...new Set(projectIds)]);
  const part = (kind: string, table: string, columns: SQL): SQL =>
    sql`SELECT p.project_id, ${sql.raw(`'${kind}'`)} AS kind, ${columns} AS bytes FROM picked p JOIN ${sql.raw(table)} t ON t.project_id = p.project_id`;

  const parts = [
    part('files', 'materials', size('t.content_text', 't.metadata')),
    sql`SELECT p.project_id, 'files', f.byte_length FROM picked p JOIN materials m ON m.project_id = p.project_id JOIN material_files f ON f.material_id = m.id`,
    part('files', 'project_logos', sql.raw('t.byte_length')),
    part('files', 'state_files', sql.raw('t.byte_length')),
    part('chats', 'turns', size('t.content', 't.content_blocks', 't.rings_json')),
    part('chats', 'source_text_revisions', size('t.base_content', 't.content', 't.spans')),
    part('history', 'drafts', size('t.nodes_json', 't.workspace_state_json')),
    part('history', 'yops_log', size('t.yops', 't.metadata')),
    part('history', 'transition_proposal_memberships', size('t.request_canonical_json')),
    part('history', 'transition_review_snapshots', size('t.snapshot', 't.change_projection')),
    part('history', 'state_presentations', size('t.document')),
    part('history', 'runs', size('t.inputs_json', 't.result_json', 't.full_trace_json')),
    sql`SELECT r.project_id, 'history', ${size('o.canonical_json')} FROM reachable r JOIN transition_objects o ON o.digest = r.digest`,
  ];

  const result = await db.execute(sql`
    WITH picked AS (SELECT ${projects.projectId} AS project_id FROM ${projects} WHERE ${picked}),
    commits AS (
      SELECT c.project_id, c.digest, o.canonical_json::jsonb AS body
      FROM picked p
      JOIN transition_commits c ON c.project_id = p.project_id
      JOIN transition_objects o ON o.digest = c.digest
    ),
    proposals AS (
      SELECT t.project_id, t.transition_id, t.proposal_digest, t.effect_digest
      FROM picked p JOIN transition_proposal_memberships t ON t.project_id = p.project_id
    ),
    reachable AS (
      SELECT project_id, digest FROM commits
      UNION SELECT project_id, body #>> '{result,digest}' FROM commits
      UNION SELECT project_id, body #>> '{decision,digest}' FROM commits
      UNION SELECT project_id, proposal_digest FROM proposals
      UNION SELECT project_id, effect_digest FROM proposals
      UNION SELECT t.project_id, s.statement_digest
        FROM proposals t JOIN transition_statement_memberships s ON s.transition_id = t.transition_id
    ),
    parts (project_id, kind, bytes) AS (${sql.join(parts, sql` UNION ALL `)})
    SELECT p.project_id,
      COALESCE(SUM(b.bytes) FILTER (WHERE b.kind = 'files'), 0)::text AS files,
      COALESCE(SUM(b.bytes) FILTER (WHERE b.kind = 'chats'), 0)::text AS chats,
      COALESCE(SUM(b.bytes) FILTER (WHERE b.kind = 'history'), 0)::text AS history
    FROM picked p LEFT JOIN parts b ON b.project_id = p.project_id
    GROUP BY p.project_id ORDER BY p.project_id
  `);

  return (result as unknown as Record<'project_id' | 'files' | 'chats' | 'history', string>[]).map(
    (row) => {
      const [files, chats, history] = [row.files, row.chats, row.history].map(Number) as [
        number,
        number,
        number,
      ];
      return { project_id: row.project_id, files, chats, history, total: files + chats + history };
    }
  );
}

export interface RepositoryStorage extends StoredBytes {
  name: string;
  /** A deleted repository keeps its space until it is removed for good. */
  deleted: boolean;
}

/** Storage of every repository a user owns, largest first. A null user means unowned local ones. */
export async function getOwnedRepositoryStorage(
  db: AnyDB,
  userId: string | null
): Promise<RepositoryStorage[]> {
  const owned = await db
    .select({ id: projects.projectId, name: projects.name, deletedAt: projects.deletedAt })
    .from(projects)
    .where(userId === null ? isNull(projects.ownerId) : eq(projects.ownerId, userId));
  const byId = new Map(owned.map((project) => [project.id, project]));
  const sizes = await getStoredBytes(db, [...byId.keys()]);
  return sizes
    .map((row) => ({
      ...row,
      name: byId.get(row.project_id)?.name ?? '',
      deleted: byId.get(row.project_id)?.deletedAt != null,
    }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}
