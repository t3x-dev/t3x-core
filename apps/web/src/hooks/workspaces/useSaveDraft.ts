import type { WorkspaceAuthoringView } from '@t3x-dev/api-client';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  changeDecisionBlockers,
  onlyMissingContent,
  workspaceCommitBlocker,
  workspaceDecisionView,
} from '@/domain/workspaces/changeDecision';
import { reviewTitle } from '@/domain/workspaces/reviewTitle';
import { getSharedApiClient } from '@/infrastructure/sharedApiClient';
import {
  useWorkspaceReviewSnapshot,
  type WorkspaceReviewSnapshotState,
} from './useWorkspaceReviewSnapshot';

export interface SaveProblem {
  message: string;
  /** Whether the review says more about it. */
  review?: boolean;
  /** This branch takes changes only through a pull request. */
  pullRequest?: boolean;
  /** Nothing is wrong, but the schema asks for more than there is. */
  missing?: boolean;
  /** The answer got lost, so asking again looks for the first commit before it makes one. */
  retry?: () => void;
}

/** The answer to a decision can come with a newer record of the same review. */
const committed = ({ data, laterResult }: WorkspaceReviewSnapshotState) =>
  [data, laterResult]
    .map(
      (result) => result?.recorded_outcome?.commit_digest ?? result?.snapshot.objects.commit?.digest
    )
    .find(Boolean);

function blocker({ data }: WorkspaceReviewSnapshotState): SaveProblem | undefined {
  const view = workspaceDecisionView(data);
  if (!data || !view) return { message: 'These changes cannot be saved here.', review: true };
  const waiting = workspaceCommitBlocker(data.schema_review, view);
  if (waiting) return { message: waiting, review: true };
  if (view.capabilities.accept.disposition === 'allowed') return;
  const [first] = changeDecisionBlockers(view);
  const missing = first?.code === 'VALIDATION_FAILED' && onlyMissingContent(view);
  return {
    message: missing
      ? 'The schema asks for more than there is'
      : (first?.title ?? 'These changes cannot be saved here.'),
    missing,
    review: true,
    pullRequest:
      first?.code === 'PULL_REQUEST_REQUIRED' || first?.code === 'SELF_APPROVAL_FORBIDDEN',
  };
}

/**
 * Checks one draft and commits all of it, in the same way as the review does. A Schema edit that
 * is not in the draft yet keeps waiting.
 */
export function useSaveDraft({
  projectId,
  workspaceId,
  onSaved,
}: {
  projectId: string;
  workspaceId: string;
  onSaved: (commit: string) => void;
}) {
  const [checking, setChecking] = useState(false);
  const [snapshotId, setSnapshotId] = useState<string>();
  const [problem, setProblem] = useState<SaveProblem>();
  const request = useRef<{ subject: string; id: string }>(undefined);
  const save = useCallback(
    async (view: WorkspaceAuthoringView, title: string) => {
      setProblem(undefined);
      setSnapshotId(undefined);
      setChecking(true);
      try {
        const reason = title.trim() || reviewTitle(view);
        const api = getSharedApiClient().workspaces;
        const { workspaceRevision, compositionRevision, basis } = view;
        const subject = JSON.stringify([
          workspaceId,
          workspaceRevision,
          compositionRevision,
          basis.refHead,
          reason,
        ]);
        // Asking again for the same draft and title finds the same review.
        if (request.current?.subject !== subject)
          request.current = { subject, id: crypto.randomUUID() };
        const prepared = await api.authoring.prepareReview(projectId, workspaceId, {
          request_id: request.current.id,
          expected_workspace_revision: workspaceRevision,
          expected_revision: compositionRevision,
          expected_ref_head: basis.refHead,
          reason,
        });
        const latest = await api.getLatestReviewSnapshot(projectId, workspaceId, {
          transition_id: prepared.view.transition_id,
        });
        setSnapshotId(latest.snapshot_id);
      } catch (cause) {
        setProblem({
          message:
            cause instanceof Error ? cause.message : 'Your changes are not saved. Try again.',
        });
      } finally {
        setChecking(false);
      }
    },
    [projectId, workspaceId]
  );
  const fail = useCallback((found: SaveProblem) => {
    setProblem(found);
    if (!found.retry) setSnapshotId(undefined);
  }, []);
  /** A changed draft is a new question. An answer that got lost is still open. */
  const reset = useCallback(
    () => setProblem((current) => (current?.retry ? current : undefined)),
    []
  );
  return {
    save,
    reset,
    saving: checking || (snapshotId !== undefined && !problem),
    problem,
    /** What the commit needs while it is made. */
    commit:
      snapshotId === undefined
        ? undefined
        : { projectId, workspaceId, snapshotId, onSaved, onProblem: fail },
  };
}

/** Commits one checked draft, exactly once. */
export function useCommitOnce({
  projectId,
  workspaceId,
  snapshotId,
  onSaved,
  onProblem,
}: NonNullable<ReturnType<typeof useSaveDraft>['commit']>) {
  const { state, decide, retryDecision } = useWorkspaceReviewSnapshot(
    projectId,
    workspaceId,
    snapshotId
  );
  const sent = useRef(false);
  const [answered, setAnswered] = useState(false);
  const saved = useRef(false);
  const commit = committed(state);
  useEffect(() => {
    if (saved.current || state.loading || state.deciding) return;
    if (commit) {
      saved.current = true;
      return onSaved(commit);
    }
    if (state.error)
      return onProblem(
        state.recovery && retryDecision
          ? {
              message: 'It is not certain that your changes were saved.',
              retry: () => void retryDecision(),
            }
          : { message: state.error, review: true }
      );
    if (answered) return onProblem({ message: 'Your changes are not saved yet.', review: true });
    if (sent.current || !state.data) return;
    const problem = blocker(state);
    if (problem) return onProblem(problem);
    sent.current = true;
    void decide('accepted').then(() => setAnswered(true));
  }, [state, commit, answered, decide, retryDecision, onSaved, onProblem]);
}
