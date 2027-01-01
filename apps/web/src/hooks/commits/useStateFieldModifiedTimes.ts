import { useEffect, useMemo, useState } from 'react';
import { earlierStatePath } from '@/domain/project/stateNodeHistory';
import { indexStatePointValues } from '@/domain/project/stateViewModel';
import { useCommitByHash } from '@/hooks/commits/useCommitByHash';
import { useCommitsList } from '@/hooks/commits/useCommitsList';
import type { ApiCommit } from '@/types/api';

const EMPTY_TIMES: ReadonlyMap<string, string> = new Map();
// shortcut: Search 20 revisions per snapshot until the API can project field history in bulk.
const HISTORY_LIMIT = 20;
// Older revisions are read in one request. A larger project reads fewer of them.
// shortcut: files changed before that show no last change until the API can answer per file.
const OVERVIEW_VALUES = 12_800;
const EMPTY_COMMITS: ReadonlyMap<string, ApiCommit> = new Map();
const EMPTY_PARENTS: ReadonlyMap<string, ApiCommit> = new Map();

export function useStateFieldModifiedTimes(
  commit: ApiCommit | null,
  firstParent: ApiCommit | null,
  overviewPaths?: readonly string[]
) {
  const { loadCommit } = useCommitByHash();
  const { loadCommits } = useCommitsList();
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
  const [result, setResult] = useState<{
    commit: ApiCommit;
    times: Map<string, string>;
    commits: Map<string, ApiCommit>;
    parents: Map<string, ApiCommit>;
  } | null>(null);

  useEffect(() => {
    if (!commit || commit.contentUnavailable || (commit.parents[0] && !firstParent)) return;
    let cancelled = false;

    async function scan(selected: ApiCommit) {
      let revision = selected;
      let values = indexStatePointValues(revision.content);
      // Each value by its address now, with the one it had in the revision that is read.
      const pending = new Map(
        [...(overviewPaths ?? values.keys())].map((path) => [path, path] as const)
      );
      const seen = new Set<string>();
      const times = new Map<string, string>();
      const commits = new Map<string, ApiCommit>();
      const parents = new Map<string, ApiCommit>();
      const pageSize = Math.min(HISTORY_LIMIT, Math.floor(OVERVIEW_VALUES / values.size));
      let older: Map<string, ApiCommit> | undefined;

      for (let index = 0; index < HISTORY_LIMIT && pending.size; index++) {
        seen.add(revision.hash);
        const parentHash = revision.parents[0];
        if (parentHash && seen.has(parentHash)) break;
        if (index > 0 && parentHash && !older) {
          if (pageSize < 2 && overviewPaths) break;
          // One request for all of them. State reads what is missing there one by one.
          const page =
            pageSize < 2
              ? []
              : await loadCommits(selected.project_id, selected.branch, pageSize).catch((error) => {
                  if (overviewPaths) throw error;
                  return [];
                });
          if (cancelled) return;
          older = new Map(page.map((item) => [item.hash, item]));
        }
        const parent = parentHash
          ? index === 0
            ? firstParent
            : (older?.get(parentHash) ??
              (overviewPaths ? null : await readParent(parentHash, selected.project_id)))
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
        for (const [path, address] of pending) {
          const earlier =
            values.get(address) && parentValues
              ? earlierStatePath(revision, address, values, parentValues)
              : null;
          if (earlier !== null) pending.set(path, earlier);
          // Two values that share an address cannot be told apart.
          else if (!values.get(address) || parentValues?.get(address) === null) {
            pending.delete(path);
          } else {
            pending.delete(path);
            if (Number.isFinite(Date.parse(revision.committed_at))) {
              times.set(path, revision.committed_at);
              commits.set(path, revision);
              updated = true;
            }
          }
        }
        if (updated) {
          if (parent) parents.set(revision.hash, parent);
          setResult({
            commit: selected,
            times: new Map(times),
            commits: new Map(commits),
            parents: new Map(parents),
          });
        }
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
  }, [commit, firstParent, readParent, overviewPaths, loadCommits]);

  const current = result?.commit === commit ? result : null;
  return {
    times: current?.times ?? EMPTY_TIMES,
    /** The commit that last changed each path. */
    commits: current?.commits ?? EMPTY_COMMITS,
    /** What each of those commits started from, by its hash. The first commit has none. */
    parents: current?.parents ?? EMPTY_PARENTS,
    readParent,
  };
}
