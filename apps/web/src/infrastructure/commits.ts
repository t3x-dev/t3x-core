/**
 * Commits API (tree-based)
 */

import type { CommitDisplayFields, WorkspaceCommitChanges } from '@t3x-dev/api-client';
import type { SemanticContent, TransitionViewV1 } from '@t3x-dev/core';
import { readCommitted } from './committedReads';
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

// ============================================================================
// ContentNode type (used by DiffDisplayView and other components)
// ============================================================================

/**
 * ContentNode with source info — used by diff display and other components
 * that need node text plus source tracing information.
 */
export interface NodeWithSourceInfo {
  id: string;
  text: string;
  source: {
    turn_hash: string;
    start_char: number;
    end_char: number;
  };
}

// ============================================================================
// ContentNode-based commit types
// Used by diff display and other UI components.
// ============================================================================

/** Source reference for a node within a commit */
export interface NodeSourceRef {
  conversation_id: string;
  turn_hash: string;
  start_char: number;
  end_char: number;
}

/** A single node within a commit's content */
export interface CommitContentNode {
  id: string;
  text: string;
  source_ref?: NodeSourceRef;
  inherited_from?: string;
}

/** Author metadata for a commit */
export interface CommitAuthor {
  type: 'human' | 'agent';
  name?: string;
  id?: string;
}

/** Source reference at the commit level */
export interface CommitSourceRef {
  type: 'conversation' | 'leaf' | 'import';
  id: string;
  title?: string;
  assertion_lessons?: string[];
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
 * Commit exact structured repository state through the server Transition path.
 */
export async function commitRepositoryState(
  projectId: string,
  content: { trees: unknown[]; relations: unknown[] },
  options: {
    branch?: string;
    message?: string;
    expectedHead: string | null;
    sourceConversationId?: string;
  }
): Promise<{
  commit: {
    digest: string;
    hash?: string;
    ref_name: string;
    object: {
      schema: 't3x/commit/v2';
      parents: Array<{ kind: 'commit'; schema: 't3x/commit/v2'; digest: string }>;
      decision: { kind: 'statement'; schema: 't3x/statement/v1'; digest: string };
      result: { kind: 'state'; schema: 't3x/state/v1'; digest: string };
    };
  };
}> {
  const res = await fetchWithTimeout(`${API_V1}/commits`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      project_id: projectId,
      content,
      branch: options.branch ?? 'main',
      message: options.message,
      expected_head: options.expectedHead,
      source_conversation_id: options.sourceConversationId,
    }),
  });
  return handleResponse(res);
}

/**
 * Update commit message (display name).
 */
export async function updateCommitMessage(commitHash: string, message: string): Promise<ApiCommit> {
  const res = await fetchWithTimeout(
    `${API_V1}/commits/${encodeURIComponent(commitHash)}/message`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message }),
    }
  );
  return handleResponse<ApiCommit>(res);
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

// ============================================================================
// ApiCommit helper functions
// ============================================================================
// Moved to @/domain/commitContent (v2 §2.2 pure functions). Re-export
// here for backward compatibility with existing non-component consumers.

export { getSemanticContent, treeSummaryText } from '@/domain/commitContent';
