import { useEffect, useState } from 'react';
import { changesSince, onlyOwnCommits, type SinceChange } from '@/domain/project/stateSince';
import { fetchCommits } from '@/infrastructure/commits';
import { fetchStateSince, markStateSeen } from '@/infrastructure/stateSince';
import { fetchCommitByHash } from '@/queries/commitByHash';
import type { ApiCommit } from '@/types/api';

/** Naming who changed each row reads these commits. A longer absence shows the rows without it. */
const COMMITS_READ = 20;

export interface SinceList {
  head: string;
  personId: string;
  lastSeenAt: string;
  baseline: ApiCommit;
  changes: SinceChange[];
}

async function readSince(
  projectId: string,
  branch: string,
  head: ApiCommit,
  signal: AbortSignal
): Promise<SinceList | null> {
  const since = await fetchStateSince(projectId, branch, signal);
  // The page shows an older version than the branch has now. Wait until it shows the newest.
  if (since.head !== head.hash) return null;
  if (since.last_seen?.digest === head.hash) return null;
  const seen = since.last_seen;
  if (!seen || onlyOwnCommits(since)) {
    if (!signal.aborted) await markStateSeen(projectId, branch, head.hash);
    return null;
  }
  const history = new Map<string, ApiCommit>([[head.hash, head]]);
  if (since.complete && since.commits.length > 1 && since.commits.length < COMMITS_READ) {
    const page = await fetchCommits(projectId, branch, since.commits.length + 1, 0, signal);
    for (const commit of page) history.set(commit.hash, commit);
  }
  const baseline = history.get(seen.digest) ?? (await fetchCommitByHash(seen.digest, projectId));
  if (baseline.contentUnavailable || signal.aborted) return null;
  history.set(baseline.hash, baseline);
  const changes = changesSince(since, baseline, head, history);
  if (!changes.length) {
    await markStateSeen(projectId, branch, head.hash);
    return null;
  }
  return { head: head.hash, personId: since.person_id, lastSeenAt: seen.at, baseline, changes };
}

/** What changed on this branch since the person last looked. The page works without it. */
export function useStateSince(projectId: string, branch: string, head: ApiCommit | null) {
  const [list, setList] = useState<SinceList | null>(null);
  const [error, setError] = useState(false);
  const usable = head && !head.contentUnavailable && head.project_id === projectId ? head : null;

  useEffect(() => {
    setList(null);
    setError(false);
    if (!usable) return;
    const controller = new AbortController();
    readSince(projectId, branch, usable, controller.signal).then(
      (next) => {
        if (!controller.signal.aborted) setList(next);
      },
      () => {}
    );
    return () => controller.abort();
  }, [projectId, branch, usable]);

  return {
    list: list?.head === usable?.hash ? list : null,
    error,
    async markSeen() {
      if (!list) return;
      setError(false);
      try {
        await markStateSeen(projectId, branch, list.head);
        setList(null);
      } catch {
        setError(true);
      }
    },
  };
}
