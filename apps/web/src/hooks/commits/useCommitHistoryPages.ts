import { useEffect, useMemo, useState } from 'react';
import { formatUserFacingError } from '@/domain/format/errors';
import { historyRows } from '@/domain/history/historySearch';
import type { ApiCommit } from '@/types/api';
import { useCommitsList } from './useCommitsList';

const PAGE = 100;
const EMPTY: ApiCommit[] = [];
// Retain only the inspected depth for same-tab returns. Never take an unbounded page count from the URL.
const depths = new Map<string, number>();
type Page = {
  scope: string;
  records: ApiCommit[];
  more: boolean;
  changed?: boolean;
  error?: string;
};

export function useCommitHistoryPages(projectId: string, branch: string, enabled: boolean) {
  const scope = JSON.stringify([projectId, branch]);
  const { loadCommits } = useCommitsList();
  const [result, setResult] = useState<Page>();
  const [request, setRequest] = useState<{ scope: string; count: number }>();
  const current = result?.scope === scope ? result : undefined;
  const records = current?.records ?? EMPTY;
  const target = request?.scope === scope ? request.count : (depths.get(scope) ?? PAGE);
  const reading =
    enabled && !current?.error && (!current || (current.more && records.length < target));

  useEffect(() => {
    if (!reading) return;
    const controller = new AbortController();
    async function load() {
      const overlap = records.length ? 1 : 0;
      const limit = PAGE + overlap;
      try {
        const page = await loadCommits(
          projectId,
          branch === 'all' ? undefined : branch,
          limit,
          records.length - overlap,
          controller.signal
        );
        if (controller.signal.aborted) return;
        if (page.some((commit) => commit.project_id !== projectId))
          throw new Error('History response does not match the selected project.');
        const next = records.concat(page.slice(overlap));
        if (
          (overlap && page[0]?.hash !== records[records.length - 1].hash) ||
          new Set(next.map((commit) => commit.hash)).size !== next.length
        ) {
          setResult({
            scope,
            records,
            more: false,
            changed: true,
            error: 'History changed while loading. Refresh to continue from the latest version.',
          });
          return;
        }
        depths.delete(scope);
        depths.set(
          scope,
          page.length === limit ? Math.max(target, next.length) : Math.max(next.length, PAGE)
        );
        if (depths.size > 12) depths.delete(depths.keys().next().value!);
        setResult({ scope, records: next, more: page.length === limit });
      } catch (cause) {
        if (!controller.signal.aborted)
          setResult({
            scope,
            records,
            more: true,
            error: formatUserFacingError(cause, 'Failed to load history.'),
          });
      }
    }
    void load();
    return () => controller.abort();
  }, [reading, scope, records, loadCommits, branch, projectId, target]);

  const commits = useMemo(() => historyRows(records), [records]);
  const retry = () => {
    if (current?.changed || !records.length) {
      depths.delete(scope);
      setRequest({ scope, count: PAGE });
      setResult(undefined);
    } else setResult({ scope, records, more: true });
  };
  return {
    commits,
    // A branch page starts at its exact head, independently of timestamp order.
    head: branch === 'all' ? undefined : records[0]?.hash,
    loading: reading && !records.length,
    loadingMore: reading && !!records.length,
    hasMore: current?.more,
    error: current?.error,
    changed: current?.changed,
    loadMore: () => setRequest({ scope, count: records.length + PAGE }),
    retry,
  };
}
