import { useState } from 'react';
import type { IssueState, ProjectIssueDetail } from '@/domain/project/issues';
import { invalidateQueries, useQuery } from '@/hooks/shared/useQuery';
import { fetchCommitByHash } from '@/queries/commitByHash';
import {
  addProjectIssueEvent,
  createProjectIssue,
  getProjectIssue,
  listProjectIssues,
  type NewProjectIssue,
  type ProjectIssueEventInput,
} from '@/queries/issues';
import { fetchProjectPullRequest } from '@/queries/projectPullRequests';

const KEY = 'project-issues';

export function useProjectIssues(projectId: string, status: IssueState, before?: string) {
  return useQuery({
    queryKey: [KEY, projectId, status, before ?? ''],
    staleTime: 5_000,
    queryFn: (signal) => listProjectIssues(projectId, { status, before }, signal),
  });
}

const notFound = (error: unknown) =>
  error instanceof Error && 'code' in error && error.code === 'NOT_FOUND';

/** Issues and pull requests share one count, so a number that is no issue can be a pull request. */
export function useProjectNumber(projectId: string, number: string) {
  return useQuery<{ issue: ProjectIssueDetail } | { pullRequest: number }>({
    queryKey: [KEY, projectId, 'number', number],
    staleTime: 0,
    queryFn: async (signal) => {
      try {
        return { issue: await getProjectIssue(projectId, number, signal) };
      } catch (error) {
        if (!notFound(error)) throw error;
        // When it is neither, say that the issue is missing.
        const found = await fetchProjectPullRequest(projectId, Number(number)).catch(() => null);
        if (found) return { pullRequest: found.number };
        throw error;
      }
    },
  });
}

/** One write at a time. The text stays in the form when it fails. */
function useSending<Input>(send: (input: Input) => Promise<ProjectIssueDetail>) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  return {
    sending,
    error,
    send: async (input: Input) => {
      setSending(true);
      setError(null);
      try {
        const issue = await send(input);
        invalidateQueries(KEY);
        return issue;
      } catch (reason) {
        setError(reason instanceof Error ? reason : new Error(String(reason)));
        return undefined;
      } finally {
        setSending(false);
      }
    },
  };
}

export const useNewIssue = (projectId: string) =>
  useSending((input: NewProjectIssue) => createProjectIssue(projectId, input));

export const useIssueEvent = (projectId: string, number: number) =>
  useSending((input: ProjectIssueEventInput) => addProjectIssueEvent(projectId, number, input));

/** The version in which the issue found its value. Commits never change. */
export function useIssueCommit(projectId: string, hash?: string) {
  return useQuery({
    queryKey: ['commit', projectId, hash],
    queryFn: () => fetchCommitByHash(hash as string, projectId),
    enabled: !!hash,
    staleTime: 600_000,
  });
}

export const readIssueCommit = fetchCommitByHash;
