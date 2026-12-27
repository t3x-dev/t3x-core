import type { WorkspaceTransitionReviewSnapshotEnvelope } from '@t3x-dev/api-client';
import { type CheckRecord, object, textValue } from '@/domain/project/checks';

const exactReview = /^rvs_[0-9a-f]{32}$/;

/** History is keyed by Commit. A unique result is always distinct from the original review. */
export function commitReviewTarget(record: CheckRecord, hash: string) {
  const p = record.payload;
  const result = textValue(p.snapshot_id);
  const workspace = textValue(p.workspace_id);
  const snapshot = object(p.snapshot);
  if (
    record.kind !== 'review' ||
    record.id !== 'review:' + result ||
    !exactReview.test(result) ||
    !workspace ||
    !textValue(p.transition_id) ||
    (object(object(snapshot.objects).commit).digest ?? object(p.recorded_outcome).commit_digest) !==
      hash
  )
    return null;
  // Without a result snapshot, the matching record is the review people decided on.
  const decidedDirectly = !object(object(snapshot.objects).commit).digest;
  const source = object(p.original_review);
  const id = textValue(source.snapshot_id);
  const original = exactReview.test(id) && id !== result;
  const number = original ? textValue(source.number) : record.address?.replace(/^review-/, '');
  return {
    original: original || decidedDirectly,
    workspace,
    snapshotId: original ? id : result,
    snapshotNumber: number && /^[1-9][0-9]{0,17}$/.test(number) ? number : undefined,
    branch: textValue(object(object(snapshot.review).precondition).refName) || undefined,
  };
}

/** A Run can expose a repository-readable fixed record without granting access to its Workspace.
 * Only accept the exact archived projection. Never copy permissions or Draft documents from Run. */
export function sharedReviewRecord(
  record: CheckRecord,
  projectId: string,
  workspaceId: string,
  id: string
): WorkspaceTransitionReviewSnapshotEnvelope {
  const p = record.payload;
  const snapshot = object(p.snapshot);
  const projection = object(p.change_projection);
  const source = object(projection.source);
  const transition = object(snapshot.transition);
  const checks = object(transition.checks);
  if (
    record.kind !== 'review' ||
    record.id !== 'review:' + id ||
    p.project_id !== projectId ||
    p.workspace_id !== workspaceId ||
    p.snapshot_id !== id ||
    !textValue(p.snapshot_digest) ||
    !textValue(p.review_digest) ||
    !textValue(p.transition_id) ||
    snapshot.schema !== 't3x.application/review-snapshot/v1' ||
    snapshot.version !== 1 ||
    snapshot.snapshotId !== id ||
    snapshot.snapshotDigest !== p.snapshot_digest ||
    snapshot.projectId !== projectId ||
    snapshot.workspaceId !== workspaceId ||
    snapshot.transitionId !== p.transition_id ||
    object(snapshot.review).digest !== p.review_digest ||
    projection.projectId !== projectId ||
    projection.workspaceId !== workspaceId ||
    projection.transitionId !== p.transition_id ||
    source.kind !== 'review_snapshot' ||
    source.snapshotId !== id ||
    source.snapshotDigest !== p.snapshot_digest ||
    transition.mode !== 'transition' ||
    !Array.isArray(object(transition.change).operations) ||
    !transition.decision ||
    !transition.history ||
    !object(transition.claims).intent ||
    !object(transition.claims).rationale ||
    !['accept', 'reject', 'override'].every((key) =>
      Array.isArray(object(object(transition.capabilities)[key]).reasons)
    ) ||
    !object(snapshot.review).precondition ||
    !snapshot.objects ||
    !['replay', 'runner', 'validation'].every(
      (key) =>
        Array.isArray(object(checks[key]).runs) && Array.isArray(object(checks[key]).outcomes)
    )
  )
    throw new Error('Fixed Review evidence is unavailable for this address.');
  return {
    address_number: /^review-([1-9][0-9]*)$/.exec(record.address ?? '')?.[1],
    project_id: projectId,
    workspace_id: workspaceId,
    snapshot_id: id,
    snapshot_digest: textValue(p.snapshot_digest),
    review_digest: textValue(p.review_digest),
    transition_id: textValue(p.transition_id),
    created_at: record.created_at,
    supersedes_snapshot_id: textValue(p.supersedes_snapshot_id) || null,
    supersedes_snapshot_digest: textValue(p.supersedes_snapshot_digest) || null,
    recorded_outcome:
      p.recorded_outcome as WorkspaceTransitionReviewSnapshotEnvelope['recorded_outcome'],
    snapshot: p.snapshot as WorkspaceTransitionReviewSnapshotEnvelope['snapshot'],
    change_projection:
      p.change_projection as WorkspaceTransitionReviewSnapshotEnvelope['change_projection'],
  };
}
