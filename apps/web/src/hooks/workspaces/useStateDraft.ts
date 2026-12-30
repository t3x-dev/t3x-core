import { useQuery } from '@/hooks/shared/useQuery';
import { getSharedApiClient } from '@/infrastructure/sharedApiClient';
import type { WorkspaceCandidate } from '@/types/workspaces';

/** Reads what a draft changes, without the list of steps that led there. */
export function useStateDraft({ projectId, id, revision }: WorkspaceCandidate) {
  return useQuery({
    queryKey: ['state-draft', projectId, id, String(revision)],
    queryFn: () => getSharedApiClient().workspaces.authoring.read(projectId, id, { limit: 1 }),
    staleTime: 0,
  }).data;
}
