import { invalidateQueries, useQuery } from '@/hooks/shared/useQuery';
import {
  commentOnPublicPullRequest,
  fetchPublicPullRequest,
  fetchPublicPullRequests,
} from '@/queries/publicPullRequests';

const KEY = 'public-pull-requests';

export function usePublicPullRequests(projectId: string, state: 'open' | 'done', before?: string) {
  return useQuery({
    queryKey: [KEY, projectId, state, before ?? ''],
    staleTime: 5_000,
    queryFn: (signal) => fetchPublicPullRequests(projectId, { state, before }, signal),
  });
}

export function usePublicPullRequest(projectId: string, number: string, signedIn: boolean) {
  const read = useQuery({
    queryKey: [KEY, projectId, 'number', number, signedIn],
    staleTime: 0,
    queryFn: (signal) => fetchPublicPullRequest(projectId, number, signedIn, signal),
  });
  return {
    ...read,
    comment: async (body: string) => {
      await commentOnPublicPullRequest(projectId, number, body);
      invalidateQueries(KEY);
      read.refetch();
    },
  };
}
