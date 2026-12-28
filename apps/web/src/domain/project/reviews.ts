import { workspaceReviewHref } from '@/domain/workspaces/reviewNavigation';
import { getProjectIdRepoPath, pullRequestsHref } from './repoPath';
import { operationHeading } from './runRecords';

export type ProjectReviewState = 'open' | 'done';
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
export interface ProjectReview {
  id: string;
  kind: 'draft' | 'pull-request';
  number: string | null;
  title: string | null;
  operation: Record<string, unknown> | null;
  status: ProjectReviewStatus;
  branch: string | null;
  source_branch: string | null;
  workspace_id: string | null;
  actor_id: string | null;
  delegator_id: string | null;
  updated_at: string;
}
export interface ProjectReviewPage {
  reviews: ProjectReview[];
  counts: { open: number; done: number };
  next_cursor: string | null;
}

export type ReviewTone = 'attention' | 'good' | 'quiet';
export const REVIEW_STATUS: Record<ProjectReviewStatus, { label: string; tone: ReviewTone }> = {
  waiting: { label: 'Needs decision', tone: 'attention' },
  approved: { label: 'Approved, not committed', tone: 'attention' },
  committed: { label: 'Committed', tone: 'good' },
  rejected: { label: 'Rejected', tone: 'quiet' },
  replaced: { label: 'Replaced by a newer review', tone: 'quiet' },
  outdated: { label: 'Out of date', tone: 'quiet' },
  draft_changed: { label: 'Draft changed, review again', tone: 'attention' },
  pr_draft: { label: 'Draft', tone: 'quiet' },
  pr_open: { label: 'Awaiting checks', tone: 'quiet' },
  pr_checking: { label: 'Checks running', tone: 'quiet' },
  pr_ready: { label: 'Ready to merge', tone: 'attention' },
  pr_blocked: { label: 'Needs decision', tone: 'attention' },
  pr_outdated: { label: 'Checks outdated', tone: 'quiet' },
  pr_merged: { label: 'Merged', tone: 'good' },
  pr_closed: { label: 'Closed', tone: 'quiet' },
};

export function reviewTitle(review: ProjectReview) {
  if (review.kind === 'pull-request') return review.title || `Pull request #${review.number}`;
  return operationHeading(review.operation) ?? 'Draft change';
}

export function reviewReference(review: ProjectReview) {
  const name = review.kind === 'draft' ? 'Review' : 'PR';
  return review.number ? `${name} #${review.number}` : name;
}

export function reviewRoute(review: ProjectReview) {
  if (review.source_branch) return `${review.source_branch} to ${review.branch}`;
  return review.branch ? `to ${review.branch}` : '';
}

export function projectReviewHref(
  projectId: string,
  review: ProjectReview,
  repositoryPath?: string,
  returnTo?: string
) {
  if (review.kind === 'pull-request')
    return pullRequestsHref(
      projectId,
      repositoryPath ?? getProjectIdRepoPath(projectId),
      Number(review.number)
    );
  return workspaceReviewHref(projectId, review.workspace_id ?? '', {
    repositoryPath,
    snapshotNumber: review.number ?? undefined,
    returnTo,
  });
}
