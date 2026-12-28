import type { ProjectReviewState } from '@/domain/project/reviews';
import { prefetchQuery, useQuery } from '@/hooks/shared/useQuery';
import { fetchProjectReviews } from '@/queries/reviews';

const FRESH_MS = 5_000;
const key = (projectId: string, state: ProjectReviewState, cursor = '') => [
  'project-reviews',
  projectId,
  state,
  cursor,
];

export function prefetchProjectReviews(projectId: string) {
  prefetchQuery(
    key(projectId, 'open'),
    (signal) => fetchProjectReviews(projectId, 'open', undefined, signal),
    FRESH_MS
  );
}

export function useProjectReviews(projectId: string, state: ProjectReviewState, cursor?: string) {
  return useQuery({
    queryKey: key(projectId, state, cursor),
    staleTime: FRESH_MS,
    queryFn: (signal) => fetchProjectReviews(projectId, state, cursor, signal),
  });
}
