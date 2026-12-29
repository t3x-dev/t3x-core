import type {
  OpenReviews,
  ProjectReviewNeed,
  ProjectReviewPage,
  ProjectReviewState,
  WaitingReviews,
} from '@/domain/project/reviews';
import { API_V1, fetchWithTimeout, handleResponse } from './core';

export async function getProjectReviews(
  projectId: string,
  state: ProjectReviewState,
  cursor?: string,
  signal?: AbortSignal,
  need?: ProjectReviewNeed
) {
  const params = new URLSearchParams({ state });
  if (need) params.set('need', need);
  if (cursor) params.set('cursor', cursor);
  return handleResponse<ProjectReviewPage>(
    await fetchWithTimeout(
      `${API_V1}/projects/${encodeURIComponent(projectId)}/reviews?${params}`,
      undefined,
      undefined,
      signal
    )
  );
}

/** Every repository the caller can list, not only the page on screen. */
export async function getOpenReviews(namespace?: string, signal?: AbortSignal) {
  return handleResponse<OpenReviews>(
    await fetchWithTimeout(
      `${API_V1}/open-reviews${namespace ? `?${new URLSearchParams({ namespace })}` : ''}`,
      undefined,
      undefined,
      signal
    )
  );
}

/** The newest reviews that the caller can finish now, across repositories. */
export async function getWaitingReviews(namespace?: string, signal?: AbortSignal) {
  return handleResponse<WaitingReviews>(
    await fetchWithTimeout(
      `${API_V1}/open-reviews/waiting${namespace ? `?${new URLSearchParams({ namespace })}` : ''}`,
      undefined,
      undefined,
      signal
    )
  );
}
