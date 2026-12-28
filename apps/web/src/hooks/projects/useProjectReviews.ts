import type { ProjectReviewNeed, ProjectReviewState } from '@/domain/project/reviews';
import { prefetchQuery, useQuery } from '@/hooks/shared/useQuery';
import { fetchProjectReviews } from '@/queries/reviews';

const FRESH_MS = 5_000;
const key = (
  projectId: string,
  state: ProjectReviewState,
  cursor = '',
  need: ProjectReviewNeed | '' = ''
) => ['project-reviews', projectId, state, cursor, need];

export function prefetchProjectReviews(projectId: string) {
  prefetchQuery(
    key(projectId, 'open'),
    (signal) => fetchProjectReviews(projectId, 'open', undefined, signal),
    FRESH_MS
  );
}

export function useProjectReviews(
  projectId: string,
  state: ProjectReviewState,
  cursor?: string,
  need?: ProjectReviewNeed
) {
  return useQuery({
    queryKey: key(projectId, state, cursor, need),
    staleTime: FRESH_MS,
    queryFn: (signal) => fetchProjectReviews(projectId, state, cursor, signal, need),
  });
}
