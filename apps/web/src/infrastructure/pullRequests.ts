import { BranchCommentsSchema, type PullRequestComment } from '@t3x-dev/api-client';
import type {
  ApiPullRequestMergeReview,
  MergeChoiceDecision,
} from '@/domain/project/pullRequestMergeReview';
import { API_V1, fetchWithTimeout, handleResponse } from './core';

export type {
  ApiPullRequestMergeReview,
  ApiPullRequestMergeReviewNode,
  ApiPullRequestMergeReviewSlot,
} from '@/domain/project/pullRequestMergeReview';

export type ProjectPullRequestStatus =
  | 'draft'
  | 'open'
  | 'checking'
  | 'ready'
  | 'blocked'
  | 'merged'
  | 'closed';

export interface ApiProjectPullRequest {
  id: string;
  number: number;
  project_id: string;
  title: string;
  description: string;
  source_branch: string;
  target_branch: string;
  source_commit_id: string;
  target_base_commit_id: string;
  merge_draft_id: string | null;
  merge_commit_id: string | null;
  status: ProjectPullRequestStatus;
  readiness_current?: boolean;
  /** This person wrote it, and the target branch asks for somebody else. */
  needs_another_reviewer?: boolean;
  check_states?: Array<{ kind: string; status: ApiProjectPullRequestCheck['status'] }>;
  author_id: string;
  author_kind?: 'human' | 'agent' | 'service';
  author_delegator_id?: string | null;
  steward_id: string | null;
  review_owner_id: string | null;
  workspace_id: string | null;
  release_lane_id: string | null;
  linked_work: string | null;
  created_at: string;
  updated_at: string;
  merged_at: string | null;
  closed_at: string | null;
}

export interface ApiProjectPullRequestCheck {
  id: string;
  pull_request_id: string;
  kind:
    | 'source_commit'
    | 'target_commit'
    | 'base_freshness'
    | 'schema_compatibility'
    | 'merge_simulation'
    | 'conflict_resolution'
    | 'output_impact'
    | 'review_requirement'
    | 'permission';
  status: 'pending' | 'running' | 'passed' | 'warning' | 'blocked' | 'failed';
  title: string;
  message: string | null;
  started_at: string | null;
  completed_at: string | null;
}

export interface ApiProjectPullRequestActivity {
  id: string;
  pull_request_id: string;
  actor_id: string;
  type:
    | 'created'
    | 'title_updated'
    | 'description_updated'
    | 'status_changed'
    | 'checks_reran'
    | 'commented'
    | 'comment_answered'
    | 'copy_sent'
    | 'comment_resolved'
    | 'comment_reopened'
    | 'base_updated'
    | 'merged'
    | 'closed'
    | 'reopened';
  message: string;
  details?: Record<string, unknown> | null;
  created_at: string;
}

export interface ApiProjectPullRequestDetail extends ApiProjectPullRequest {
  current_heads?: { source_commit_id: string | null; target_commit_id: string | null };
  can_update_branch?: boolean;
  required_action?: { kind: 'schema_migration'; branch: string } | null;
  diff_summary: {
    changed_nodes: number;
    yops_operations: number;
    output_impacts: number;
    source_refs: number;
  };
  checks: ApiProjectPullRequestCheck[];
  activity: ApiProjectPullRequestActivity[];
  comments: PullRequestComment[];
}

export interface ProjectPullRequestListData {
  pull_requests: ApiProjectPullRequest[];
  counts: {
    active: number;
    merged: number;
  };
  page?: {
    next_before: number | null;
    total: number;
    state_counts: { open: number; merged: number; closed: number };
  };
}

export interface ProjectPullRequestListOptions {
  query?: string;
  status?: 'active' | 'merged' | 'all';
  state?: ApiProjectPullRequest['status'];
  limit?: number;
  before?: number;
  signal?: AbortSignal;
}

export interface ApiProjectPullRequestCompareCandidate {
  id: string;
  branch: string;
  base_branch: string;
  title: string;
  description: string;
  head_commit_id: string;
  base_commit_id: string | null;
  merge_base_commit_id?: string | null;
  head_commit_number?: string;
  base_commit_number?: string;
  merge_base_commit_number?: string;
  updated_at: string;
  ahead_by: number | null;
  behind_by: number | null;
  yops_changes: number | null;
  changed_nodes: number | null;
  output_impacts: number | null;
  source_refs: number | null;
  schema: string;
  status: 'ready' | 'already_open' | 'no_changes' | 'base_empty' | 'unavailable';
  status_label: string;
  open_pull_request_number: number | null;
}

export interface ProjectPullRequestCompareData {
  base_branches: string[];
  compare_branches: ApiProjectPullRequestCompareCandidate[];
}

export interface CreateProjectPullRequestInput {
  title: string;
  description: string;
  source_branch: string;
  target_branch: string;
  expected_source_commit_id: string;
  expected_target_commit_id: string;
  draft?: boolean;
  review_owner_id?: string;
  steward_id?: string;
  workspace_id?: string;
  release_lane_id?: string;
}

export interface MergeProjectPullRequestInput {
  expected_review?: { draft_id: string; decision_revision: number; check_ids: string[] };
  expected_source_commit_id: string;
  expected_target_commit_id: string;
  strategy?: 'deterministic_merge';
  message?: string;
  decisions?: MergeChoiceDecision;
}

export async function listProjectPullRequests(
  projectId: string,
  options: ProjectPullRequestListOptions = {}
): Promise<ProjectPullRequestListData> {
  const params = new URLSearchParams();
  if (options.status) params.set('status', options.status);
  if (options.query) params.set('query', options.query);
  if (options.state) params.set('state', options.state);
  if (options.limit) params.set('limit', String(options.limit));
  if (options.before) params.set('before', String(options.before));
  const suffix = params.toString() ? `?${params.toString()}` : '';
  const res = await fetchWithTimeout(
    `${API_V1}/projects/${encodeURIComponent(projectId)}/pull-requests${suffix}`,
    undefined,
    undefined,
    options.signal
  );
  return handleResponse<ProjectPullRequestListData>(res);
}

export async function listProjectPullRequestComparisons(
  projectId: string,
  options: { base?: string } = {}
): Promise<ProjectPullRequestCompareData> {
  const params = new URLSearchParams();
  if (options.base) params.set('base', options.base);
  const suffix = params.toString() ? `?${params.toString()}` : '';
  const res = await fetchWithTimeout(
    `${API_V1}/projects/${encodeURIComponent(projectId)}/pull-requests/compare${suffix}`
  );
  return handleResponse<ProjectPullRequestCompareData>(res);
}

export async function createProjectPullRequest(
  projectId: string,
  input: CreateProjectPullRequestInput
): Promise<ApiProjectPullRequestDetail> {
  const res = await fetchWithTimeout(
    `${API_V1}/projects/${encodeURIComponent(projectId)}/pull-requests`,
    {
      body: JSON.stringify(input),
      headers: { 'Content-Type': 'application/json' },
      method: 'POST',
    }
  );
  return handleResponse<ApiProjectPullRequestDetail>(res);
}

export async function getProjectPullRequest(
  projectId: string,
  number: number
): Promise<ApiProjectPullRequestDetail> {
  const res = await fetchWithTimeout(
    `${API_V1}/projects/${encodeURIComponent(projectId)}/pull-requests/${number}`
  );
  return handleResponse<ApiProjectPullRequestDetail>(res);
}

export async function mergeProjectPullRequest(
  projectId: string,
  number: number,
  input: MergeProjectPullRequestInput
): Promise<ApiProjectPullRequestDetail> {
  const res = await fetchWithTimeout(
    `${API_V1}/projects/${encodeURIComponent(projectId)}/pull-requests/${number}/merge`,
    {
      body: JSON.stringify({ strategy: 'deterministic_merge', ...input }),
      headers: { 'Content-Type': 'application/json' },
      method: 'POST',
    }
  );
  return handleResponse<ApiProjectPullRequestDetail>(res);
}

export async function closeProjectPullRequest(
  projectId: string,
  number: number
): Promise<ApiProjectPullRequest> {
  const res = await fetchWithTimeout(
    `${API_V1}/projects/${encodeURIComponent(projectId)}/pull-requests/${number}/close`,
    {
      method: 'POST',
    }
  );
  return handleResponse<ApiProjectPullRequest>(res);
}

export async function editProjectPullRequest(
  projectId: string,
  number: number,
  words: { title: string; description: string }
): Promise<ApiProjectPullRequestDetail> {
  const res = await fetchWithTimeout(
    `${API_V1}/projects/${encodeURIComponent(projectId)}/pull-requests/${number}`,
    {
      body: JSON.stringify(words),
      headers: { 'Content-Type': 'application/json' },
      method: 'PATCH',
    }
  );
  return handleResponse<ApiProjectPullRequestDetail>(res);
}

export async function reopenProjectPullRequest(
  projectId: string,
  number: number
): Promise<ApiProjectPullRequestDetail> {
  const res = await fetchWithTimeout(
    `${API_V1}/projects/${encodeURIComponent(projectId)}/pull-requests/${number}/reopen`,
    { method: 'POST' }
  );
  return handleResponse<ApiProjectPullRequestDetail>(res);
}

const pullRequestAddress = (projectId: string, number: number) =>
  `${API_V1}/projects/${encodeURIComponent(projectId)}/pull-requests/${number}`;

async function sendComment(url: string, body: unknown) {
  const res = await fetchWithTimeout(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return handleResponse<ApiProjectPullRequestDetail>(res);
}

/** With a change, the comment is about that change. */
export const commentOnPullRequest = (
  projectId: string,
  number: number,
  body: string,
  changeId?: string
) =>
  sendComment(`${pullRequestAddress(projectId, number)}/comments`, { body, change_id: changeId });

export const resolvePullRequestComment = (
  projectId: string,
  number: number,
  commentId: string,
  resolved: boolean
) =>
  sendComment(
    `${pullRequestAddress(projectId, number)}/comments/${encodeURIComponent(commentId)}/resolution`,
    { resolved }
  );

export async function getBranchComments(projectId: string, branch: string) {
  const res = await fetchWithTimeout(
    `${API_V1}/projects/${encodeURIComponent(projectId)}/pull-request-comments?branch=${encodeURIComponent(branch)}`
  );
  return BranchCommentsSchema.parse(await handleResponse(res));
}

export async function rerunProjectPullRequestReadiness(
  projectId: string,
  number: number
): Promise<ApiProjectPullRequestDetail> {
  const res = await fetchWithTimeout(
    `${API_V1}/projects/${encodeURIComponent(projectId)}/pull-requests/${number}/checks/rerun`,
    {
      method: 'POST',
    }
  );
  return handleResponse<ApiProjectPullRequestDetail>(res);
}

/** Merges the target branch into the branch of the pull request. */
export async function updateProjectPullRequestBranch(
  projectId: string,
  number: number
): Promise<ApiProjectPullRequestDetail> {
  const res = await fetchWithTimeout(
    `${API_V1}/projects/${encodeURIComponent(projectId)}/pull-requests/${number}/update-branch`,
    { method: 'POST' }
  );
  return handleResponse<ApiProjectPullRequestDetail>(res);
}

export async function getProjectPullRequestMergeReview(
  projectId: string,
  number: number
): Promise<ApiPullRequestMergeReview> {
  // Checking hundreds of changes takes longer than an ordinary read.
  const res = await fetchWithTimeout(
    `${API_V1}/projects/${encodeURIComponent(projectId)}/pull-requests/${number}/merge-review`,
    undefined,
    60_000
  );
  return handleResponse<ApiPullRequestMergeReview>(res);
}

export async function savePullRequestMergeDecision(
  projectId: string,
  number: number,
  draftId: string,
  decisions: MergeChoiceDecision,
  expectedRevision: number
): Promise<number> {
  const response = await fetchWithTimeout(
    `${API_V1}/projects/${encodeURIComponent(projectId)}/pull-requests/${number}/merge-review`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        draft_id: draftId,
        decisions,
        expected_decision_revision: expectedRevision,
      }),
    }
  );
  return (await handleResponse<{ decision_revision: number }>(response)).decision_revision;
}
