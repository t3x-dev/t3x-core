import type { TransitionProtocolValue, WorkspaceMove } from '@t3x-dev/api-client';
import { delegatedActorLabel } from '@/domain/composePresentation';
import type { ItemStatus } from '@/domain/format/itemStatus';
import { changePlaces, changeValues } from '@/domain/format/valueText';
import { documentChanges } from '@/domain/workspaces/proposalChanges';
import { workspaceReviewHref } from '@/domain/workspaces/reviewNavigation';
import { getProjectIdRepoPath, pullRequestsHref } from './repoPath';
import { operationHeading } from './runRecords';

export type ProjectReviewState = 'open' | 'done';
/** The numbers above the list. Each one also filters it. */
export const REVIEW_NEEDS = {
  needs_decision: 'Needs decision',
  blocked: 'Blocked',
  ready: 'Ready',
} as const satisfies Record<string, ItemStatus>;
export type ProjectReviewNeed = keyof typeof REVIEW_NEEDS;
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
  blocked: boolean;
  /** For a changed draft: what was reviewed is still the same. An older server does not say. */
  same_changes?: boolean;
  /** Only the parts that differ. Null when they were not recorded or are too large. */
  change: {
    before?: TransitionProtocolValue;
    after?: TransitionProtocolValue;
    moves?: WorkspaceMove[];
  } | null;
  branch: string | null;
  source_branch: string | null;
  workspace_id: string | null;
  actor_id: string | null;
  delegator_id: string | null;
  updated_at: string;
}
export interface ProjectReviewPage {
  reviews: ProjectReview[];
  counts: { open: number; done: number; needs_decision: number; blocked: number; ready: number };
  finished: string[];
  next_cursor: string | null;
}

export type OpenReviewCounts = Record<ProjectReviewNeed, number>;
export interface OpenReviews {
  /** Every repository in the list, with or without an open review. */
  total: number;
  /** Only the repositories where something is open. */
  projects: ({ project_id: string } & OpenReviewCounts)[];
}

export type WaitingReview = ProjectReview & {
  project_id: string;
  project_name: string;
  /** Such as `/owner/name`. */
  project_path: string | null;
};
export interface WaitingReviews {
  /** Every review that waits, also those not listed. */
  total: number;
  reviews: WaitingReview[];
}

/** A repository shows the first of these that it has. What waits for a person comes first. */
export function repositoryStatus(
  open: OpenReviewCounts | undefined,
  asked?: ProjectReviewNeed
): ItemStatus | undefined {
  if (!open) return undefined;
  const needs = Object.keys(REVIEW_NEEDS) as ProjectReviewNeed[];
  const need = asked && open[asked] ? asked : needs.find((id) => open[id] > 0);
  return need && REVIEW_NEEDS[need];
}

interface ReviewState {
  status?: ItemStatus;
  /** What came of a review that did not change the branch. Shown in place of a value. */
  outcome?: string;
  /** Why it is blocked, or what it waits for. Shown when the row is open. */
  note?: string;
}

export const REVIEW_STATES: Record<ProjectReviewStatus, ReviewState> = {
  waiting: { status: 'Needs decision' },
  approved: { status: 'Ready', note: 'Reviewed, not committed yet.' },
  committed: { status: 'Done' },
  rejected: { outcome: 'Not used' },
  replaced: { outcome: 'Replaced by a newer review' },
  outdated: { outcome: 'Out of date', note: 'The branch moved after this review was prepared.' },
  draft_changed: {
    status: 'Blocked',
    note: 'The draft changed after this review. Review it again.',
  },
  pr_draft: { status: 'Draft' },
  pr_open: { note: 'The checks have not run yet.' },
  pr_checking: { note: 'The checks are running.' },
  pr_ready: { status: 'Ready' },
  pr_blocked: { status: 'Blocked', note: 'A conflict or a failed check must be resolved first.' },
  pr_outdated: { status: 'Blocked', note: 'A branch moved after the checks ran. Run them again.' },
  pr_merged: { status: 'Done' },
  pr_closed: { outcome: 'Closed without merging' },
};

/** The draft moved on, but not the changes that were reviewed. */
export const SAME_CHANGES =
  'These changes are still the same, but the draft around them changed, such as a new chat or file.';

export function reviewState(review: ProjectReview): ReviewState {
  if (review.status === 'draft_changed' && review.same_changes)
    return { status: 'Blocked', note: `${SAME_CHANGES} Review it again.` };
  if (review.status === 'waiting' && review.blocked)
    return { status: 'Blocked', note: 'A check does not allow this change yet.' };
  return REVIEW_STATES[review.status];
}

/** The same rows, names and values that the review itself shows. */
export function reviewChanges(review: ProjectReview) {
  if (!review.change) return [];
  const { before, after, moves } = review.change;
  return documentChanges(before, after, moves).rows;
}
export type ReviewChange = ReturnType<typeof reviewChanges>[number];

/** The next step of a review, for its button. */
export function reviewStep(review: ProjectReview) {
  const { status } = reviewState(review);
  const draft = review.kind === 'draft';
  if (status === 'Needs decision' || status === 'Ready')
    return draft ? 'Review and commit' : 'Review and merge';
  return draft ? 'Open review' : 'Open pull request';
}

/** The name and value of a review in any list. */
export function reviewSummary(review: ProjectReview, changes: readonly ReviewChange[]) {
  const { outcome } = reviewState(review);
  if (review.kind === 'pull-request')
    return {
      name: review.title || `Pull request #${review.number}`,
      value: outcome ?? `${review.source_branch} into ${review.branch}`,
      quiet: !!outcome,
    };
  return {
    name: changes.length
      ? changePlaces(changes)
      : review.change
        ? 'Schema'
        : (operationHeading(review.operation) ?? 'Draft change'),
    value:
      outcome ??
      (changeValues(changes) || (review.change ? 'Schema updated' : 'Open to see the change')),
    quiet: !!outcome || !changes.length,
  };
}

export function reviewReference(review: ProjectReview) {
  const name = review.kind === 'draft' ? 'Review' : 'PR';
  return review.number ? `${name} #${review.number}` : name;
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
      Number(review.number),
      'overview'
    );
  return workspaceReviewHref(projectId, review.workspace_id ?? '', {
    repositoryPath,
    snapshotNumber: review.number ?? undefined,
    returnTo,
  });
}

/** Who made the change, given the names of people. */
export function reviewActor(
  review: Pick<ProjectReview, 'actor_id' | 'delegator_id'>,
  label: (id: string) => string
) {
  if (!review.actor_id) return undefined;
  if (review.actor_id === 'service:t3x-proposal-generator' && review.delegator_id)
    return `T3X for ${label(review.delegator_id)}`;
  return delegatedActorLabel(
    {
      id: review.actor_id,
      delegator: review.delegator_id ? { id: review.delegator_id } : undefined,
    },
    label
  );
}
