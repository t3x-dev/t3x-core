import { useEffect } from 'react';
import type { ProjectReviewNeed, ProjectReviewState } from '@/domain/project/reviews';
import { COMMIT_CREATED_EVENT, isCommitCreatedForProject } from '@/hooks/commits/commitEvents';
import { invalidateQueries, prefetchQuery, useQuery } from '@/hooks/shared/useQuery';
import { fetchProjectReviews } from '@/queries/reviews';

const FRESH_MS = 5_000;
const REVIEWS_CHANGED_EVENT = 't3x:reviews-changed';
const key = (
  projectId: string,
  state: ProjectReviewState,
  cursor = '',
  need: ProjectReviewNeed | '' = ''
) => ['project-reviews', projectId, state, cursor, need];

/** Something now waits for a decision, or no longer does. A new commit says so by itself. */
export function announceReviewsChanged(projectId: string) {
  window.dispatchEvent(new CustomEvent(REVIEWS_CHANGED_EVENT, { detail: projectId }));
}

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

/** How many reviews wait for someone: a decision, or the last step after one. It shares its answer with the open list. */
export function useWaitingReviewCount(projectId?: string) {
  const { data, refetch } = useQuery({
    queryKey: key(projectId ?? '', 'open'),
    staleTime: FRESH_MS,
    queryFn: (signal) => fetchProjectReviews(projectId!, 'open', undefined, signal),
    enabled: !!projectId,
  });
  useEffect(() => {
    if (!projectId) return;
    const update = (event: Event) => {
      const { detail } = event as CustomEvent<unknown>;
      if (detail !== projectId && !isCommitCreatedForProject(detail, projectId)) return;
      invalidateQueries('project-reviews');
      refetch();
    };
    const events = [COMMIT_CREATED_EVENT, REVIEWS_CHANGED_EVENT];
    for (const name of events) window.addEventListener(name, update);
    return () => {
      for (const name of events) window.removeEventListener(name, update);
    };
  }, [projectId, refetch]);
  return projectId && data ? data.counts.needs_decision + data.counts.ready : undefined;
}
