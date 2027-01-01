import type { WorkspaceChatBlock } from '@t3x-dev/api-client';
import { useCallback, useEffect, useState } from 'react';
import { useProjectPullRequestsApi } from '@/hooks/projects/useProjectPullRequestsApi';
import { announceReviewsChanged } from '@/hooks/projects/useProjectReviews';
import {
  type ApiProjectPullRequest,
  type ApiProjectPullRequestDetail,
  type ApiPullRequestMergeReview,
  fetchProjectPullRequest,
  fetchProjectPullRequestMergeReview,
  fetchProjectPullRequests,
  openProjectPullRequest,
  rerunPullRequestReadiness,
} from '@/queries/projectPullRequests';

export type PullRequestBlock = Extract<WorkspaceChatBlock, { kind: 'pull_request' }>;
export type PullRequestStatus = ApiProjectPullRequest['status'];

// The saved message only names a request. Whether it exists always comes from the server,
// so a reload or a lost response can never offer to create the same one twice.
async function findCreated(projectId: string, block: PullRequestBlock) {
  const { pull_requests: list } = await fetchProjectPullRequests(projectId, { status: 'all' });
  const same = list.filter(
    (item) => item.source_branch === block.sourceBranch && item.target_branch === block.targetBranch
  );
  return (
    same.find((item) => item.source_commit_id === block.sourceCommitId) ??
    same.find((item) => item.status !== 'merged' && item.status !== 'closed')
  );
}

/** What a merge would do right now. The button sends exactly this, so nothing newer slips in. */
export interface PullRequestMerge {
  detail: ApiProjectPullRequestDetail;
  /** Missing when something stops the merge. */
  review?: ApiPullRequestMergeReview;
  /** Why it cannot be merged here. */
  waiting?: string;
}

async function prepareMerge(projectId: string, number: number): Promise<PullRequestMerge> {
  let detail = await fetchProjectPullRequest(projectId, number);
  if (detail.status === 'merged' || detail.status === 'closed') return { detail };
  if (!detail.readiness_current || !['ready', 'blocked'].includes(detail.status))
    detail = await rerunPullRequestReadiness(projectId, number);
  if (detail.needs_another_reviewer)
    return { detail, waiting: `${detail.target_branch} asks for another reviewer.` };
  if (detail.status !== 'ready' || detail.required_action)
    return { detail, waiting: 'Something stops the merge. Open the pull request to see it.' };
  return { detail, review: await fetchProjectPullRequestMergeReview(projectId, number) };
}

/** A pull request prepared in chat. Only `create` and `merge`, called from the person's click, change a branch. */
export function usePreparedPullRequest(
  projectId: string,
  block: PullRequestBlock,
  active: boolean
) {
  const [created, setCreated] = useState<ApiProjectPullRequest | null>();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string>();
  const [merge, setMerge] = useState<PullRequestMerge>();
  const [merging, setMerging] = useState(false);
  const { mergePullRequest } = useProjectPullRequestsApi();

  // biome-ignore lint/correctness/useExhaustiveDependencies: a saved block never changes, but each render parses a new object.
  const check = useCallback(async () => {
    setError(undefined);
    try {
      setCreated((await findCreated(projectId, block)) ?? null);
    } catch {
      setError('Could not check whether this pull request exists.');
    }
  }, [projectId, block.sourceBranch, block.targetBranch, block.sourceCommitId]);
  useEffect(() => void check(), [check]);

  async function create() {
    if (creating || created !== null) return;
    setCreating(true);
    setError(undefined);
    try {
      const opened = await openProjectPullRequest(projectId, {
        title: block.title,
        description: block.description,
        source_branch: block.sourceBranch,
        target_branch: block.targetBranch,
        expected_source_commit_id: block.sourceCommitId,
        expected_target_commit_id: block.targetCommitId,
      });
      setCreated(opened);
      announceReviewsChanged(projectId);
    } catch (cause) {
      // A lost response may still have created it.
      const found = await findCreated(projectId, block).catch(() => undefined);
      if (found) setCreated(found);
      else setError(cause instanceof Error ? cause.message : 'The pull request was not created.');
    } finally {
      setCreating(false);
    }
  }

  const number =
    created && created.status !== 'merged' && created.status !== 'closed'
      ? created.number
      : undefined;
  const readMerge = useCallback(async () => {
    if (number === undefined) return;
    const found = await prepareMerge(projectId, number).catch(() => undefined);
    setMerge(found);
    if (found) setCreated(found.detail);
  }, [projectId, number]);
  // Only the latest card can merge, so only that one runs checks.
  useEffect(() => {
    if (active) void readMerge();
  }, [active, readMerge]);

  async function confirmMerge() {
    const review = merge?.review;
    if (!review || merging) return;
    setMerging(true);
    setError(undefined);
    try {
      const { detail } = merge;
      const merged = await mergePullRequest(projectId, {
        number: detail.number,
        expected_source_commit_id: detail.source_commit_id,
        expected_target_commit_id: detail.target_base_commit_id,
        expected_review: {
          draft_id: review.draft_id,
          decision_revision: review.decision_revision,
          check_ids: detail.checks.map(({ id }) => id),
        },
      });
      setCreated(merged);
      announceReviewsChanged(projectId);
    } catch (cause) {
      // A lost response may still have merged it, and a newer commit needs another look.
      setError(cause instanceof Error ? cause.message : 'The pull request was not merged.');
      await readMerge();
    } finally {
      setMerging(false);
    }
  }

  return {
    created,
    creating,
    error: created?.status === 'merged' ? undefined : error,
    ready: created === null,
    create,
    check,
    merge: number === undefined ? undefined : merge,
    merging,
    confirmMerge,
  };
}
