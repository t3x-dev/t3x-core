import { sql } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import type { WorkspaceOwner } from './drafts';
import { publicValidationRunResult, validationRunVisibility } from './validation-runs';

export type ProjectCheckRecordKind = 'review' | 'validation' | 'schema' | 'pull-request';
export interface ProjectCheckRecord extends Record<string, unknown> {
  id: string;
  address: string | null;
  kind: ProjectCheckRecordKind;
  created_at: string;
  payload: Record<string, unknown>;
}
export interface ProjectCheckRecordQuery {
  projectId: string;
  validationOwner?: WorkspaceOwner | null;
  id?: string;
  summary?: boolean;
  kind?: ProjectCheckRecordKind;
  exclude?: ProjectCheckRecordKind;
  workspace?: string;
  pr?: number;
  commit?: string;
  /** The review a Decision command committed, when no snapshot itself records that commit. */
  commitReviewId?: string;
  q?: string;
  before?: { createdAt: string; id: string };
  limit: number;
}

function reviewCheckSummary(kind: 'replay' | 'validation' | 'runner') {
  const check = sql`s.snapshot #> ARRAY['transition', 'checks', ${kind}::text]`;
  return sql`jsonb_build_object(
    'observation', (${check})->'observation',
    'outcomes', (${check})->'outcomes',
    'has_runs', (${check}) #> '{runs,0}' is not null
  )`;
}

// A Workspace field and its raw YOps path must both be searchable. Shorten only
// unambiguous key selectors, leaving quoted keys, indices and other paths alone.
const operationPath = sql`op.path`;
const operationLocation = sql`CASE
  WHEN ${operationPath} ~ '^content/trees/\\[key=candidate\\]/(children/\\[key=[a-zA-Z0-9_.-]+\\]/)+(children|slots/[a-zA-Z0-9_.-]+)$'
  THEN replace(replace(replace(replace(${operationPath}, 'content/trees/[key=candidate]/', ''),
    '/slots/', '/'), 'children/[key=', ''), ']/', '/')
  ELSE ${operationPath}
END`;

// Project only the first recorded YOp. Never put its values, assertions,
// raw operations or validation logs in a list response.
const operations = sql`s.snapshot #> '{transition,change,operations}'`;
const operationCount = sql`jsonb_array_length(${operations})`;
function firstOperation(projection: ReturnType<typeof sql>) {
  const first = sql`(${operations})->0`;
  return sql`CASE
  WHEN s.snapshot #>> '{transition,change,driver,protocol}' = 't3x.dev/yops'
    AND jsonb_typeof(${operations}) = 'array'
    AND jsonb_typeof(${first}) = 'object'
  THEN (
    SELECT ${projection}
    FROM (
      SELECT one.key, one.value->>'path' AS path
      FROM jsonb_each(${first}) AS one
      WHERE s.snapshot #>> '{transition,change,driver,protocolVersion}' = '1'
        AND jsonb_typeof(one.value->'path') = 'string'
      UNION ALL
      SELECT word.key, substr(CASE WHEN word.key = 'add'
        THEN (${first}->>'in') || COALESCE('/' || (${first}->>'name'), '')
        ELSE ${first}->>word.key END, 2) AS path
      FROM (VALUES ('set'), ('add'), ('remove'), ('rename'), ('move')) AS word(key)
      WHERE s.snapshot #>> '{transition,change,driver,protocolVersion}' = '2'
        AND ${first}->word.key IS NOT NULL
        AND jsonb_typeof(${first}->(CASE WHEN word.key = 'add' THEN 'in' ELSE word.key END)) = 'string'
    ) AS op
    WHERE length(${operationPath}) BETWEEN 1 AND 320
      AND length(op.key) BETWEEN 1 AND 32
    LIMIT 1
  )
END`;
}
export const reviewOperation = firstOperation(sql`jsonb_build_object(
  'name', op.key, 'path', ${operationPath}, 'location', ${operationLocation}, 'total', ${operationCount}
)`);
const reviewSearchName = firstOperation(sql`concat_ws(' ', op.key, ${operationLocation},
  CASE WHEN ${operationCount} > 1 THEN '+' || (${operationCount} - 1)::text || ' more' END, ${operationPath})`);

// Project only the saved revision numbers. A validation result may also hold
// private ownership metadata, input files and provider-specific details.
const workspaceRevision = sql`v.result_json #> '{draft_revision,workspace_revision}'`;
const contentRevision = sql`v.result_json #> '{draft_revision,composition_revision}'`;
const validationSummary = sql`jsonb_build_object(
  'workspace_id', v.workspace_id, 'workflow_name', v.workflow_name,
  'status', v.status, 'gate_status', v.gate_status
) || CASE
  WHEN jsonb_typeof(${workspaceRevision}) = 'number' AND jsonb_typeof(${contentRevision}) = 'number'
  THEN jsonb_build_object('draft_revision', jsonb_build_object(
    'workspace_revision', ${workspaceRevision}, 'composition_revision', ${contentRevision}
  ))
  ELSE '{}'::jsonb
END`;

const reviewSummary = sql`jsonb_build_object(
  'workspace_id', s.workspace_id,
  'snapshot_id', s.snapshot_id,
  'transition_id', s.transition_id,
  'review_digest', s.review_digest,
  'supersedes_snapshot_id', s.supersedes_snapshot_id,
  'supersedes_snapshot_digest', s.supersedes_snapshot_digest,
  'snapshot_digest', s.snapshot_digest,
  'snapshot', jsonb_build_object(
    'review', jsonb_build_object('precondition', s.snapshot #> '{review,precondition}'),
    'objects', jsonb_build_object(
      'commit', jsonb_build_object('digest', s.snapshot #> '{objects,commit,digest}'),
      'result', jsonb_build_object('digest', s.snapshot #> '{objects,result,digest}')
    ),
    'transition', jsonb_build_object(
      'decision', jsonb_build_object(
        'observation', s.snapshot #> '{transition,decision,observation}',
        'outcome', s.snapshot #> '{transition,decision,outcome}'
      ),
      'checks', jsonb_build_object(
        'objectIntegrity', s.snapshot #> '{transition,checks,objectIntegrity}',
        'replay', ${reviewCheckSummary('replay')},
        'validation', ${reviewCheckSummary('validation')},
        'runner', ${reviewCheckSummary('runner')}
      )
    )
  )
)`;

// Commit-filtered Run summaries power History. A receipt need not have an explicit
// predecessor. Only name a single earlier, undecided snapshot of the identical review.
// This reads repository-visible evidence, never the current Workspace or Draft.
const reviewOrigin = sql`jsonb_build_object('original_review', (
  SELECT jsonb_build_object('snapshot_id', min(r.snapshot_id), 'number', min(a.number)::text)
  FROM transition_review_snapshots r
  LEFT JOIN repository_object_addresses a
    ON a.project_id = r.project_id AND a.kind = 'review' AND a.object_id = r.snapshot_id
  WHERE r.project_id = s.project_id AND r.workspace_id = s.workspace_id
    AND r.transition_id = s.transition_id AND r.review_digest = s.review_digest
    AND r.created_at <= s.created_at AND r.snapshot_id <> s.snapshot_id
    AND r.snapshot #> '{review,precondition}' = s.snapshot #> '{review,precondition}'
    AND r.snapshot #>> '{objects,result,digest}' = s.snapshot #>> '{objects,result,digest}'
    AND r.snapshot #>> '{transition,decision,observation}' = 'not_supplied'
    AND r.snapshot #>> '{objects,commit,digest}' IS NULL
    AND s.snapshot #>> '{transition,decision,outcome}' IN ('accepted', 'overridden')
    AND (s.supersedes_snapshot_id IS NULL OR
      (r.snapshot_id = s.supersedes_snapshot_id AND r.snapshot_digest = s.supersedes_snapshot_digest))
  HAVING count(*) = 1
))`;

// The list shows the result of each check. The message says whether a pass was verified.
// Results are out of date once a branch has moved past the commit that was checked.
const pullRequestSummary = sql`jsonb_build_object(
  'number', p.number, 'title', p.title, 'status', p.status,
  'source_branch', p.source_branch, 'target_branch', p.target_branch,
  'readiness_current', p.status IN ('merged', 'closed') OR 2 = (
    SELECT count(*) FROM branches b WHERE b.project_id = p.project_id AND (
      (b.name = p.source_branch AND b.head_commit_hash = p.source_commit_hash)
      OR (b.name = p.target_branch AND b.head_commit_hash = p.target_base_commit_hash))
  ),
  'checks', (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'checkId', c.check_id, 'kind', c.kind, 'title', c.title, 'status', c.status,
      'message', left(c.message, 240)
    ) ORDER BY c.kind, c.title, c.check_id), '[]'::jsonb)
    FROM pull_request_checks c WHERE c.pull_request_id = p.pull_request_id
  )
)`;

/** Read existing evidence without turning review snapshots or current PR checks into runs. */
export async function listProjectCheckRecords(
  db: AnyDB,
  input: ProjectCheckRecordQuery
): Promise<ProjectCheckRecord[]> {
  const reviewPayload = !input.summary
    ? sql`to_jsonb(s)`
    : input.commit
      ? sql`${reviewSummary} || ${reviewOrigin}`
      : reviewSummary;
  const address = sql`CASE WHEN records.kind = 'pull-request' THEN 'pr-' || records.pr::text
    ELSE records.kind || '-' || address.number::text END`;
  const addressJoin = sql`LEFT JOIN repository_object_addresses address
    ON address.project_id = ${input.projectId} AND address.kind = records.kind
    AND address.object_id = records.object_id`;
  const recordKey = input.id?.match(/^(review|validation|schema|pull-request):([\s\S]*)$/);
  const recordAddress = input.id?.match(/^(review|validation|schema|pr)-(0|-?[1-9][0-9]{0,18})$/);
  if (input.id && !recordKey && !recordAddress) return [];
  if (recordAddress) {
    const number = BigInt(recordAddress[2]);
    const inRange =
      recordAddress[1] === 'pr'
        ? number >= -2147483648n && number <= 2147483647n
        : number > 0n && number <= 9223372036854775807n;
    if (!inRange) return [];
  }

  // Resolve one identity inside the owning UNION branch, using the existing indexes.
  const matchRecord = (kind: ProjectCheckRecordKind, objectId: ReturnType<typeof sql>) => {
    if (recordKey)
      return recordKey[1] === kind ? sql`AND ${objectId} = ${recordKey[2]}` : sql`AND FALSE`;
    if (!recordAddress) return sql``;
    if (kind === 'pull-request') {
      return recordAddress[1] === 'pr'
        ? sql`AND p.number = ${recordAddress[2]}::integer`
        : sql`AND FALSE`;
    }
    return recordAddress[1] === kind
      ? sql`AND ${objectId} = (
          SELECT object_id FROM repository_object_addresses
          WHERE project_id = ${input.projectId} AND kind = ${kind} AND number = ${recordAddress[2]}::bigint
        )`
      : sql`AND FALSE`;
  };
  // Page the record keys first so only returned records need their evidence payloads.
  const result = await db.execute<ProjectCheckRecord>(sql`
    WITH records AS (
      SELECT 'review:' || s.snapshot_id AS id, 'review' AS kind, s.snapshot_id AS object_id,
        s.created_at, s.workspace_id AS workspace, NULL::integer AS pr,
        s.snapshot #>> '{objects,commit,digest}' AS commit_hash,
        ${input.q ? reviewSearchName : sql`NULL::text`} AS search_name
      FROM transition_review_snapshots s WHERE s.project_id = ${input.projectId}
        ${matchRecord('review', sql`s.snapshot_id`)}
      UNION ALL
      SELECT 'validation:' || v.id, 'validation', v.id, v.created_at,
        v.workspace_id, NULL::integer, NULL::text, v.workflow_name
      FROM validation_runs v WHERE v.project_id = ${input.projectId}
        AND ${validationRunVisibility(sql`v.result_json`, input.validationOwner)}
        ${matchRecord('validation', sql`v.id`)}
      UNION ALL
      SELECT 'schema:' || y.id, 'schema', y.id, y.created_at,
        NULL::text, NULL::integer, y.commit_hash, y.schema_name
      FROM yschema_validation_runs y WHERE y.project_id = ${input.projectId}
        ${matchRecord('schema', sql`y.id`)}
      UNION ALL
      SELECT 'pull-request:' || p.pull_request_id, 'pull-request', p.pull_request_id, p.updated_at,
        NULL::text, p.number, p.source_commit_hash, p.title
      FROM pull_requests p WHERE p.project_id = ${input.projectId}
        ${matchRecord('pull-request', sql`p.pull_request_id`)}
    ), page AS (
      SELECT records.id, records.kind, records.object_id, records.created_at, records.pr
      FROM records
      ${input.q ? addressJoin : sql``}
      WHERE TRUE
        ${input.kind ? sql`AND records.kind = ${input.kind}` : sql``}
        ${input.exclude ? sql`AND records.kind <> ${input.exclude}` : sql``}
        ${input.workspace ? sql`AND records.workspace = ${input.workspace}` : sql``}
        ${input.pr ? sql`AND records.pr = ${input.pr}` : sql``}
        ${
          input.commit
            ? sql`AND (records.commit_hash = ${input.commit}
                OR records.id = ${`review:${input.commitReviewId ?? ''}`})`
            : sql``
        }
        ${input.q ? sql`AND concat_ws(' ', ${address}, records.id, records.workspace, records.commit_hash, records.pr::text, records.search_name) ILIKE ${`%${input.q.replace(/[\\%_]/g, '\\$&')}%`}` : sql``}
        ${input.before ? sql`AND (records.created_at, records.id) < (${input.before.createdAt}::timestamptz, ${input.before.id})` : sql``}
      ORDER BY records.created_at DESC, records.id DESC
      LIMIT ${Math.max(1, Math.min(input.limit, 101))}
    )
    SELECT records.id, records.kind, records.created_at::text, ${address} AS address,
      CASE records.kind
        WHEN 'review' THEN ${reviewPayload} || jsonb_build_object(
          'operation_preview', ${reviewOperation},
          'content_validation', prep.canonical_json::jsonb #> '{schemaReview,contentValidation}'
        )
        WHEN 'validation' THEN ${
          input.summary
            ? validationSummary
            : sql`to_jsonb(v) || jsonb_build_object('result_json', ${publicValidationRunResult(sql`v.result_json`)})`
        }
        WHEN 'schema' THEN ${
          input.summary
            ? sql`jsonb_build_object('schema_name', y.schema_name, 'commit_hash', y.commit_hash, 'status', y.status,
                'error_count', y.error_count, 'gap_count', y.gap_count)`
            : sql`to_jsonb(y)`
        }
        WHEN 'pull-request' THEN ${input.summary ? pullRequestSummary : sql`to_jsonb(p)`}
      END AS payload
    FROM page records
    ${addressJoin}
    LEFT JOIN transition_review_snapshots s
      ON records.kind = 'review' AND s.snapshot_id = records.object_id
    LEFT JOIN transition_proposal_preparations prep ON prep.transition_id = s.transition_id
    LEFT JOIN validation_runs v ON records.kind = 'validation' AND v.id = records.object_id
    LEFT JOIN yschema_validation_runs y ON records.kind = 'schema' AND y.id = records.object_id
    LEFT JOIN pull_requests p ON records.kind = 'pull-request' AND p.pull_request_id = records.object_id
    ORDER BY records.created_at DESC, records.id DESC
  `);
  return Array.isArray(result) ? result : (result as { rows: ProjectCheckRecord[] }).rows;
}
