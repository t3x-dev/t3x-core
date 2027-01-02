import { useCallback } from 'react';
import type { MergeChoiceDecision } from '@/domain/project/pullRequestMergeReview';
import { dispatchCommitCreated } from '@/hooks/commits/commitEvents';
import { announceReviewsChanged } from '@/hooks/projects/useProjectReviews';
import { invalidateQueries } from '@/hooks/shared/useQuery';
import {
  commentOnPullRequest,
  completeProjectPullRequest,
  dismissProjectPullRequest,
  editProjectPullRequest,
  fetchProjectPullRequest,
  fetchProjectPullRequestComparisons,
  fetchProjectPullRequestMergeReview,
  fetchProjectPullRequests,
  type MergeProjectPullRequestInput,
  openProjectPullRequest,
  type ProjectPullRequestListOptions,
  reopenProjectPullRequest,
  rerunPullRequestReadiness,
  resolvePullRequestComment,
  savePullRequestMergeDecision,
  updatePullRequestBranch,
} from '@/queries/projectPullRequests';

export type {
  ApiProjectPullRequest,
  ApiProjectPullRequestActivity,
  ApiProjectPullRequestCheck,
  ApiProjectPullRequestCompareCandidate,
  ApiProjectPullRequestDetail,
} from '@/queries/projectPullRequests';

export function useProjectPullRequestsApi() {
  const fetchPullRequests = useCallback(
    (projectId: string, options: ProjectPullRequestListOptions) =>
      fetchProjectPullRequests(projectId, options),
    []
  );

  const fetchPullRequest = useCallback((projectId: string, number: number) => {
    return fetchProjectPullRequest(projectId, number);
  }, []);

  const createPullRequest = useCallback(
    async (
      projectId: string,
      input: {
        description: string;
        expected_source_commit_id: string;
        expected_target_commit_id: string;
        source_branch: string;
        target_branch: string;
        title: string;
      }
    ) => {
      const created = await openProjectPullRequest(projectId, input);
      announceReviewsChanged(projectId);
      return created;
    },
    []
  );

  const fetchCompareCandidates = useCallback((projectId: string, base = 'main') => {
    return fetchProjectPullRequestComparisons(projectId, { base });
  }, []);

  const mergePullRequest = useCallback(
    async (
      projectId: string,
      { number, ...input }: MergeProjectPullRequestInput & { number: number }
    ) => {
      const merged = await completeProjectPullRequest(projectId, number, input);
      if (merged.merge_commit_id) {
        dispatchCommitCreated({
          projectId,
          hash: merged.merge_commit_id,
          branch: merged.target_branch,
        });
        // The merge closes the issues that the pull request fixes.
        invalidateQueries('project-issues');
      }
      return merged;
    },
    []
  );

  const closePullRequest = useCallback(async (projectId: string, input: { number: number }) => {
    const closed = await dismissProjectPullRequest(projectId, input.number);
    announceReviewsChanged(projectId);
    return closed;
  }, []);

  const editPullRequest = useCallback(
    async (
      projectId: string,
      { number, ...words }: { number: number; title: string; description: string }
    ) => {
      const edited = await editProjectPullRequest(projectId, number, words);
      announceReviewsChanged(projectId);
      return edited;
    },
    []
  );

  const reopenPullRequest = useCallback(async (projectId: string, input: { number: number }) => {
    const reopened = await reopenProjectPullRequest(projectId, input.number);
    announceReviewsChanged(projectId);
    return reopened;
  }, []);

  const commentOn = useCallback(
    async (projectId: string, number: number, body: string, changeId?: string) => {
      const updated = await commentOnPullRequest(projectId, number, body, changeId);
      invalidateQueries('branch-comments');
      return updated;
    },
    []
  );

  const resolveComment = useCallback(
    async (projectId: string, number: number, commentId: string, resolved: boolean) => {
      const updated = await resolvePullRequestComment(projectId, number, commentId, resolved);
      invalidateQueries('branch-comments');
      return updated;
    },
    []
  );

  const rerunReadiness = useCallback(async (projectId: string, input: { number: number }) => {
    const checked = await rerunPullRequestReadiness(projectId, input.number);
    announceReviewsChanged(projectId);
    return checked;
  }, []);

  const updateBranch = useCallback(async (projectId: string, input: { number: number }) => {
    const updated = await updatePullRequestBranch(projectId, input.number);
    dispatchCommitCreated({
      projectId,
      hash: updated.source_commit_id,
      branch: updated.source_branch,
    });
    announceReviewsChanged(projectId);
    return updated;
  }, []);

  const fetchMergeReview = useCallback((projectId: string, number: number) => {
    return fetchProjectPullRequestMergeReview(projectId, number);
  }, []);

  const saveMergeDecision = useCallback(
    (
      projectId: string,
      number: number,
      draftId: string,
      decisions: MergeChoiceDecision,
      expectedRevision: number
    ) => {
      return savePullRequestMergeDecision(projectId, number, draftId, decisions, expectedRevision);
    },
    []
  );

  return {
    closePullRequest,
    commentOn,
    createPullRequest,
    editPullRequest,
    fetchCompareCandidates,
    fetchMergeReview,
    fetchPullRequest,
    fetchPullRequests,
    mergePullRequest,
    reopenPullRequest,
    rerunReadiness,
    resolveComment,
    saveMergeDecision,
    updateBranch,
  };
}
