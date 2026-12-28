import type {
  ProjectReviewNeed,
  ProjectReviewPage,
  ProjectReviewState,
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
