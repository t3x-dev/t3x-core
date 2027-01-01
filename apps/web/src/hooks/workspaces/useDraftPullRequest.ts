import type { WorkspaceAuthoringView } from '@t3x-dev/api-client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { announceReviewsChanged } from '@/hooks/projects/useProjectReviews';
import { listBranches } from '@/infrastructure/branches';
import { getSharedApiClient } from '@/infrastructure/sharedApiClient';
import {
  fetchProjectPullRequestComparisons,
  openProjectPullRequest,
} from '@/queries/projectPullRequests';
import { useSaveDraft } from './useSaveDraft';

interface Request {
  view: WorkspaceAuthoringView;
  title: string;
  /** The branch that the draft goes to. Without it, the draft stays on its own branch. */
  branch?: string;
}

interface Place {
  branch: string;
  workspaceId: string;
}

const text = (cause: unknown) =>
  cause instanceof Error ? cause.message : 'The pull request was not created. Try again.';

/**
 * One press takes the draft to a new branch, commits it there and opens the pull request.
 * After a failure, the same press goes on from the step that failed.
 */
export function useDraftPullRequest({
  projectId,
  workspaceId,
  into,
  onMoved,
  onOpened,
}: {
  projectId: string;
  workspaceId: string;
  into: string;
  onMoved: () => void;
  onOpened: (number: number) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  /** Where the changes are once they left this draft. */
  const [place, setPlace] = useState<Place>();
  const [title, setTitle] = useState('');
  const committed = useRef<string>(undefined);
  const request = useRef<{ subject: string; id: string }>(undefined);
  const fail = useCallback((cause: unknown) => {
    setBusy(false);
    setError(text(cause));
  }, []);
  const open = useCallback(
    async (commit: string) => {
      committed.current = commit;
      if (!place) return;
      try {
        const { compare_branches: branches } = await fetchProjectPullRequestComparisons(projectId, {
          base: into,
        });
        const found = branches.find((item) => item.branch === place.branch);
        if (!found?.base_commit_id)
          throw new Error(`${place.branch} cannot be compared with ${into}.`);
        const number =
          found.open_pull_request_number ??
          (
            await openProjectPullRequest(projectId, {
              title,
              description: '',
              source_branch: place.branch,
              target_branch: into,
              expected_source_commit_id: found.head_commit_id,
              expected_target_commit_id: found.base_commit_id,
            })
          ).number;
        announceReviewsChanged(projectId);
        onOpened(number);
      } catch (cause) {
        fail(cause);
      }
    },
    [projectId, into, place, title, onOpened, fail]
  );
  const { save, commit, problem } = useSaveDraft({
    projectId,
    workspaceId: place?.workspaceId ?? workspaceId,
    onSaved: (hash) => void open(hash),
  });
  // The commit runs in the draft on the new branch, so it waits until that draft is known.
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    if (!waiting || !place) return;
    setWaiting(false);
    void getSharedApiClient()
      .workspaces.authoring.read(projectId, place.workspaceId)
      .then((view) => {
        const { refHead } = view.basis;
        const changed = view.hasChanges ?? view.netDiff.length > 0;
        // A lost answer may still have made the commit. Then only the pull request is missing.
        return changed || !refHead ? save(view, title) : open(refHead);
      })
      .catch(fail);
  }, [waiting, place, projectId, save, open, title, fail]);
  useEffect(() => {
    if (problem) fail(new Error(problem.message));
  }, [problem, fail]);

  async function start({ view, title: name, branch }: Request) {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    if (committed.current) return void open(committed.current);
    if (place) return setWaiting(true);
    setTitle(name);
    try {
      let next: Place = { branch: view.basis.refName, workspaceId };
      if (branch) {
        const { workspaceRevision, compositionRevision, basis } = view;
        const subject = JSON.stringify([workspaceId, workspaceRevision, basis.refHead, branch]);
        // Asking again for the same draft and branch finds the first answer.
        if (request.current?.subject !== subject)
          request.current = { subject, id: crypto.randomUUID() };
        next = await getSharedApiClient().workspaces.authoring.moveToBranch(
          projectId,
          workspaceId,
          {
            request_id: request.current.id,
            name: branch,
            expected_workspace_revision: workspaceRevision,
            expected_revision: compositionRevision,
            expected_ref_head: basis.refHead,
          }
        );
        onMoved();
      }
      setPlace({ branch: next.branch, workspaceId: next.workspaceId });
      setWaiting(true);
    } catch (cause) {
      fail(cause);
    }
  }
  return {
    /** The names that a new branch cannot have. */
    branches: async () => (await listBranches(projectId)).branches.map(({ name }) => name),
    start,
    busy,
    error,
    /** Set once the draft here is empty because its changes are on the new branch. */
    moved: place && place.workspaceId !== workspaceId ? place.branch : undefined,
    commit,
    retry: problem?.retry,
  };
}
