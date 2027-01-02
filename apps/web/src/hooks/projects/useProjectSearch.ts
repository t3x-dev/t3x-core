import { useMemo } from 'react';
import {
  commitEntries,
  reviewEntries,
  ruleEntries,
  type SearchEntry,
  stateEntries,
} from '@/domain/project/projectSearch';
import { getProjectIdHistoryPath } from '@/domain/project/repoPath';
import { bindingFields } from '@/domain/schemas/schemaReading';
import { useCommitByHash } from '@/hooks/commits/useCommitByHash';
import { useCommitsList } from '@/hooks/commits/useCommitsList';
import { useCommittedSchema } from '@/hooks/commits/useCommittedSchema';
import type { UseBranchesResult } from '@/hooks/shared/useBranches';
import { useQuery } from '@/hooks/shared/useQuery';
import { useProjectReviews } from './useProjectReviews';

/** More would make a person wait for a list that History already shows. */
export const SEARCHED_COMMITS = 100;

/** Everything in one project that a person can look for by name or by value, on one branch. */
export function useProjectSearch(
  projectId: string,
  repositoryPath: string,
  branch: string,
  branches: UseBranchesResult
) {
  const { loadCommit } = useCommitByHash();
  const { loadCommits } = useCommitsList();
  const { branchHeads, loading: finding, error: unknownBranch, refresh } = branches;
  const head = branchHeads?.[branch] ?? null;
  const historyHref = getProjectIdHistoryPath(projectId, { repositoryPath, branch });
  const commits = useQuery({
    queryKey: ['project-search', 'commits', projectId, branch],
    staleTime: 5_000,
    queryFn: (signal) => loadCommits(projectId, branch, SEARCHED_COMMITS, 0, signal),
  });
  const content = useQuery({
    queryKey: ['project-search', 'content', projectId, head],
    // A commit never changes.
    staleTime: Number.POSITIVE_INFINITY,
    enabled: !!head,
    queryFn: () => loadCommit(head!, projectId),
  });
  const schema = useCommittedSchema(projectId, head);
  const open = useProjectReviews(projectId, { state: 'open' });
  const done = useProjectReviews(projectId, { state: 'done' });

  const entries = useMemo<SearchEntry[]>(
    () => [
      ...(content.data && !content.data.contentUnavailable
        ? stateEntries(content.data.content, repositoryPath, branch)
        : []),
      ...(schema.snapshot?.status === 'bound' && schema.snapshot.definition
        ? ruleEntries(bindingFields(schema.snapshot).rows, repositoryPath, branch)
        : []),
      ...reviewEntries(
        [...(open.data?.reviews ?? []), ...(done.data?.reviews ?? [])],
        projectId,
        repositoryPath
      ),
      ...commitEntries(commits.data ?? [], historyHref),
    ],
    [
      content.data,
      schema.snapshot,
      open.data,
      done.data,
      commits.data,
      projectId,
      repositoryPath,
      branch,
      historyHref,
    ]
  );
  const failed = [
    (unknownBranch || content.error || content.data?.contentUnavailable) && 'files and values',
    schema.error && 'the schema',
    (open.error || done.error) && 'reviews',
    commits.error && 'commits',
  ].filter((name): name is string => !!name);
  return {
    entries,
    failed,
    loading:
      (finding && !head) ||
      commits.isLoading ||
      content.isLoading ||
      schema.loading ||
      open.isLoading ||
      done.isLoading,
    retry() {
      if (unknownBranch) void refresh();
      if (commits.error) commits.refetch();
      if (content.error) content.refetch();
      if (schema.error) schema.retry();
      if (open.error) open.refetch();
      if (done.error) done.refetch();
    },
  };
}
