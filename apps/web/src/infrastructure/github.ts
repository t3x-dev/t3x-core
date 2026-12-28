import { API_V1, fetchWithTimeout, handleResponse } from './core';

export interface GitHubConnection {
  connected: boolean;
  login: string | null;
  connected_at: string | null;
}

export interface GitHubChangeStatus {
  state: 'ready' | 'running' | 'done' | 'failed' | 'unknown';
  url: string | null;
  message: string | null;
}

// The server waits for GitHub, one step at a time.
const GITHUB_TIMEOUT_MS = 180_000;

export async function getGitHubConnection(): Promise<GitHubConnection> {
  return handleResponse(await fetchWithTimeout(`${API_V1}/auth/me/github`));
}

export async function connectGitHub(token: string): Promise<GitHubConnection> {
  return handleResponse(
    await fetchWithTimeout(
      `${API_V1}/auth/me/github`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      },
      GITHUB_TIMEOUT_MS
    )
  );
}

export async function disconnectGitHub(): Promise<GitHubConnection> {
  return handleResponse(await fetchWithTimeout(`${API_V1}/auth/me/github`, { method: 'DELETE' }));
}

const changeUrl = (projectId: string, turnHash: string) =>
  `${API_V1}/projects/${encodeURIComponent(projectId)}/github-changes/${encodeURIComponent(turnHash)}`;

export async function getGitHubChange(
  projectId: string,
  turnHash: string
): Promise<GitHubChangeStatus> {
  return handleResponse(await fetchWithTimeout(changeUrl(projectId, turnHash)));
}

export async function sendGitHubChange(
  projectId: string,
  turnHash: string
): Promise<GitHubChangeStatus> {
  return handleResponse(
    await fetchWithTimeout(changeUrl(projectId, turnHash), { method: 'POST' }, GITHUB_TIMEOUT_MS)
  );
}
