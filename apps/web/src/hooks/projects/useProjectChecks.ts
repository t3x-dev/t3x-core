import { useEffect } from 'react';
import { prefetchQuery, useQuery } from '@/hooks/shared/useQuery';
import { ApiError } from '@/infrastructure/core';
import { fetchProjectCheck, fetchProjectChecks } from '@/queries/checks';

const RUN_LIST_FRESH_MS = 5_000;

function projectChecksKey(projectId: string, recordId?: string, apiQuery = '') {
  return ['project-runs', projectId, recordId, apiQuery];
}

export function prefetchProjectCheckList(projectId: string) {
  prefetchQuery(
    projectChecksKey(projectId),
    (signal) => fetchProjectChecks(projectId, '', signal),
    RUN_LIST_FRESH_MS
  );
}

export function useProjectChecks(projectId: string, recordId: string | undefined, query: string) {
  const params = new URLSearchParams(query);
  const apiParams = new URLSearchParams();
  for (const name of ['kind', 'workspace', 'pr', 'commit', 'cursor', 'q']) {
    const value = params.get(name);
    if (value) apiParams.set(name, value);
  }
  const apiQuery = recordId ? '' : apiParams.toString();
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: projectChecksKey(projectId, recordId, apiQuery),
    staleTime: recordId ? 0 : RUN_LIST_FRESH_MS,
    queryFn: async (signal) =>
      recordId
        ? { records: [await fetchProjectCheck(projectId, recordId, signal)], next_cursor: null }
        : fetchProjectChecks(projectId, apiQuery, signal),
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
      ? { records: data.records, next: data.next_cursor, error: undefined }
      : null;
  return { current, refresh: refetch };
}
