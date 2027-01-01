import { ProjectOriginalSchema, SentChangesSchema } from '@t3x-dev/api-client';
import { API_V1, fetchWithTimeout, handleResponse } from './core';

const address = (projectId: string) =>
  `${API_V1}/projects/${encodeURIComponent(projectId)}/original`;

export async function fetchProjectOriginal(
  projectId: string,
  withChanges: boolean,
  signal?: AbortSignal
) {
  const response = await fetchWithTimeout(
    `${address(projectId)}${withChanges ? '?changes=true' : ''}`,
    undefined,
    undefined,
    signal
  );
  return ProjectOriginalSchema.nullable().parse(await handleResponse(response));
}

export async function sendToOriginal(
  projectId: string,
  words: { title: string; description: string }
) {
  const response = await fetchWithTimeout(`${address(projectId)}/pull-requests`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(words),
  });
  return SentChangesSchema.parse(await handleResponse(response));
}
