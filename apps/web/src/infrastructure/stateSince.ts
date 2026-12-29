import { StateSinceSchema } from '@t3x-dev/api-client';
import { API_V1, fetchWithTimeout, handleResponse } from './core';

const address = (projectId: string) => `${API_V1}/projects/${encodeURIComponent(projectId)}/since`;

export async function fetchStateSince(projectId: string, branch: string, signal?: AbortSignal) {
  const response = await fetchWithTimeout(
    `${address(projectId)}?${new URLSearchParams({ branch })}`,
    undefined,
    undefined,
    signal
  );
  return StateSinceSchema.parse(await handleResponse(response));
}

export async function markStateSeen(projectId: string, branch: string, digest: string) {
  const response = await fetchWithTimeout(address(projectId), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ branch, digest }),
  });
  return handleResponse<{ digest: string }>(response);
}
