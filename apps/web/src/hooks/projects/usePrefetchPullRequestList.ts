import { useLayoutEffect } from 'react';
import { prefetchQuery } from '@/hooks/shared/useQuery';
import { fetchProjectPullRequests } from '@/queries/projectPullRequests';

export const PR_LIST_FRESH_MS = 10_000;

export function pullRequestListKey(
  projectId: string,
  mode = 'open',
  status = 'all',
  query = '',
  before?: number,
  version = 0
) {
  return [`project-pull-request-pages:${projectId}`, mode, status, query, before, version];
}

export function prefetchPullRequestList(projectId: string) {
  return prefetchQuery(
    pullRequestListKey(projectId),
    (signal) => fetchProjectPullRequests(projectId, { limit: 20, status: 'active', signal }),
    PR_LIST_FRESH_MS
  );
}

export function usePrefetchPullRequestList(projectId: string | null) {
  useLayoutEffect(() => (projectId ? prefetchPullRequestList(projectId) : undefined), [projectId]);
}
