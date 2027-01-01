import { useState } from 'react';
import type { IssueState, ProjectIssueDetail } from '@/domain/project/issues';
import { useActorLabel } from '@/hooks/accounts/useActorLabel';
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
import { fetchPublicPullRequest } from '@/queries/publicPullRequests';
import { useIssueViewer } from './useIssueViewer';

const KEY = 'project-issues';

export function useProjectIssues(projectId: string, status: IssueState, before?: string) {
  const viewer = useIssueViewer();
  return useQuery({
    queryKey: [KEY, projectId, viewer, status, before ?? ''],
    staleTime: 5_000,
    queryFn: (signal) => listProjectIssues(projectId, { status, before }, viewer, signal),
  });
}

const notFound = (error: unknown) =>
  error instanceof Error && 'code' in error && error.code === 'NOT_FOUND';

/** Issues and pull requests share one count, so a number that is no issue can be a pull request. */
export function useProjectNumber(projectId: string, number: string) {
  const viewer = useIssueViewer();
  return useQuery<{ issue: ProjectIssueDetail } | { pullRequest: number }>({
    queryKey: [KEY, projectId, viewer, 'number', number],
    staleTime: 0,
    queryFn: async (signal) => {
      try {
        return { issue: await getProjectIssue(projectId, number, viewer, signal) };
      } catch (error) {
        if (!notFound(error)) throw error;
        // When it is neither, say that the issue is missing.
        const found = await (viewer === 'team'
          ? fetchProjectPullRequest(projectId, Number(number))
          : fetchPublicPullRequest(projectId, number, false, signal)
        ).catch(() => null);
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

export function useNewIssue(projectId: string) {
  const viewer = useIssueViewer();
  return useSending((input: NewProjectIssue) => createProjectIssue(projectId, input, viewer));
}

export function useIssueEvent(projectId: string, number: number) {
  const viewer = useIssueViewer();
  return useSending((input: ProjectIssueEventInput) =>
    addProjectIssueEvent(projectId, number, input, viewer)
  );
}

/** Names the people in an issue. Visitors get names from the server instead of accounts. */
export function useIssueNames(actorIds: readonly string[], projectId: string) {
  const viewer = useIssueViewer();
  const label = useActorLabel(actorIds, projectId);
  return viewer === 'team' ? label : (name: string) => name;
}

/** The version in which the issue found its value. Commits never change. */
export function useIssueCommit(projectId: string, hash?: string) {
  const viewer = useIssueViewer();
  return useQuery({
    queryKey: ['commit', projectId, hash],
    queryFn: () => fetchCommitByHash(hash as string, projectId),
    // Its story leads to commits that only people with access can open.
    enabled: !!hash && viewer === 'team',
    staleTime: 600_000,
  });
}

export const readIssueCommit = fetchCommitByHash;
