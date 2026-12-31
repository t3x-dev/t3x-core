import { useCallback } from 'react';
import { hasAuthoring } from '@/domain/workspaces/selectors';
import { createBranch, listBranches } from '@/infrastructure/branches';
import { getSharedApiClient } from '@/infrastructure/sharedApiClient';
import { fetchProjectWorkspaces, saveWorkspaceDraft } from '@/queries/workspaces';
import type { WorkspaceCandidate } from '@/types/workspaces';

interface StartWorkspaceIterationOptions {
  candidate: WorkspaceCandidate;
  createBranchFrom?: string;
  parentCommitHash: string;
  targetBranch: string;
}

interface StartWorkspaceIterationResult {
  workspace: WorkspaceCandidate;
}

export function useWorkspaceFlow() {
  const refreshWorkspaces = useCallback(
    (projectId: string) => fetchProjectWorkspaces(projectId),
    []
  );
  const saveDraft = useCallback((candidate: WorkspaceCandidate) => {
    return saveWorkspaceDraft(candidate.projectId, candidate.id, candidate);
  }, []);

  /** A new draft starts with the content and the schema of its branch. */
  const startDraft = useCallback(async (draft: WorkspaceCandidate, head: string) => {
    if (draft.revision === undefined) return;
    await getSharedApiClient().workspaces.authoring.initialize(draft.projectId, draft.id, {
      request_id: crypto.randomUUID(),
      expected_workspace_revision: draft.revision,
      expected_ref_head: head,
    });
  }, []);

  const startNextIteration = useCallback(
    async ({
      candidate,
      createBranchFrom,
      parentCommitHash,
      targetBranch,
    }: StartWorkspaceIterationOptions): Promise<StartWorkspaceIterationResult> => {
      if (createBranchFrom) {
        await createBranch(
          candidate.projectId,
          targetBranch,
          createBranchFrom,
          undefined,
          parentCommitHash
        );
        const workspaceId = `workspace_branch:${encodeURIComponent(targetBranch)}`;
        const workspaces = await fetchProjectWorkspaces(candidate.projectId, targetBranch);
        const workspace = workspaces.find(
          (item) => item.id === workspaceId && item.targetBranch === targetBranch
        );
        if (!workspace)
          throw new Error(
            'The branch was created, but its inherited Workspace could not be loaded. Refresh before continuing.'
          );
        return { workspace };
      }
      const workspaceId =
        targetBranch === candidate.targetBranch ? candidate.id : `workspace_${crypto.randomUUID()}`;
      const nextWorkspace = buildNextWorkspaceIteration(
        candidate,
        workspaceId,
        parentCommitHash,
        targetBranch
      );

      const saved = await saveWorkspaceDraft(candidate.projectId, workspaceId, nextWorkspace);
      return { workspace: saved.workspace };
    },
    []
  );

  // Modern authoring commits already renew the private draft. Only an older,
  // completed workspace needs the same-branch continuation command.
  async function continueAtHead(candidate: WorkspaceCandidate, head: string, signal: AbortSignal) {
    const { projectId, targetBranch } = candidate;
    const workspaces = await fetchProjectWorkspaces(projectId, targetBranch, signal);
    signal.throwIfAborted();
    const original = workspaces.find(
      (row) =>
        row.id === candidate.id && row.projectId === projectId && row.targetBranch === targetBranch
    );
    if (
      !original ||
      original.status !== 'committed' ||
      original.revision === undefined ||
      hasAuthoring(original) ||
      original.revision !== candidate.revision ||
      original.lastCommitHash !== candidate.lastCommitHash ||
      workspaces.some(
        (row) =>
          row.projectId === projectId &&
          row.targetBranch === targetBranch &&
          row.status !== 'committed'
      )
    )
      throw new Error('Workspace changed. Reload to find the existing draft.');
    let offset = 0;
    for (;;) {
      const page = await listBranches(projectId, offset);
      signal.throwIfAborted();
      const found = page.branches.find((row) => row.name === targetBranch);
      if (
        found &&
        (!found.project_id || found.project_id === projectId) &&
        found.head_commit_hash === head
      )
        break;
      if (found || page.offset !== offset || !page.limit || page.branches.length !== page.limit)
        throw new Error('The branch has moved. Reload before continuing.');
      offset += page.branches.length;
    }
    const { workspace } = await startNextIteration({
      candidate: original,
      targetBranch,
      parentCommitHash: head,
    });
    if (
      workspace.projectId !== projectId ||
      workspace.id !== original.id ||
      workspace.targetBranch !== targetBranch ||
      workspace.status === 'committed' ||
      workspace.baseCommitHash !== head ||
      workspace.revision === undefined ||
      workspace.revision <= original.revision
    )
      throw new Error('Could not verify the next draft. Reload the workspace.');
    return workspace;
  }
  return { refreshWorkspaces, saveDraft, startDraft, startNextIteration, continueAtHead };
}

function buildNextWorkspaceIteration(
  candidate: WorkspaceCandidate,
  workspaceId: string,
  parentCommitHash: string,
  targetBranch: string
): WorkspaceCandidate {
  const { lastCommitHash: _lastCommitHash, revision: _revision, ...workspace } = candidate;

  return {
    ...workspace,
    id: workspaceId,
    ...(workspaceId === candidate.id && candidate.revision !== undefined
      ? { revision: candidate.revision }
      : {}),
    baseCommitHash: parentCommitHash,
    targetBranch,
    status: 'draft',
    updatedAt: new Date().toISOString(),
    sourceBundle: candidate.sourceBundle.filter((source) => source.type !== 'chat'),
    schemaCandidate: {
      summary: 'Collect new source evidence, then ask the Workspace assistant to propose changes.',
      fields: [],
    },
    schemaReview: {
      verdict: 'needs_review',
      summary: 'This iteration starts from the committed baseline and needs new evidence.',
      gaps: ['Propose changes for this iteration.'],
    },
    yopsDraft: {
      ...candidate.yopsDraft,
      operations: [],
    },
  };
}
