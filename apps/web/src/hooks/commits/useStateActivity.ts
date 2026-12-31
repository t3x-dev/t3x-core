import { useQuery } from '@/hooks/shared/useQuery';
import { listCommits } from '@/infrastructure/commits';

/** One page of commits is enough for a count. */
export const COMMITS_READ = 100;

/** How many commits the branch has, up to one page. */
export function useCommitCount(projectId: string, branch: string | undefined, enabled: boolean) {
  const { data } = useQuery({
    queryKey: ['state-activity', projectId, branch],
    queryFn: (signal) => listCommits(projectId, branch, COMMITS_READ, 0, signal, 'summary'),
    enabled,
  });
  return data?.length;
}
