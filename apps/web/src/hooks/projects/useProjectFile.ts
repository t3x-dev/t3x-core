import { useQuery } from '@/hooks/shared/useQuery';
import { getProjectFile } from '@/queries/projectFiles';

export function useProjectFile(projectId: string, path: string, commit: string) {
  return useQuery({
    queryKey: ['project-file', projectId, path, commit],
    queryFn: () => getProjectFile(projectId, path, commit),
    staleTime: 0,
  });
}
