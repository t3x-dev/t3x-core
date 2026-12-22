import { structuredChangeCounts } from '@/domain/diff/structuredStateDiff';
import { commitByline, commitTitle } from '@/domain/format/formatters';
import type { ApiCommit } from '@/types/api';

const day = (n: number) => String(n).padStart(2, '0');

export function historyDay(iso: string) {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  return `${date.getFullYear()}-${day(date.getMonth() + 1)}-${day(date.getDate())}`;
}

export function matchesHistory(
  commit: ApiCommit,
  {
    author,
    search,
    from,
    to,
  }: {
    author: string;
    search: string;
    from: string;
    to: string;
  }
) {
  const byline = commitByline(commit);
  if (author !== 'all' && author !== byline) return false;
  if (from || to) {
    const key = historyDay(commit.committed_at);
    if (!key || (from && key < from) || (to && key > to)) return false;
  }
  const term = search.trim().toLocaleLowerCase();
  if (!term) return true;
  if (/^#\d+$/.test(term)) return commit.address_number === term.slice(1);
  return (
    term === commit.address_number ||
    [commitTitle(commit.message, commit.operation_count), commit.hash, commit.branch, byline].some(
      (text) => text?.toLocaleLowerCase().includes(term)
    )
  );
}

// Pagination follows API traversal order. Only sort the display projection, never the cursor.
export function historyRows(revisions: ApiCommit[]) {
  const byHash = new Map(revisions.map((commit) => [commit.hash, commit]));
  return [...revisions]
    .sort((a, b) => Date.parse(b.committed_at) - Date.parse(a.committed_at))
    .map((commit) => {
      const parent = byHash.get(commit.parents[0]);
      const nodeCount = commit.contentUnavailable ? undefined : commit.content.trees.length;
      const diffStats =
        !commit.contentUnavailable &&
        (!commit.parents.length || (parent && !parent.contentUnavailable))
          ? structuredChangeCounts(parent?.content ?? { trees: [], relations: [] }, commit.content)
          : undefined;
      return { commit, nodeCount, diffStats };
    });
}
