import type { WorkspaceChatBlock } from '@t3x-dev/api-client';
import { useCallback, useEffect, useState } from 'react';
import { announceReviewsChanged } from '@/hooks/projects/useProjectReviews';
import {
  type ApiProjectPullRequest,
  fetchProjectPullRequests,
  openProjectPullRequest,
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

/** A pull request prepared in chat. Only `create`, called from the person's click, writes. */
export function usePreparedPullRequest(projectId: string, block: PullRequestBlock) {
  const [created, setCreated] = useState<ApiProjectPullRequest | null>();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string>();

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

  return { created, creating, error, ready: created === null, create, check };
}
