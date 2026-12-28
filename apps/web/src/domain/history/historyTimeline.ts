import { layoutHistoryLanes } from './historyLaneLayout';
import { type HistoryRow, matchesHistory } from './historySearch';

export function historyTimeline(
  items: HistoryRow[],
  head: string | undefined,
  includeMerged: boolean,
  filters: Parameters<typeof matchesHistory>[1]
) {
  const byHash = new Map(items.map((item) => [item.commit.hash, item]));
  const mainline = new Set<string>();
  let cursor = head;
  let hasMerge = false;
  while (cursor && !mainline.has(cursor)) {
    const row = byHash.get(cursor);
    if (!row) break;
    mainline.add(cursor);
    if (row.commit.parents.length > 1) hasMerge = true;
    cursor = row.commit.parents[0];
  }
  const filtering = !!(
    filters.author !== 'all' ||
    filters.from ||
    filters.to ||
    filters.search.trim()
  );
  // A branch read includes all reachable parents. Search those too, even when
  // the ordinary browsing view rolls merged work up into the merge commit.
  const folded = hasMerge && !includeMerged && !filtering;
  const visible = items.filter(
    (item) =>
      (!folded || mainline.has(item.commit.hash)) && matchesHistory(item.commit, filters, item)
  );
  // A commit always comes above its parents, even when their times tie.
  const { nodes } = layoutHistoryLanes(visible.map((item) => item.commit));
  return {
    rows: nodes.toReversed().map((node) => byHash.get(node.hash)!),
    hasMerge,
    folded,
  };
}
