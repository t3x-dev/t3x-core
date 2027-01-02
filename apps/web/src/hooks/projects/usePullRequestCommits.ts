import { useQuery } from '@/hooks/shared/useQuery';
import { fetchPullRequestCommits } from '@/queries/pullRequestCommits';

/** `version` names both branch heads, so a new commit on either reads the list again. */
export function usePullRequestCommits(projectId: string, number: number, version: string) {
  return useQuery({
    queryKey: ['pull-request-commits', projectId, number, version],
    staleTime: 30_000,
    queryFn: (signal) => fetchPullRequestCommits(projectId, number, signal),
  });
}
