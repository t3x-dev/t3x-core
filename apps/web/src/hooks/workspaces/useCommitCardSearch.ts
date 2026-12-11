import { useEffect, useState } from 'react';
import { type CommitCardHit, commitCardHits } from '@/domain/workspaces/cardSearch';
import { getCommitChanges, listCommits } from '@/infrastructure/commits';
import type { ApiCommit } from '@/types/api';

type Group = Pick<ApiCommit, 'hash' | 'message' | 'committed_at' | 'address_number'> & {
  cards: CommitCardHit[];
};
const pageSize = 50;

async function readGroup(projectId: string, commit: ApiCommit, signal: AbortSignal) {
  const { hash, message, committed_at, address_number } = commit;
  const cards: CommitCardHit[] = [];
  let before: number | undefined;
  try {
    do {
      const data = await getCommitChanges(projectId, hash, before, signal);
      if (signal.aborted || data.projectId !== projectId || data.commitDigest !== hash)
        throw new Error('Invalid commit');
      cards.push(...commitCardHits(data, before));
      const next = data.nextBeforeSequence;
      if (next == null) break;
      if (before !== undefined && next >= before) throw new Error('Invalid cursor');
      before = next;
    } while (!signal.aborted);
  } catch {
    return { hash, message, committed_at, address_number, cards, failed: true };
  }
  return { hash, message, committed_at, address_number, cards, failed: false };
}

/** Mounted only for a non-empty search. Refining a query reuses the same in-memory index. */
export function useCommitCardSearch(projectId: string) {
  const [groups, setGroups] = useState<Group[]>([]);
  const [loading, setLoading] = useState(true);
  const [incomplete, setIncomplete] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    const { signal } = abort;
    const seen = new Set<string>();
    async function load() {
      for (let offset = 0; !signal.aborted; offset += pageSize) {
        const page = await listCommits(projectId, undefined, pageSize, offset, signal);
        const commits = page.filter(({ hash, project_id }) => {
          if (project_id !== projectId || seen.has(hash)) return false;
          seen.add(hash);
          return true;
        });
        // Keep the newest results first and bound the number of concurrent snapshot reads.
        for (let i = 0; i < commits.length && !signal.aborted; i += 3) {
          const batch = await Promise.all(
            commits.slice(i, i + 3).map((commit) => readGroup(projectId, commit, signal))
          );
          if (signal.aborted) return;
          if (batch.some((group) => group.failed)) setIncomplete(true);
          setGroups((current) => current.concat(batch.filter((group) => group.cards.length)));
        }
        if (page.length < pageSize || commits.length === 0) break;
      }
    }
    const timer = setTimeout(() => {
      void load()
        .catch(() => {
          if (!signal.aborted) setIncomplete(true);
        })
        .finally(() => {
          if (!signal.aborted) setLoading(false);
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [projectId, attempt]);
  return {
    groups,
    loading,
    incomplete,
    retry() {
      setGroups([]);
      setLoading(true);
      setIncomplete(false);
      setAttempt((value) => value + 1);
    },
  };
}
