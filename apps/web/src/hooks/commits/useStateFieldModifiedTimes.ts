import { useEffect, useMemo, useState } from 'react';
import { serializeStateNodeHistoryValue } from '@/domain/project/stateNodeHistory';
import { indexStatePointValues } from '@/domain/project/stateViewModel';
import { useCommitByHash } from '@/hooks/commits/useCommitByHash';
import type { ApiCommit } from '@/types/api';

const EMPTY_TIMES: ReadonlyMap<string, string> = new Map();
// shortcut: Search 20 revisions per snapshot until the API can project field history in bulk.
const HISTORY_LIMIT = 20;

export function useStateFieldModifiedTimes(
  commit: ApiCommit | null,
  firstParent: ApiCommit | null,
  overviewPaths?: readonly string[]
) {
  const { loadCommit } = useCommitByHash();
  // The field inspector and the table share only this snapshot's bounded first-parent reads.
  const readParent = useMemo(() => {
    const pending = new Map<string, Promise<ApiCommit>>();
    if (firstParent && !firstParent.contentUnavailable)
      pending.set(firstParent.hash, Promise.resolve(firstParent));
    return (hash: string, projectId: string) => {
      if (projectId !== commit?.project_id)
        return Promise.reject(new Error('History belongs to another project.'));
      const cached = pending.get(hash);
      if (cached) return cached;
      const next = loadCommit(hash, projectId)
        .then((parent) => {
          if (
            !parent ||
            parent.project_id !== projectId ||
            parent.hash !== hash ||
            parent.contentUnavailable
          )
            pending.delete(hash);
          return parent;
        })
        .catch((error: unknown) => {
          pending.delete(hash);
          throw error;
        });
      if (pending.size < HISTORY_LIMIT) pending.set(hash, next);
      return next;
    };
  }, [commit, firstParent, loadCommit]);
  const [result, setResult] = useState<{ commit: ApiCommit; times: Map<string, string> } | null>(
    null
  );

  useEffect(() => {
    if (!commit || commit.contentUnavailable || (commit.parents[0] && !firstParent)) return;
    let cancelled = false;

    async function scan(selected: ApiCommit) {
      let revision = selected;
      let values = indexStatePointValues(revision.content);
      const pending = new Set(overviewPaths ?? values.keys());
      const seen = new Set<string>();
      const times = new Map<string, string>();

      for (let index = 0; index < HISTORY_LIMIT && pending.size; index++) {
        seen.add(revision.hash);
        const parentHash = revision.parents[0];
        // The index may use the loaded snapshot and its parent, but opening
        // Overview must not start fetching older revisions for folder dates.
        if (overviewPaths && index > 0 && parentHash) break;
        if (parentHash && seen.has(parentHash)) break;
        const parent = parentHash
          ? index === 0
            ? firstParent
            : await readParent(parentHash, selected.project_id)
          : null;
        if (cancelled) return;
        if (
          parentHash &&
          (parent?.hash !== parentHash ||
            parent.project_id !== selected.project_id ||
            parent.contentUnavailable)
        )
          break;

        const parentValues = parent ? indexStatePointValues(parent.content) : null;
        let updated = false;
        for (const path of pending) {
          const value = values.get(path);
          const before = parentValues?.get(path);
          if (!value || before === null) {
            pending.delete(path);
          } else if (
            !before ||
            (!Object.is(before.value, value.value) &&
              serializeStateNodeHistoryValue(before.value) !==
                serializeStateNodeHistoryValue(value.value))
          ) {
            pending.delete(path);
            if (Number.isFinite(Date.parse(revision.committed_at))) {
              times.set(path, revision.committed_at);
              updated = true;
            }
          }
        }
        if (updated) setResult({ commit: selected, times: new Map(times) });
        if (!parent || !parentValues) break;
        revision = parent;
        values = parentValues;
      }
    }

    // Keep any verified timestamps if older history is unavailable.
    void scan(commit).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [commit, firstParent, readParent, overviewPaths]);

  return { times: result && result.commit === commit ? result.times : EMPTY_TIMES, readParent };
}
