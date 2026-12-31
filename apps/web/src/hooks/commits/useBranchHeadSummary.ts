import { type RefObject, useEffect, useMemo, useState } from 'react';
import { useCommitByHash } from './useCommitByHash';
import { readCommitTitle } from './useCommitTitle';

type Summary = { title: string; committedAt: string };
type ReadHead = (hash: string) => Promise<Summary | null>;

// Branches can share a head. Keep just the display fields for the lifetime of this card.
export function useBranchHeadReader(projectId: string): ReadHead {
  const { loadCommit } = useCommitByHash();
  return useMemo(() => {
    const pending = new Map<string, ReturnType<ReadHead>>();
    return (hash: string) => {
      const known = pending.get(hash);
      if (known) return known;
      const request = loadCommit(hash, projectId)
        .then(async (commit) => {
          if (commit.project_id !== projectId || commit.hash !== hash) return null;
          return {
            title: await readCommitTitle(commit, projectId, loadCommit),
            committedAt: commit.committed_at,
          };
        })
        .catch(() => {
          pending.delete(hash);
          return null;
        });
      pending.set(hash, request);
      return request;
    };
  }, [loadCommit, projectId]);
}

export function useBranchHeadSummary(
  row: RefObject<HTMLElement | null>,
  read: ReadHead,
  hash?: string | null
) {
  const [result, setResult] = useState<{ read: ReadHead; hash: string; summary: Summary | null }>();
  useEffect(() => {
    if (!hash || !row.current) return;
    let active = true;
    const load = () => {
      void read(hash).then((summary) => {
        if (active) setResult({ read, hash, summary });
      });
    };
    // The exact-commit endpoint includes the document. Skip hidden tabs and offscreen rows.
    const observer =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver((entries) => {
            if (!active || !entries.some((entry) => entry.isIntersecting)) return;
            observer?.disconnect();
            load();
          });
    if (observer) observer.observe(row.current);
    else load();
    return () => {
      active = false;
      observer?.disconnect();
    };
  }, [row, read, hash]);
  return result?.read === read && result.hash === hash ? result.summary : undefined;
}
