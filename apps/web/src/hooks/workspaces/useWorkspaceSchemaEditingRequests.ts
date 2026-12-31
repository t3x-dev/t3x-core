import { useMemo } from 'react';
import { readWorkspaceSchemaEditing } from '@/infrastructure/workspaceSchemaEditing';

export type { WorkspaceSchemaEditing } from '@/infrastructure/workspaceSchemaEditing';

export function useWorkspaceSchemaEditingRequests(projectId: string, workspaceId: string) {
  return useMemo(
    () => ({ read: () => readWorkspaceSchemaEditing(projectId, workspaceId) }),
    [projectId, workspaceId]
  );
}
