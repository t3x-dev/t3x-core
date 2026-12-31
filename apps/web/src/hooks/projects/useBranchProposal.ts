import { useQuery } from '@/hooks/shared/useQuery';
import { fetchProjectPullRequestComparisons } from '@/queries/projectPullRequests';

/** What a branch has that its base does not, and the pull request that already proposes it. */
export function useBranchProposal(
  projectId: string,
  branch: string | undefined,
  base: string,
  head: string
) {
  const { data } = useQuery({
    queryKey: ['branch-proposal', projectId, base, branch ?? '', head],
    staleTime: 0,
    queryFn: () => fetchProjectPullRequestComparisons(projectId, { base }),
    enabled: !!branch,
  });
  // A failed comparison only leaves out this hint. The new pull request says what is wrong.
  const found = data?.compare_branches.find(
    (item) => item.branch === branch && item.head_commit_id === head
  );
  if (!found?.ahead_by || (found.status !== 'ready' && found.status !== 'already_open'))
    return null;
  return { ahead: found.ahead_by, number: found.open_pull_request_number };
}
