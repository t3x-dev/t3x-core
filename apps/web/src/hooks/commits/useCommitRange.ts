import { useEffect, useMemo, useRef, useState } from 'react';
import { formatUserFacingError } from '@/domain/format/errors';
import { type CommitRange, firstParentRange, mergeRange } from '@/domain/history/commitRange';
import type { HistoryRow } from '@/domain/history/historySearch';
import type { ApiCommit } from '@/types/api';
import { useCommitByHash } from './useCommitByHash';

const PAGE = 20;
// Same-tab return from a range entry re-reads only the inspected depth.
// Keep no commit content or user-supplied page size in this map.
const inspected = new Map<string, number>();

/** Reuse loaded immutable revisions. Read missing links only when requested,
 * in bounded batches, without consulting a moving branch head. */
export function useCommitRange(base: ApiCommit, target: ApiCommit, loaded?: HistoryRow[]) {
  const { loadCommit } = useCommitByHash();
  const scope = JSON.stringify([target.project_id, base.hash, target.hash, !!loaded]);
  const extra = useRef({ scope, commits: new Map<string, ApiCommit>() });
  const [request, setRequest] = useState<{ scope: string; limit: number }>();
  const [result, setResult] = useState<{
    scope: string;
    range?: CommitRange;
    loading: boolean;
    error?: string;
    known: Map<string, ApiCommit>;
  }>();
  const initial = useMemo(() => {
    const known = new Map(loaded?.map(({ commit }) => [commit.hash, commit] as const));
    known.set(base.hash, base);
    known.set(target.hash, target);
    return known;
  }, [base, target, loaded]);
  useEffect(() => {
    let active = true;
    if (extra.current.scope !== scope) extra.current = { scope, commits: new Map() };
    const fetched = extra.current.commits;
    const known = new Map([...fetched, ...initial]);
    const limit = request?.scope === scope ? request.limit : (inspected.get(scope) ?? 0);
    if (fetched.size < limit) setResult({ scope, known: initial, loading: true });
    async function inspect() {
      try {
        while (active) {
          const range = loaded ? mergeRange(known, target) : firstParentRange(known, base, target);
          if (!range.missing || fetched.size >= limit) {
            if (fetched.size) {
              inspected.delete(scope);
              inspected.set(scope, fetched.size);
              if (inspected.size > 24) inspected.delete(inspected.keys().next().value!);
            }
            setResult({ scope, range, known, loading: false });
            return;
          }
          const commit = await loadCommit(range.missing, target.project_id);
          if (!active) return;
          if (commit.hash !== range.missing || commit.project_id !== target.project_id)
            throw new Error('The revision does not match this history.');
          fetched.set(commit.hash, commit);
          known.set(commit.hash, commit);
        }
      } catch (cause) {
        if (active)
          setResult({
            scope,
            known,
            loading: false,
            error: formatUserFacingError(cause, 'Could not read the commit history.'),
          });
      }
    }
    void inspect();
    return () => {
      active = false;
    };
  }, [scope, base, target, initial, loaded, request, loadCommit]);
  const current = result?.scope === scope ? result : undefined;
  function read() {
    setResult({ scope, known: current?.known ?? initial, loading: true });
    setRequest({ scope, limit: extra.current.commits.size + PAGE });
  }
  return {
    range: current?.range,
    known: current?.known ?? initial,
    loading: current?.loading,
    error: current?.error,
    loadMore: read,
    retry: read,
  };
}
