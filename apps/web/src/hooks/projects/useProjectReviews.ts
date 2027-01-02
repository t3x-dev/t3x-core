import { useEffect } from 'react';
import type { ProjectReviewFilter } from '@/domain/project/reviews';
import { COMMIT_CREATED_EVENT, isCommitCreatedForProject } from '@/hooks/commits/commitEvents';
import { invalidateQueries, prefetchQuery, useQuery } from '@/hooks/shared/useQuery';
import { fetchProjectReviews } from '@/queries/reviews';

const FRESH_MS = 5_000;
/** Pointing at Reviews reads the list, so a visit right after it does not read twice. An older
 * answer could miss what someone else opened just now, and would stay until the next visit. */
const VISIT_FRESH_MS = 1_000;
const REVIEWS_CHANGED_EVENT = 't3x:reviews-changed';
const OPEN: ProjectReviewFilter = { state: 'open' };
const key = (projectId: string, { state, cursor, need, kind, q }: ProjectReviewFilter) => [
  'project-reviews',
  projectId,
  state,
  cursor ?? '',
  need ?? '',
  kind ?? '',
  q ?? '',
];

/** Something now waits for a decision, or no longer does. A new commit says so by itself. */
export function announceReviewsChanged(projectId: string) {
  window.dispatchEvent(new CustomEvent(REVIEWS_CHANGED_EVENT, { detail: projectId }));
}

export function prefetchProjectReviews(projectId: string) {
  prefetchQuery(
    key(projectId, OPEN),
    (signal) => fetchProjectReviews(projectId, OPEN, signal),
    FRESH_MS
  );
}

export function useProjectReviews(projectId: string, filter: ProjectReviewFilter) {
  return useQuery({
    queryKey: key(projectId, filter),
    staleTime: VISIT_FRESH_MS,
    queryFn: (signal) => fetchProjectReviews(projectId, filter, signal),
  });
}

/** How many reviews wait for someone: a decision, or the last step after one. It shares its answer with the open list. */
export function useWaitingReviewCount(projectId?: string) {
  const { data, refetch } = useQuery({
    queryKey: key(projectId ?? '', OPEN),
    staleTime: FRESH_MS,
    queryFn: (signal) => fetchProjectReviews(projectId!, OPEN, signal),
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
