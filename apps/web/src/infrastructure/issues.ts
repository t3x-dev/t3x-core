import { ProjectIssueDetailSchema, ProjectIssuePageSchema } from '@t3x-dev/api-client';
import type { IssueViewer } from '@/domain/project/issues';
import { API_V1, fetchWithTimeout, handleResponse } from './core';

/** Visitors of a public project have their own address, which shows names and only main. */
const ADDRESS: Record<IssueViewer, string> = {
  team: 'projects',
  visitor: 'explore/projects',
  guest: 'public/explore/projects',
};
const address = (projectId: string, viewer: IssueViewer) =>
  `${API_V1}/${ADDRESS[viewer]}/${encodeURIComponent(projectId)}/issues`;
const reading = (viewer: IssueViewer): RequestInit | undefined =>
  viewer === 'guest' ? { credentials: 'omit' } : undefined;

export async function listProjectIssues(
  projectId: string,
  query: { status: 'open' | 'closed'; before?: string },
  viewer: IssueViewer,
  signal?: AbortSignal
) {
  // The list is the same for every visitor.
  const reader = viewer === 'team' ? 'team' : 'guest';
  const search = new URLSearchParams({ status: query.status });
  if (query.before) search.set('before', query.before);
  const response = await fetchWithTimeout(
    `${address(projectId, reader)}?${search}`,
    reading(reader),
    undefined,
    signal
  );
  return ProjectIssuePageSchema.parse(await handleResponse(response));
}

export async function getProjectIssue(
  projectId: string,
  number: string,
  viewer: IssueViewer,
  signal?: AbortSignal
) {
  const response = await fetchWithTimeout(
    `${address(projectId, viewer)}/${number}`,
    reading(viewer),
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

export const createProjectIssue = (
  projectId: string,
  input: NewProjectIssue,
  viewer: IssueViewer
) => send(address(projectId, viewer), input);

export type ProjectIssueEventInput = { kind: 'answer' | 'closed' | 'reopened'; body: string };

export const addProjectIssueEvent = (
  projectId: string,
  number: number,
  input: ProjectIssueEventInput,
  viewer: IssueViewer
) => send(`${address(projectId, viewer)}/${number}/events`, input);
