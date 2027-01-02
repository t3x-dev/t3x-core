import {
  type SchemaPreparationInput,
  type SchemaPreparationPreview,
  T3xApiError,
  type WorkspaceAuthoringView,
  type WorkspaceTransitionReviewSnapshotEnvelope,
} from '@t3x-dev/api-client';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  changeDecisionBlockers,
  onlyMissingContent,
  workspaceCommitBlocker,
  workspaceDecisionView,
} from '@/domain/workspaces/changeDecision';
import { reviewTitle } from '@/domain/workspaces/reviewTitle';
import { dispatchCommitCreated } from '@/hooks/commits/commitEvents';
import { getSharedApiClient } from '@/infrastructure/sharedApiClient';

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

const NOT_SAVED = 'These changes cannot be saved here.';

function blocker(data: WorkspaceTransitionReviewSnapshotEnvelope | undefined): SaveProblem {
  const view = workspaceDecisionView(data ?? null);
  if (!data || !view) return { message: NOT_SAVED, review: true };
  const waiting = workspaceCommitBlocker(data.schema_review, view);
  if (waiting) return { message: waiting, review: true };
  const [first] = changeDecisionBlockers(view);
  const missing = first?.code === 'VALIDATION_FAILED' && onlyMissingContent(view);
  return {
    message: missing ? 'The schema asks for more than there is' : (first?.title ?? NOT_SAVED),
    missing,
    review: true,
    pullRequest:
      first?.code === 'PULL_REQUEST_REQUIRED' || first?.code === 'SELF_APPROVAL_FORBIDDEN',
  };
}

/** The server said no. Any other failure leaves open whether the commit was made. */
const refused = (cause: unknown) =>
  cause instanceof T3xApiError && cause.status >= 400 && cause.status < 500 && cause.status !== 408;

/**
 * Checks one draft and commits all of it, with one request. The server takes the same steps as the
 * review does. A Schema edit that is not in the draft yet keeps waiting, unless it comes along.
 */
export function useSaveDraft({
  projectId,
  workspaceId,
  onSaved,
}: {
  projectId: string;
  workspaceId: string;
  /** Saving lasts until the page shows the new commit. */
  onSaved: (commit: string) => unknown;
}) {
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<SaveProblem>();
  const request = useRef<{ subject: string; id: string }>(undefined);
  const scope = `${projectId} ${workspaceId}`;
  /** The draft on the page. An answer for another one is not shown. */
  const shown = useRef<string>(undefined);
  useEffect(() => {
    shown.current = scope;
    return () => {
      shown.current = undefined;
    };
  }, [scope]);
  const latest = useRef(onSaved);
  latest.current = onSaved;

  const save = useCallback(
    async (
      view: WorkspaceAuthoringView,
      title: string,
      /** The schema on the page, which goes into the draft first. */
      schema?: SchemaPreparationInput
    ): Promise<SchemaPreparationPreview | undefined> => {
      const current = () => shown.current === scope;
      setProblem(undefined);
      setSaving(true);
      try {
        const reason = title.trim() || reviewTitle(view);
        const { workspaceRevision, compositionRevision, basis } = view;
        const input = {
          expected_workspace_revision: workspaceRevision,
          expected_revision: compositionRevision,
          expected_ref_head: basis.refHead,
          reason,
          ...(schema ? { schema } : {}),
        };
        const subject = JSON.stringify([workspaceId, input]);
        // Asking again for the same draft and title finds the same commit.
        if (request.current?.subject !== subject)
          request.current = { subject, id: crypto.randomUUID() };
        const answer = await getSharedApiClient().workspaces.authoring.commit(
          projectId,
          workspaceId,
          { request_id: request.current.id, ...input }
        );
        // The commit is there, even when the page has moved on.
        if (answer.commit)
          dispatchCommitCreated({ projectId, hash: answer.commit, branch: basis.refName });
        if (!current()) return;
        if (answer.commit) await latest.current(answer.commit);
        else if (answer.preparation) return answer.preparation;
        else setProblem(blocker(answer.review));
      } catch (cause) {
        if (!current()) return;
        setProblem(
          refused(cause)
            ? { message: (cause as Error).message }
            : {
                message: 'It is not certain that your changes were saved.',
                retry: () => void save(view, title, schema),
              }
        );
      } finally {
        if (current()) setSaving(false);
      }
    },
    [projectId, workspaceId, scope]
  );
  /** A changed draft is a new question. An answer that got lost is still open. */
  const reset = useCallback(
    () => setProblem((current) => (current?.retry ? current : undefined)),
    []
  );
  return { save, reset, saving, problem };
}
