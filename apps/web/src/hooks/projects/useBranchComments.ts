import { useQuery } from '@/hooks/shared/useQuery';
import { fetchBranchComments } from '@/queries/projectPullRequests';

/** What people still wait for on the open pull request of a branch. */
export function useBranchComments(projectId: string, branch: string) {
  const { data } = useQuery({
    queryKey: ['branch-comments', projectId, branch],
    staleTime: 5_000,
    queryFn: () => fetchBranchComments(projectId, branch),
  });
  return data?.comments ?? [];
}
