import type { WorkspaceCandidate } from '@/types/workspaces';

/** People have started changing this draft. The list only says so; a full workspace has the records. */
export function hasAuthoring(workspace?: WorkspaceCandidate | null): boolean {
  return Boolean(workspace?.hasAuthoring || workspace?.authoringLedger);
}

/** A draft that was only named. It does not have the schema of its branch yet. */
export function withoutSchema(workspace: WorkspaceCandidate, head: string | null): boolean {
  return (
    head !== null &&
    !hasAuthoring(workspace) &&
    !workspace.schemaBindings?.length &&
    !workspace.schemaActivity?.hasEditCandidate &&
    !workspace.schemaActivity?.hasPendingTask
  );
}
