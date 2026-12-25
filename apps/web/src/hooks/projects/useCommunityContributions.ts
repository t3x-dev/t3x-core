import { contributionLimit, recentContributions } from '@/domain/project/community';
import { useQuery } from '@/hooks/shared/useQuery';
import { listCommits } from '@/infrastructure/commits';
import { listProjectPullRequests } from '@/infrastructure/pullRequests';

export function useCommunityContributions(projectId: string, pathname: string, enabled: boolean) {
  const prs = useQuery({
    queryKey: ['community', projectId, 'prs', contributionLimit],
    queryFn: async (signal) =>
      (
        await listProjectPullRequests(projectId, {
          status: 'all',
          limit: contributionLimit,
          signal,
        })
      ).pull_requests,
    staleTime: 0,
    enabled,
  });
  const commits = useQuery({
    queryKey: ['community', projectId, 'commits', contributionLimit],
    queryFn: (signal) => listCommits(projectId, undefined, contributionLimit, 0, signal, 'summary'),
    staleTime: 0,
    enabled,
  });
  return {
    loading: prs.isLoading || commits.isLoading,
    failed: [...(prs.error ? ['pull requests'] : []), ...(commits.error ? ['commits'] : [])],
    records: recentContributions(
      projectId,
      pathname,
      prs.error ? [] : (prs.data ?? []),
      commits.error ? [] : (commits.data ?? [])
    ),
  };
}
