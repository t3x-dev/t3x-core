import { useEffect } from 'react';
import type { CheckRecord } from '@/domain/project/checks';
import { runSearch } from '@/domain/project/runRecords';
import { prefetchQuery, useQuery } from '@/hooks/shared/useQuery';
import { ApiError } from '@/infrastructure/core';
import { fetchProjectCheck, fetchProjectChecks } from '@/queries/checks';
import { getRepositoryObjectAddress } from '@/queries/repositoryObjectAddresses';

const RUN_LIST_FRESH_MS = 5_000;

function projectChecksKey(projectId: string, recordId?: string, apiQuery = '') {
  return ['project-runs', projectId, recordId, apiQuery];
}

type RunPage = {
  records: CheckRecord[];
  next_cursor: string | null;
  matchedCommit?: { id: string; number: string };
};
async function loadRunPage(
  projectId: string,
  query: string,
  signal: AbortSignal
): Promise<RunPage> {
  let matchedCommit: RunPage['matchedCommit'];
  const { params, commit, match, needsFilter } = runSearch(query);
  if (commit) {
    try {
      const { id, number } = await getRepositoryObjectAddress(projectId, 'commit', commit);
      matchedCommit = { id, number };
      if (params.has('commit') && params.get('commit') !== id)
        return { records: [], next_cursor: null };
      params.set('commit', id);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'NOT_FOUND')
        return { records: [], next_cursor: null };
      throw error;
    }
  }
  // Reviews have their own tab. A search, filter or older link still finds them here.
  if (!Array.from(new URLSearchParams(query).keys()).some((key) => key !== 'cursor'))
    params.set('exclude', 'review');
  if (!needsFilter)
    return { ...(await fetchProjectChecks(projectId, params.toString(), signal)), matchedCommit };
  // A full page with no matches does not mean the repository has none.
  // Advance with the server cursor, keeping details and logs out of list reads.
  const seen = new Set<string>();
  while (true) {
    signal.throwIfAborted();
    const cursor = params.get('cursor') ?? '';
    if (seen.has(cursor)) throw new Error('Run pagination did not advance. Refresh to try again.');
    seen.add(cursor);
    const page = await fetchProjectChecks(projectId, params.toString(), signal);
    const records = page.records.filter(match);
    if (records.length || !page.next_cursor)
      return { records, next_cursor: page.next_cursor, matchedCommit };
    params.set('cursor', page.next_cursor);
  }
}

export function prefetchProjectCheckList(projectId: string) {
  prefetchQuery(
    projectChecksKey(projectId),
    (signal) => loadRunPage(projectId, '', signal),
    RUN_LIST_FRESH_MS
  );
}

export function useProjectChecks(projectId: string, recordId: string | undefined, query: string) {
  const params = new URLSearchParams(query);
  const apiParams = new URLSearchParams();
  for (const name of ['kind', 'workspace', 'pr', 'commit', 'cursor', 'q', 'result']) {
    const value = params.get(name);
    if (value) apiParams.set(name, value);
  }
  const apiQuery = recordId ? '' : apiParams.toString();
  const { data, error, isLoading, refetch } = useQuery<RunPage>({
    queryKey: projectChecksKey(projectId, recordId, apiQuery),
    staleTime: recordId ? 0 : RUN_LIST_FRESH_MS,
    queryFn: async (signal) =>
      recordId
        ? { records: [await fetchProjectCheck(projectId, recordId, signal)], next_cursor: null }
        : loadRunPage(projectId, apiQuery, signal),
  });

  const selected = recordId ? data?.records[0] : undefined;
  const status = selected?.payload.status;
  const accessLost =
    error instanceof ApiError &&
    ['UNAUTHORIZED', 'FORBIDDEN', 'NOT_FOUND', 'SESSION_NOT_CURRENT'].includes(error.code);
  const tracking =
    !accessLost &&
    selected?.kind === 'validation' &&
    (status === 'running' || status === 'pending');
  useEffect(() => {
    if (!tracking || isLoading) return;
    const timer = document.hidden ? undefined : window.setTimeout(refetch, error ? 10_000 : 5_000);
    const visibility = () => {
      window.clearTimeout(timer);
      if (!document.hidden) refetch();
    };
    document.addEventListener('visibilitychange', visibility);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [tracking, isLoading, error, refetch, data]);

  const current = error
    ? { records: [], next: null, error: error.message }
    : data
      ? {
          records: data.records,
          next: data.next_cursor,
          error: undefined,
          matchedCommit: data.matchedCommit,
        }
      : null;
  return { current, refresh: refetch };
}
