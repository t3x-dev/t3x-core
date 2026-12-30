import { useQuery } from '@/hooks/shared/useQuery';
import { getSharedApiClient } from '@/infrastructure/sharedApiClient';
import type { WorkspaceCandidate } from '@/types/workspaces';

/** Reads what a draft changes, without the list of steps that led there. */
export function useStateDraft(draft: WorkspaceCandidate | undefined) {
  return useQuery({
    queryKey: ['state-draft', draft?.projectId, draft?.id, String(draft?.revision)],
    queryFn: () =>
      getSharedApiClient().workspaces.authoring.read(draft!.projectId, draft!.id, { limit: 1 }),
    enabled: draft !== undefined,
    staleTime: 0,
  }).data;
}
