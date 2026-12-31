import type { WorkspaceCandidate } from '@/types/workspaces';

/** People have started changing this draft. The list only says so; a full workspace has the records. */
export function hasAuthoring(workspace?: WorkspaceCandidate | null): boolean {
  return Boolean(workspace?.hasAuthoring || workspace?.authoringLedger);
}
