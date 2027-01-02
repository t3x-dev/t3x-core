/**
 * Commits API (tree-based)
 */

import type {
  CommitDisplayFields,
  WorkspaceCommitChanges,
  WorkspaceMove,
} from '@t3x-dev/api-client';
import type { SemanticContent, TransitionViewV1 } from '@t3x-dev/core';
import { forgetCommittedReads, readCommitted } from './committedReads';
import { API_V1, ApiError, buildQueryString, fetchWithTimeout, handleResponse } from './core';

export async function getCommitChanges(
  projectId: string,
  hash: string,
  beforeSequence?: number,
  signal?: AbortSignal
): Promise<WorkspaceCommitChanges> {
  const query = buildQueryString({ before_sequence: beforeSequence });
  const url = `${API_V1}/projects/${encodeURIComponent(projectId)}/commits/${encodeURIComponent(hash)}/changes${query ? `?${query}` : ''}`;
  // Others may wait for the same read, so one reader who leaves does not stop it.
  const changes = await readCommitted(url, async () =>
    handleResponse<WorkspaceCommitChanges>(await fetchWithTimeout(url))
  );
  if (signal?.aborted) throw new ApiError('ABORTED', 'Request was cancelled');
  return changes;
}

/** Remove the words behind a committed change for good. */
export async function removeCommittedWords(
  projectId: string,
  hash: string,
  actionId: string
): Promise<void> {
  const url = `${API_V1}/projects/${encodeURIComponent(projectId)}/commits/${encodeURIComponent(hash)}/actions/${encodeURIComponent(actionId)}/words-removal`;
  await handleResponse(await fetchWithTimeout(url, { method: 'POST' }));
  // The same words can stand behind other values of the commit.
  forgetCommittedReads();
}

// ============================================================================
// Tree-based Commits
// ============================================================================

/** Tree-based commit operations from API response */

export interface ApiCommitOperation {
  created_at: string;
  id: string;
  model: string | null;
  source: string;
  turn_hash: string | null;
  yops: unknown;
}

export interface ApiCommitOperationsResponse {
  commit_hash: string;
  operations: ApiCommitOperation[];
}

/** Tree-based commit from API response */
export interface ApiCommit extends CommitDisplayFields {
  hash: string;
  address_number?: string;
  schema: 't3x/commit/v2';
  parents: string[];
  author: { type: string; id?: string; name?: string };
  committed_at: string;
  content: SemanticContent & { schemaRoot?: string };
  /** A legacy projection may omit the content. Its compatibility placeholder
   * must never be compared as though it were an actual empty State. */
  contentUnavailable?: boolean;
  project_id: string;
  message: string | null;
  branch: string;
  /** The routing fallback is not evidence of a commit's origin. */
  branchUnavailable?: boolean;
  sources: Array<{ type: string; id: string; title?: string }> | null;
  provenance: {
    method: string;
    model?: string;
    schema_ref?: { name: string; version?: string; hash?: string };
  } | null;
  yops_log_ids?: string[];
  position_x?: number;
  position_y?: number;
}

interface CommitHistoryProjection extends CommitDisplayFields {
  address_number?: string;
  assurance?: { decision?: { digest?: string } };
  branch?: string;
  content?: SemanticContent;
  format: 'transition_v2';
  id: string;
  message?: string | null;
  parents: string[];
  project_id?: string;
  recordedAt: string;
  result?: { descriptor?: { digest?: string; schema?: string } };
  schema: 't3x/commit/v2';
}

interface StoredCommitV2Response extends CommitDisplayFields {
  address_number?: string;
  digest: string;
  hash?: string;
  recorded_at?: string;
  committed_at?: string;
  object?: {
    schema: 't3x/commit/v2';
    parents?: Array<{ digest: string }>;
  };
  parents?: string[];
  content?: SemanticContent;
  project_id?: string;
  message?: string | null;
  branch?: string;
  sources?: ApiCommit['sources'];
  provenance?: ApiCommit['provenance'];
}

function emptySemanticContent(): SemanticContent {
  return { trees: [], relations: [] };
}

function normalizeApiCommit(
  raw: ApiCommit | CommitHistoryProjection | StoredCommitV2Response,
  context: {
    branch?: string;
    projectId?: string;
  } = {}
): ApiCommit {
  const author =
    ('author' in raw && raw.author) ||
    (raw.committed_by
      ? { type: raw.committed_by.kind, id: raw.committed_by.id }
      : { type: 'unknown' });
  if ('hash' in raw && !('digest' in raw)) {
    return {
      ...raw,
      author,
      branch: raw.branch || context.branch || 'main',
      ...(!raw.branch ? { branchUnavailable: true } : {}),
      content: raw.content ?? emptySemanticContent(),
      ...(raw.content == null ? { contentUnavailable: true } : {}),
      project_id: raw.project_id || context.projectId || '',
    };
  }

  if ('format' in raw && raw.format === 'transition_v2') {
    return {
      hash: raw.id,
      address_number: raw.address_number,
      schema: raw.schema,
      parents: raw.parents,
      author,
      committed_by: raw.committed_by,
      decided_by: raw.decided_by,
      operation_count: raw.operation_count,
      changed_paths: raw.changed_paths,
      ...(raw.moves ? { moves: raw.moves } : {}),
      committed_at: raw.recordedAt,
      content: raw.content ?? emptySemanticContent(),
      ...(raw.content == null ? { contentUnavailable: true } : {}),
      project_id: raw.project_id || context.projectId || '',
      message: raw.message ?? null,
      branch: raw.branch || context.branch || 'main',
      ...(!raw.branch ? { branchUnavailable: true } : {}),
      sources: null,
      provenance: {
        method: 'transition_v2',
        schema_ref: {
          name: raw.result?.descriptor?.schema ?? 't3x/state/v1',
          hash: raw.result?.descriptor?.digest,
        },
      },
    };
  }

  const stored = raw as StoredCommitV2Response;
  const parents = stored.parents ?? stored.object?.parents?.map((parent) => parent.digest) ?? [];
  return {
    ...stored,
    hash: stored.hash ?? stored.digest,
    schema: stored.object?.schema ?? 't3x/commit/v2',
    parents,
    author,
    committed_at: stored.committed_at ?? stored.recorded_at ?? new Date(0).toISOString(),
    content: stored.content ?? emptySemanticContent(),
    ...(stored.content == null ? { contentUnavailable: true } : {}),
    project_id: stored.project_id || context.projectId || '',
    message: stored.message ?? null,
    branch: stored.branch || context.branch || 'main',
    ...(!stored.branch ? { branchUnavailable: true } : {}),
    sources: stored.sources ?? null,
    provenance: stored.provenance ?? { method: 'transition_v2' },
  };
}

/**
 * List commits by project
 */
export async function listCommits(
  projectId: string,
  branch?: string,
  limit = 50,
  offset = 0,
  signal?: AbortSignal,
  projection?: 'summary'
): Promise<ApiCommit[]> {
  const query = buildQueryString({ branch, limit, offset, projection });
  const res = await fetchWithTimeout(
    `${API_V1}/projects/${projectId}/commits?${query}`,
    undefined,
    undefined,
    signal
  );
  const data = await handleResponse<{ commits: Array<ApiCommit | CommitHistoryProjection> }>(res);
  return data.commits.map((commit) => normalizeApiCommit(commit, { branch, projectId }));
}

/** The commits that a pull request adds, oldest first. */
export async function listPullRequestCommits(
  projectId: string,
  number: number,
  signal?: AbortSignal
) {
  const res = await fetchWithTimeout(
    `${API_V1}/projects/${encodeURIComponent(projectId)}/pull-requests/${number}/commits`,
    undefined,
    undefined,
    signal
  );
  const { commits, total } = await handleResponse<{
    commits: CommitHistoryProjection[];
    total: number;
  }>(res);
  return { commits: commits.map((commit) => normalizeApiCommit(commit, { projectId })), total };
}

export function fetchCommits(
  projectId: string,
  branch?: string,
  limit = 100,
  offset = 0,
  signal?: AbortSignal
): Promise<ApiCommit[]> {
  return listCommits(projectId, branch, limit, offset, signal);
}

/**
 * Get a commit by hash
 */
export async function getApiCommit(commitHash: string, projectId?: string): Promise<ApiCommit> {
  const query = buildQueryString({ project_id: projectId });
  const url = `${API_V1}/commits/${encodeURIComponent(commitHash)}${query ? `?${query}` : ''}`;
  return readCommitted(url, async () => {
    const data = await handleResponse<{ commit: ApiCommit | StoredCommitV2Response }>(
      await fetchWithTimeout(url)
    );
    return normalizeApiCommit(data.commit, { projectId });
  });
}

/** What was moved or renamed in total between an earlier commit and a later one. */
export async function getCommitMoves(projectId: string, since: string, hash: string) {
  const { moves } = await handleResponse<{ moves: WorkspaceMove[] }>(
    await fetchWithTimeout(
      `${API_V1}/projects/${encodeURIComponent(projectId)}/commits/${encodeURIComponent(hash)}/moves?${new URLSearchParams({ since })}`
    )
  );
  return moves;
}

/** Read the server-derived Transition product projection for one commit/ref. */
export async function getCommitTransitionView(
  projectId: string,
  refName: string,
  commitId: string,
  signal?: AbortSignal
): Promise<TransitionViewV1> {
  const query = buildQueryString({ ref: refName });
  const res = await fetchWithTimeout(
    `${API_V1}/projects/${encodeURIComponent(projectId)}/commits/${encodeURIComponent(commitId)}/transition-view?${query}`,
    undefined,
    undefined,
    signal
  );
  const data = await handleResponse<{ transition: TransitionViewV1 }>(res);
  return data.transition;
}

/**
 * Get committed YOps log entries for a commit.
 */
export async function getApiCommitOperations(
  commitHash: string,
  projectId?: string
): Promise<ApiCommitOperationsResponse> {
  const query = buildQueryString({ project_id: projectId });
  const url = `${API_V1}/commits/${encodeURIComponent(commitHash)}/operations${query ? `?${query}` : ''}`;
  return readCommitted(url, async () =>
    handleResponse<ApiCommitOperationsResponse>(await fetchWithTimeout(url))
  );
}
