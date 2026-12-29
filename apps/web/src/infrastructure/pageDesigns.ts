import { PageDesignsSchema } from '@t3x-dev/api-client';
import { API_V1, fetchWithTimeout, handleResponse } from './core';

const address = (projectId: string) =>
  `${API_V1}/projects/${encodeURIComponent(projectId)}/page-designs`;

export async function fetchPageDesigns(projectId: string, commit: string, signal?: AbortSignal) {
  const response = await fetchWithTimeout(
    `${address(projectId)}?${new URLSearchParams({ commit })}`,
    undefined,
    undefined,
    signal
  );
  return PageDesignsSchema.parse(await handleResponse(response));
}

export async function approvePageDesign(projectId: string, digest: string) {
  const response = await fetchWithTimeout(`${address(projectId)}/approve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ digest }),
  });
  await handleResponse(response);
}

export async function removePageDesign(
  projectId: string,
  status: 'proposed' | 'approved',
  digest: string
) {
  const response = await fetchWithTimeout(
    `${address(projectId)}/${status}?${new URLSearchParams({ digest })}`,
    { method: 'DELETE' }
  );
  await handleResponse(response);
}
