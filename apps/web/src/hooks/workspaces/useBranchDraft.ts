import { useCallback, useMemo, useRef } from 'react';
import { getProjectWorkspaceStarterCandidate } from '@/data/workspaceCandidates';
import { branchDraft, withoutOthersDrafts } from '@/domain/workspaces/navigation';
import { hasAuthoring } from '@/domain/workspaces/selectors';
import { useSessionUserId } from '@/hooks/shared/useSession';
import type { WorkspaceCandidate } from '@/types/workspaces';
import { useComposeActivity } from './useComposeActivity';
import { useWorkspaceAuthoringBootstrap } from './useWorkspaceAuthoringBootstrap';
import { useWorkspaceFlow } from './useWorkspaceFlow';

/** Opens this person's draft on a branch, and makes one when there is none. */
export function useBranchDraft(input: {
  projectId: string;
  branch: string;
  head: string | null;
  workspaces: WorkspaceCandidate[];
}) {
  const userId = useSessionUserId();
  const { saveDraft, continueAtHead } = useWorkspaceFlow();
  // The draft found first stays, so that a refreshed list does not restart the work.
  const first = useRef(input);
  const { projectId, branch, head, workspaces } = first.current;
  const { workspace, prepare } = useMemo(() => {
    const starter = getProjectWorkspaceStarterCandidate(projectId, [], branch, head, userId);
    const { open, completed } = branchDraft(
      withoutOthersDrafts(workspaces, starter.id),
      starter,
      head
    );
    return {
      workspace: open ?? completed ?? starter,
      prepare: async (candidate: WorkspaceCandidate) => {
        if (candidate.revision === undefined) return (await saveDraft(candidate)).workspace;
        if (open || hasAuthoring(candidate) || !head) return candidate;
        return continueAtHead(candidate, head, new AbortController().signal);
      },
    };
    // Both commands only call the API.
    // biome-ignore lint/correctness/useExhaustiveDependencies: the inputs decide the draft
  }, [projectId, branch, head, workspaces, userId]);
  const saved = useRef<WorkspaceCandidate | null>(null);
  const ensureSaved = useCallback(async () => {
    saved.current ??= await prepare(workspace);
    return saved.current;
  }, [prepare, workspace]);
  const draft = useWorkspaceAuthoringBootstrap(workspace, ensureSaved, true);
  const activity = useComposeActivity(workspace, draft.active);
  return { workspace, draft, activity };
}
