import type { WorkspaceCandidate } from '@/types/workspaces';

export function selectWorkspaceCandidate(
  candidates: WorkspaceCandidate[],
  selectedWorkspaceId: string | null
): WorkspaceCandidate | null {
  return (
    candidates.find((candidate) => candidate.id === selectedWorkspaceId) ?? candidates.at(0) ?? null
  );
}

/** People have started changing this draft. The list only says so; a full workspace has the records. */
export function hasAuthoring(workspace?: WorkspaceCandidate | null): boolean {
  return Boolean(workspace?.hasAuthoring || workspace?.authoringLedger);
}
