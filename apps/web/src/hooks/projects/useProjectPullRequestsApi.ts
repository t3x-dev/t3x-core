import type { MergeDecision } from '@t3x-dev/core';
import { useCallback } from 'react';
import { dispatchCommitCreated } from '@/hooks/commits/commitEvents';
import {
  completeProjectPullRequest,
  dismissProjectPullRequest,
  fetchProjectPullRequest,
  fetchProjectPullRequestComparisons,
  fetchProjectPullRequestMergeReview,
  fetchProjectPullRequests,
  openProjectPullRequest,
  type ProjectPullRequestListOptions,
  rerunPullRequestReadiness,
  savePullRequestMergeDecision,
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
    (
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
      return openProjectPullRequest(projectId, input);
    },
    []
  );

  const fetchCompareCandidates = useCallback((projectId: string, base = 'main') => {
    return fetchProjectPullRequestComparisons(projectId, { base });
  }, []);

  const mergePullRequest = useCallback(
    async (
      projectId: string,
      input: {
        expected_source_commit_id: string;
        expected_target_commit_id: string;
        number: number;
        decisions?: MergeDecision;
        message?: string;
      }
    ) => {
      const merged = await completeProjectPullRequest(projectId, input.number, {
        expected_source_commit_id: input.expected_source_commit_id,
        expected_target_commit_id: input.expected_target_commit_id,
        decisions: input.decisions,
        message: input.message,
      });
      if (merged.merge_commit_id) {
        dispatchCommitCreated({
          projectId,
          hash: merged.merge_commit_id,
          branch: merged.target_branch,
        });
      }
      return merged;
    },
    []
  );

  const closePullRequest = useCallback((projectId: string, input: { number: number }) => {
    return dismissProjectPullRequest(projectId, input.number);
  }, []);

  const rerunReadiness = useCallback((projectId: string, input: { number: number }) => {
    return rerunPullRequestReadiness(projectId, input.number);
  }, []);

  const fetchMergeReview = useCallback((projectId: string, number: number) => {
    return fetchProjectPullRequestMergeReview(projectId, number);
  }, []);

  const saveMergeDecision = useCallback(
    (
      projectId: string,
      number: number,
      draftId: string,
      decisions: MergeDecision,
      expectedRevision: number
    ) => {
      return savePullRequestMergeDecision(projectId, number, draftId, decisions, expectedRevision);
    },
    []
  );

  return {
    closePullRequest,
    createPullRequest,
    fetchCompareCandidates,
    fetchMergeReview,
    fetchPullRequest,
    fetchPullRequests,
    mergePullRequest,
    rerunReadiness,
    saveMergeDecision,
  };
}
