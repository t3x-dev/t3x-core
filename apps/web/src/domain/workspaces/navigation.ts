import type { WorkspaceCandidate } from '@/types/workspaces';

export function branchWorkspaceId(branch: string, ownerId?: string | null) {
  return `workspace_branch:${encodeURIComponent(branch)}${ownerId ? `:human:${encodeURIComponent(ownerId)}` : ''}`;
}

/** The branch of a branch draft. A named draft has none in its id. */
export function branchOfDraft(id: string | null | undefined) {
  const [, branch] = /^workspace_branch:([^:]+)(?::human:|$)/.exec(id ?? '') ?? [];
  try {
    return branch && decodeURIComponent(branch);
  } catch {
    // The id comes from the address, which a person can type.
    return undefined;
  }
}

/** Leaves out the private drafts of other people. */
export const withoutOthersDrafts = (workspaces: WorkspaceCandidate[], ownId: string) =>
  workspaces.filter(({ id }) => id === ownId || !/^workspace_branch:.*:human:/.test(id));

/** The draft a person works in on a branch, or the finished one that comes before a new draft. */
export function branchDraft(
  workspaces: WorkspaceCandidate[],
  starter: WorkspaceCandidate,
  headCommitHash: string | null
) {
  const branch = starter.targetBranch;
  const candidates = workspaces.filter(
    (item) => item.projectId === starter.projectId && item.targetBranch === branch
  );
  const active = candidates.filter((item) => item.status !== 'committed');
  return {
    open:
      active.find((item) => item.id === starter.id) ??
      selectWorkspaceForBranch(active, branch, headCommitHash),
    completed:
      selectWorkspaceForBranch(candidates, branch, headCommitHash) ??
      candidates.find((row) => row.id === starter.id) ??
      candidates.find((row) => row.lastCommitHash && row.revision !== undefined) ??
      candidates[0],
  };
}

/**
 * Resolve the current working state of a branch. Persisted candidates should
 * be checked before preview fixtures.
 */
export function selectWorkspaceForBranch(
  candidates: WorkspaceCandidate[],
  branch: string,
  headCommitHash: string | null
): WorkspaceCandidate | null {
  const branchCandidates = candidates.filter((candidate) => candidate.targetBranch === branch);
  const openWorkspace = branchCandidates.find(
    (candidate) =>
      candidate.status === 'draft' ||
      candidate.status === 'ready_for_yops' ||
      candidate.status === 'schema_review'
  );
  if (openWorkspace) return openWorkspace;
  if (!headCommitHash) return null;

  return (
    branchCandidates.find(
      (candidate) => candidate.status === 'committed' && candidate.lastCommitHash === headCommitHash
    ) ?? null
  );
}
