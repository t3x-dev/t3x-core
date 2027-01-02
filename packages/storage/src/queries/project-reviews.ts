import { and, type SQL, sql } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import { projects } from '../schema';
import { reviewOperation } from './project-check-records';
import { type ListProjectsOptions, projectConditions } from './projects';

export type ProjectReviewStatus =
  | 'waiting'
  | 'approved'
  | 'committed'
  | 'rejected'
  | 'replaced'
  | 'outdated'
  | 'draft_changed'
  | 'pr_draft'
  | 'pr_open'
  | 'pr_checking'
  | 'pr_ready'
  | 'pr_blocked'
  | 'pr_outdated'
  | 'pr_merged'
  | 'pr_closed';

export interface ProjectReviewRecord extends Record<string, unknown> {
  id: string;
  kind: 'draft' | 'pull-request';
  number: string | null;
  title: string | null;
  operation: Record<string, unknown> | null;
  status: ProjectReviewStatus;
  /** A recorded check does not allow this Draft to be committed as it is. */
  blocked: boolean;
  /** For a changed Draft: what was reviewed is still the same, only something around it changed. */
  same_changes?: boolean;
  /** The complete content before and after a Draft, frozen when it was sent for review. */
  content: {
    base: unknown;
    draft: unknown;
    /** Items that kept their identity at another place. Null when nothing was moved. */
    relocated?: { from: string; to: string }[] | null;
  } | null;
  branch: string | null;
  source_branch: string | null;
  workspace_id: string | null;
  actor_id: string | null;
  delegator_id: string | null;
  updated_at: string;
}

export interface ProjectReviewCounts extends Record<string, unknown> {
  open: number;
  done: number;
  needs_decision: number;
  blocked: number;
  ready: number;
}

/** The numbers above the list. Each one also filters it. */
export type ProjectReviewNeed = 'needs_decision' | 'blocked' | 'ready';

export interface ProjectReviewQuery {
  projectId: string;
  state: 'open' | 'done';
  /** Only open reviews in this state. The counts stay those of every state. */
  need?: ProjectReviewNeed;
  kind?: ProjectReviewRecord['kind'];
  /** A number such as #4, or words of a title, a branch, or a changed place or value. */
  q?: string;
  before?: { updatedAt: string; id: string };
  limit: number;
}

const NEEDS = {
  needs_decision: sql`(status = 'waiting' AND NOT blocked)`,
  blocked: sql`(is_open AND blocked)`,
  ready: sql`(status IN ('approved', 'pr_ready'))`,
} satisfies Record<ProjectReviewNeed, unknown>;

/** The state of each Review and pull request in the projects that `scope` selects. */
const reviewStates = (scope: SQL) => sql`workspaces AS (
      SELECT project_id, workspace_id, revision FROM drafts WHERE project_id IN (${scope})
    ), latest AS (
      SELECT DISTINCT ON (project_id, transition_id) project_id, snapshot_id, transition_id, workspace_id, created_at,
        change_projection->>'status' AS projected,
        change_projection #>> '{actions,accept,disposition}' <> 'allowed' AS denied,
        snapshot #>> '{objects,commit,digest}' AS commit_digest,
        snapshot #>> '{transition,decision,outcome}' AS outcome,
        snapshot #>> '{review,precondition,refName}' AS branch,
        snapshot #>> '{review,precondition,refHead}' AS ref_head,
        snapshot #>> '{review,precondition,workspaceRevision}' AS draft_revision
      FROM transition_review_snapshots
      WHERE project_id IN (${scope})
      ORDER BY project_id, transition_id, created_at DESC, snapshot_id DESC
    ), draft_reviews AS (
      SELECT latest.*, first_value(latest.snapshot_id) OVER (
          PARTITION BY latest.project_id, latest.workspace_id ORDER BY latest.created_at DESC, latest.snapshot_id DESC
        ) = latest.snapshot_id AS newest,
        EXISTS (
          SELECT 1 FROM transition_command_receipts r
          WHERE r.project_id = latest.project_id AND r.transition_id = latest.transition_id
            AND r.result_kind = 'commit'
        ) AS committed,
        (
          SELECT o.canonical_json::jsonb #>> '{predicate,outcome}'
          FROM transition_command_receipts r
          JOIN transition_objects o ON o.digest = r.result_digest
          WHERE r.project_id = latest.project_id AND r.transition_id = latest.transition_id
            AND r.result_kind = 'decision'
          ORDER BY r.created_at DESC LIMIT 1
        ) AS recorded
      FROM latest
    ), entries AS (
      SELECT d.project_id, 'draft:' || d.transition_id AS id, 'draft' AS kind, d.snapshot_id AS object_id,
        d.created_at AS updated_at, d.workspace_id, d.branch, NULL::text AS source_branch,
        CASE
          WHEN d.committed OR d.commit_digest IS NOT NULL OR d.projected = 'committed' THEN 'committed'
          WHEN COALESCE(d.recorded, d.outcome) = 'rejected' THEN 'rejected'
          WHEN NOT d.newest THEN 'replaced'
          WHEN b.head_commit_hash IS DISTINCT FROM d.ref_head THEN 'outdated'
          WHEN w.revision::text <> d.draft_revision THEN 'draft_changed'
          WHEN COALESCE(d.recorded, d.outcome) IN ('accepted', 'overridden') THEN 'approved'
          ELSE 'waiting'
        END AS status,
        COALESCE(d.denied, FALSE) AS denied
      FROM draft_reviews d
      LEFT JOIN branches b ON b.project_id = d.project_id AND b.name = d.branch
      LEFT JOIN workspaces w ON w.project_id = d.project_id AND w.workspace_id = d.workspace_id
      UNION ALL
      SELECT p.project_id, 'pull-request:' || p.pull_request_id, 'pull-request', p.pull_request_id, p.updated_at,
        NULL::text, p.target_branch, p.source_branch,
        CASE WHEN p.status IN ('open', 'checking', 'ready', 'blocked') AND (
          source.head_commit_hash IS DISTINCT FROM p.source_commit_hash
          OR target.head_commit_hash IS DISTINCT FROM p.target_base_commit_hash
        ) THEN 'pr_outdated' ELSE 'pr_' || p.status END,
        FALSE
      FROM pull_requests p
      LEFT JOIN branches source ON source.project_id = p.project_id AND source.name = p.source_branch
      LEFT JOIN branches target ON target.project_id = p.project_id AND target.name = p.target_branch
      WHERE p.project_id IN (${scope})
    ), sorted AS (
      SELECT *, status IN (
        'waiting', 'approved', 'draft_changed', 'pr_draft', 'pr_open', 'pr_checking', 'pr_ready', 'pr_blocked',
        'pr_outdated'
      ) AS is_open,
        status IN ('draft_changed', 'pr_blocked', 'pr_outdated')
          OR (status = 'waiting' AND denied) AS blocked
      FROM entries
    )`;

/** What a list shows of each entry in `page`. */
const reviewRows = sql`rows AS (
      SELECT page.project_id, page.id, page.kind, page.status, page.blocked, page.branch, page.source_branch, page.workspace_id,
        to_char(page.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS updated_at, page.updated_at AS sort_at,
        COALESCE(p.number, address.number)::text AS number, p.title,
        CASE WHEN s.snapshot_id IS NOT NULL THEN ${reviewOperation} END AS operation,
        CASE WHEN prep.canonical_json::jsonb #> '{schemaReview,draftContent}' IS NOT NULL
          THEN jsonb_build_object(
            'base', prep.canonical_json::jsonb #> '{schemaReview,baseContent}',
            'draft', prep.canonical_json::jsonb #> '{schemaReview,draftContent}'
          )
          -- Reading every identity is only worth it when an edit moved or renamed something.
          || CASE WHEN prep.canonical_json ~ '"(move|rename)":' THEN jsonb_build_object(
            'relocated', (
              SELECT jsonb_agg(jsonb_build_object('from', old.path, 'to', now.path) ORDER BY old.path)
              FROM jsonb_to_recordset(prep.canonical_json::jsonb #> '{ledger,lineage}')
                AS old("nodeId" text, path text, "fromRevision" int)
              JOIN jsonb_to_recordset(prep.canonical_json::jsonb #> '{ledger,lineage}')
                AS now("nodeId" text, path text, "toRevision" int)
                ON now."nodeId" = old."nodeId" AND now."toRevision" IS NULL AND now.path <> old.path
              WHERE old."fromRevision" = 0
            )
          ) ELSE '{}'::jsonb END END AS content,
        -- A new chat, file or schema proposal also gives the Draft a new revision.
        page.status = 'draft_changed' AND EXISTS (
          SELECT 1 FROM drafts now
          WHERE now.project_id = page.project_id AND now.workspace_id = page.workspace_id
            AND prep.canonical_json::jsonb -> 'ledger' = now.workspace_state_json -> 'authoringLedger'
            AND prep.canonical_json::jsonb -> 'basis' = now.workspace_state_json -> 'authoringBasis'
            AND prep.canonical_json::jsonb -> 'schemaBindings'
              = COALESCE(now.workspace_state_json -> 'schemaBindings', '[]'::jsonb)
        ) AS same_changes,
        COALESCE(p.author_id, last_action.actor->>'id') AS actor_id,
        COALESCE(p.author_delegator_id, last_action.actor #>> '{delegator,id}') AS delegator_id
      FROM page
      LEFT JOIN transition_review_snapshots s ON page.kind = 'draft' AND s.snapshot_id = page.object_id
      LEFT JOIN repository_object_addresses address
        ON address.project_id = page.project_id AND address.kind = 'review'
        AND page.kind = 'draft' AND address.object_id = page.object_id
      LEFT JOIN pull_requests p ON page.kind = 'pull-request' AND p.pull_request_id = page.object_id
      LEFT JOIN transition_proposal_preparations prep ON prep.transition_id = s.transition_id
      LEFT JOIN LATERAL (
        SELECT prep.canonical_json::jsonb #> '{ledger,actions,-1,actor}' AS actor
      ) last_action ON TRUE
    )`;

/** What `q` looks for. A Draft has no title, so its recorded changes are searched instead. */
function matches(q: string) {
  const number = /^#?(\d{1,9})$/.exec(q)?.[1];
  const byNumber = number
    ? sql`(
        EXISTS (SELECT 1 FROM pull_requests p
          WHERE p.pull_request_id = sorted.object_id AND p.number = ${number}::integer)
        OR EXISTS (SELECT 1 FROM repository_object_addresses a
          WHERE a.project_id = sorted.project_id AND a.kind = 'review'
            AND a.object_id = sorted.object_id AND a.number = ${number}::bigint)
      )`
    : sql`FALSE`;
  if (q.startsWith('#') && number) return byNumber;
  // A place is stored as day_2 and shown as Day 2.
  const words = `%${q.replaceAll('_', ' ').replace(/[\\%]/g, '\\$&')}%`;
  return sql`(${byNumber}
    OR replace(concat_ws(' ', sorted.branch, sorted.source_branch), '_', ' ') ILIKE ${words}
    OR EXISTS (SELECT 1 FROM pull_requests p
      WHERE sorted.kind = 'pull-request' AND p.pull_request_id = sorted.object_id
        AND replace(concat_ws(' ', p.title, p.description, p.author_id), '_', ' ') ILIKE ${words})
    OR EXISTS (SELECT 1 FROM transition_review_snapshots s,
        jsonb_path_query(s.snapshot #> '{transition,change,operations}',
          'strict $.** ? (@.type() == "string" || @.type() == "number")') AS part
      WHERE sorted.kind = 'draft' AND s.snapshot_id = sorted.object_id
        AND replace(regexp_replace(part #>> '{}',
          '(content/trees/\\[key=candidate\\]/|(children/)?\\[key=|\\])', '', 'g'), '_', ' ') ILIKE ${words}))`;
}

/**
 * Everything that waits for, or received, a decision: the newest saved Review of
 * each Draft change, and each pull request. Status is derived when reading.
 */
export async function listProjectReviews(
  db: AnyDB,
  input: ProjectReviewQuery
): Promise<{
  reviews: ProjectReviewRecord[];
  counts: ProjectReviewCounts;
  /** When each finished review of the last eight days was last updated. */
  finished: string[];
}> {
  const q = input.q?.trim();
  const result = await db.execute<
    ProjectReviewCounts & { reviews: ProjectReviewRecord[]; finished: string[] }
  >(sql`
    WITH ${reviewStates(sql`${input.projectId}`)}, listed AS (
      SELECT * FROM sorted WHERE TRUE
        ${input.kind ? sql`AND kind = ${input.kind}` : sql``}
        ${q ? sql`AND ${matches(q)}` : sql``}
    ), page AS (
      SELECT * FROM listed
      WHERE is_open = ${input.state === 'open'}
        ${input.need ? sql`AND ${NEEDS[input.need]}` : sql``}
        ${input.before ? sql`AND (updated_at, id) < (${input.before.updatedAt}::timestamptz, ${input.before.id})` : sql``}
      ORDER BY updated_at DESC, id DESC
      LIMIT ${Math.max(1, Math.min(input.limit, 101))}
    ), ${reviewRows}
    SELECT
      (SELECT COALESCE(jsonb_agg(to_jsonb(rows) - 'sort_at' - 'project_id' ORDER BY sort_at DESC, id DESC), '[]'::jsonb)
        FROM rows) AS reviews,
      (SELECT count(*)::int FROM listed WHERE is_open) AS open,
      (SELECT count(*)::int FROM listed WHERE NOT is_open) AS done,
      (SELECT count(*)::int FROM listed WHERE ${NEEDS.needs_decision}) AS needs_decision,
      (SELECT count(*)::int FROM listed WHERE ${NEEDS.blocked}) AS blocked,
      (SELECT count(*)::int FROM listed WHERE ${NEEDS.ready}) AS ready,
      (SELECT COALESCE(jsonb_agg(
          to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') ORDER BY updated_at
        ), '[]'::jsonb)
        FROM listed WHERE NOT is_open AND updated_at > NOW() - INTERVAL '8 days') AS finished
  `);
  const [row] = Array.isArray(result)
    ? result
    : (result as { rows: (typeof result)[number][] }).rows;
  const { reviews, finished, open, done, needs_decision, blocked, ready } = row;
  return { reviews, finished, counts: { open, done, needs_decision, blocked, ready } };
}

export interface ProjectOpenReviews {
  project_id: string;
  needs_decision: number;
  blocked: number;
  ready: number;
}

/**
 * How many projects this caller may list, and which of them have an open Review that
 * needs a decision, is blocked or is ready.
 */
export async function listProjectsWithOpenReviews(
  db: AnyDB,
  options: Pick<ListProjectsOptions, 'authority' | 'namespace_id'>
): Promise<{ total: number; projects: ProjectOpenReviews[] }> {
  const result = await db.execute<{ total: number; projects: ProjectOpenReviews[] }>(sql`
    WITH visible AS MATERIALIZED (
      SELECT ${projects.projectId} AS project_id FROM ${projects}
      WHERE ${and(...projectConditions(options))}
    ), ${reviewStates(sql`SELECT project_id FROM visible`)}, needs AS (
      SELECT project_id,
        count(*) FILTER (WHERE ${NEEDS.needs_decision})::int AS needs_decision,
        count(*) FILTER (WHERE ${NEEDS.blocked})::int AS blocked,
        count(*) FILTER (WHERE ${NEEDS.ready})::int AS ready
      FROM sorted WHERE is_open GROUP BY project_id
    )
    SELECT (SELECT count(*)::int FROM visible) AS total,
      (SELECT COALESCE(jsonb_agg(to_jsonb(needs) ORDER BY project_id), '[]'::jsonb)
        FROM needs WHERE needs_decision + blocked + ready > 0) AS projects
  `);
  const [row] = Array.isArray(result)
    ? result
    : (result as { rows: (typeof result)[number][] }).rows;
  return { total: row.total, projects: row.projects };
}

export type WaitingReviewRecord = ProjectReviewRecord & {
  project_id: string;
  project_name: string;
};

/**
 * The newest open Reviews and pull requests that a person can finish now, across every project
 * this caller may change. `total` counts all of them.
 */
export async function listWaitingReviews(
  db: AnyDB,
  options: Pick<ListProjectsOptions, 'authority' | 'namespace_id'> & { limit: number }
): Promise<{ total: number; reviews: WaitingReviewRecord[] }> {
  const { limit, ...scope } = options;
  const result = await db.execute<{
    total: number;
    reviews: WaitingReviewRecord[];
  }>(sql`
    WITH editable AS MATERIALIZED (
      SELECT ${projects.projectId} AS project_id FROM ${projects}
      WHERE ${and(...projectConditions({ ...scope, required_action: 'project:edit' }))}
    ), ${reviewStates(sql`SELECT project_id FROM editable`)}, waiting AS (
      SELECT * FROM sorted WHERE ${NEEDS.needs_decision} OR ${NEEDS.ready}
    ), page AS (
      SELECT * FROM waiting ORDER BY updated_at DESC, id DESC LIMIT ${limit}
    ), ${reviewRows}
    SELECT (SELECT count(*)::int FROM waiting) AS total,
      (SELECT COALESCE(jsonb_agg(to_jsonb(rows) - 'sort_at' || jsonb_build_object('project_name', name)
          ORDER BY sort_at DESC, id DESC), '[]'::jsonb)
        FROM rows JOIN ${projects} USING (project_id)) AS reviews
  `);
  const [row] = Array.isArray(result)
    ? result
    : (result as { rows: (typeof result)[number][] }).rows;
  return { total: row.total, reviews: row.reviews };
}
