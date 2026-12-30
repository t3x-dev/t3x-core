import { type AnyDB, TransitionHistoryReader } from '@t3x-dev/storage';

/**
 * How far two Commits are apart, and the nearest Commit both build on. Comparisons and merges use
 * this one answer, so a preview and its merge always share one base.
 */
export async function commitDistances(
  db: AnyDB,
  projectId: string,
  sourceHash: string,
  targetHash: string
) {
  if (sourceHash === targetHash) return { ahead: 0, behind: 0, mergeBase: sourceHash };
  const history = new TransitionHistoryReader(db, projectId);
  const sourceAncestors = await history.distances(sourceHash);
  const targetAncestors = await history.distances(targetHash);
  let best: { hash: string; ahead: number; behind: number; total: number } | null = null;
  for (const [hash, ahead] of sourceAncestors) {
    const behind = targetAncestors.get(hash);
    if (behind === undefined) continue;
    const total = ahead + behind;
    if (
      !best ||
      total < best.total ||
      (total === best.total &&
        (Math.max(ahead, behind) < Math.max(best.ahead, best.behind) ||
          (Math.max(ahead, behind) === Math.max(best.ahead, best.behind) &&
            hash.localeCompare(best.hash) < 0)))
    )
      best = { hash, ahead, behind, total };
  }
  return best
    ? { ahead: best.ahead, behind: best.behind, mergeBase: best.hash }
    : { ahead: sourceAncestors.size, behind: targetAncestors.size, mergeBase: null };
}
