import {
  type CreateProjectPullRequestInput,
  closeProjectPullRequest,
  commentOnPullRequest,
  createProjectPullRequest,
  editProjectPullRequest,
  getBranchComments as fetchBranchComments,
  getProjectPullRequest,
  getProjectPullRequestMergeReview,
  listProjectPullRequestComparisons,
  listProjectPullRequests,
  type MergeProjectPullRequestInput,
  mergeProjectPullRequest,
  type ProjectPullRequestListOptions,
  reopenProjectPullRequest,
  rerunProjectPullRequestReadiness,
  resolvePullRequestComment,
  updateProjectPullRequestBranch,
} from '@/infrastructure/pullRequests';

export {
  commentOnPullRequest,
  editProjectPullRequest,
  fetchBranchComments,
  reopenProjectPullRequest,
  resolvePullRequestComment,
};
export type {
  ApiProjectPullRequest,
  ApiProjectPullRequestActivity,
  ApiProjectPullRequestCheck,
  ApiProjectPullRequestCompareCandidate,
  ApiProjectPullRequestDetail,
  ApiPullRequestMergeReview,
  MergeProjectPullRequestInput,
  ProjectPullRequestListOptions,
} from '@/infrastructure/pullRequests';

export function fetchProjectPullRequests(
  projectId: string,
  options: ProjectPullRequestListOptions = {}
) {
  return listProjectPullRequests(projectId, options);
}

export function openProjectPullRequest(projectId: string, input: CreateProjectPullRequestInput) {
  return createProjectPullRequest(projectId, input);
}

export function fetchProjectPullRequest(projectId: string, number: number) {
  return getProjectPullRequest(projectId, number);
}

export function completeProjectPullRequest(
  projectId: string,
  number: number,
  input: MergeProjectPullRequestInput
) {
  return mergeProjectPullRequest(projectId, number, input);
}

export function dismissProjectPullRequest(projectId: string, number: number) {
  return closeProjectPullRequest(projectId, number);
}

export function updatePullRequestBranch(projectId: string, number: number) {
  return updateProjectPullRequestBranch(projectId, number);
}

export function rerunPullRequestReadiness(projectId: string, number: number) {
  return rerunProjectPullRequestReadiness(projectId, number);
}

export function fetchProjectPullRequestComparisons(
  projectId: string,
  options: { base?: string } = {}
) {
  return listProjectPullRequestComparisons(projectId, options);
}

export function fetchProjectPullRequestMergeReview(projectId: string, number: number) {
  return getProjectPullRequestMergeReview(projectId, number);
}

export { savePullRequestMergeDecision } from '@/infrastructure/pullRequests';
