import { ProjectIssueDetailSchema, ProjectIssuePageSchema } from '@t3x-dev/api-client';
import { API_V1, fetchWithTimeout, handleResponse } from './core';

const address = (projectId: string) => `${API_V1}/projects/${encodeURIComponent(projectId)}/issues`;

export async function listProjectIssues(
  projectId: string,
  query: { status: 'open' | 'closed'; before?: string },
  signal?: AbortSignal
) {
  const search = new URLSearchParams({ status: query.status });
  if (query.before) search.set('before', query.before);
  const response = await fetchWithTimeout(
    `${address(projectId)}?${search}`,
    undefined,
    undefined,
    signal
  );
  return ProjectIssuePageSchema.parse(await handleResponse(response));
}

export async function getProjectIssue(projectId: string, number: string, signal?: AbortSignal) {
  const response = await fetchWithTimeout(
    `${address(projectId)}/${number}`,
    undefined,
    undefined,
    signal
  );
  return ProjectIssueDetailSchema.parse(await handleResponse(response));
}

async function send(url: string, body: unknown) {
  const response = await fetchWithTimeout(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return ProjectIssueDetailSchema.parse(await handleResponse(response));
}

export interface NewProjectIssue {
  title: string;
  body: string;
  /** Left out for the whole project. */
  about?: { path: string; branch: string };
}

export const createProjectIssue = (projectId: string, input: NewProjectIssue) =>
  send(address(projectId), input);

export type ProjectIssueEventInput = { kind: 'answer' | 'closed' | 'reopened'; body: string };

export const addProjectIssueEvent = (
  projectId: string,
  number: number,
  input: ProjectIssueEventInput
) => send(`${address(projectId)}/${number}/events`, input);
