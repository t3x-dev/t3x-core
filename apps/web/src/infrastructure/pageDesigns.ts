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

/** Two tries of the AI may take two minutes. The server gives up before this does. */
const DESIGN_TIMEOUT_MS = 150_000;

export interface DesignChoices {
  wishes?: string;
  /** Leave it out to let T3X choose. */
  model?: string;
}

/** Let the AI of this T3X propose a design. It answers when the design waits for a person. */
export async function generatePageDesign(
  projectId: string,
  commit: string,
  choices: DesignChoices
) {
  const response = await fetchWithTimeout(
    `${address(projectId)}/generate`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ commit, ...choices }),
    },
    DESIGN_TIMEOUT_MS
  );
  await handleResponse(response);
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
