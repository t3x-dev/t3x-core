import type { ApiCommit } from '@/types/api';
import { layoutHistoryLanes } from './historyLaneLayout';

export const COMPACT_GRAPH_ROW_HEIGHT = 23;
export interface CompactGraphSegment {
  d: string;
  color: string;
}

/** Newest-first topological rows. Lanes track pending parent hashes, not branch
 * labels: merges into the same branch still retain their distinct parent edges. */
export function layoutCompactCommitGraph(commits: readonly ApiCommit[]) {
  const { nodes } = layoutHistoryLanes(commits);
  const ordered = nodes.toReversed();
  const colors = new Map(ordered.map((node) => [node.hash, node.color]));
  const pending: Array<string | undefined> = [];
  const trackColors: string[] = [];
  const x = (lane: number) => 10 + lane * 12;
  function freeLane() {
    const index = pending.indexOf(undefined);
    return index < 0 ? pending.length : index;
  }
  let lanes = 1;
  const rows = ordered.map(({ commit }) => {
    const color = colors.get(commit.hash)!;
    let lane = pending.indexOf(commit.hash);
    const incoming = lane >= 0;
    if (!incoming) lane = freeLane();
    const segments: CompactGraphSegment[] = [];
    const middle = COMPACT_GRAPH_ROW_HEIGHT / 2;
    for (const [index, hash] of pending.entries()) {
      if (!hash) continue;
      const stroke = trackColors[index] ?? colors.get(hash) ?? color;
      const through = `M ${x(index)} 0 V ${COMPACT_GRAPH_ROW_HEIGHT}`;
      segments.push({
        d: hash === commit.hash ? `M ${x(index)} 0 V ${middle}` : through,
        color: stroke,
      });
    }
    pending[lane] = undefined;
    for (const [index, parent] of [...new Set(commit.parents)].entries()) {
      let target = pending.indexOf(parent);
      if (target < 0) {
        target = index === 0 ? lane : freeLane();
        pending[target] = parent;
        trackColors[target] = colors.get(parent) ?? color;
      }
      segments.push({
        d:
          target === lane
            ? `M ${x(lane)} ${middle} V ${COMPACT_GRAPH_ROW_HEIGHT}`
            : `M ${x(lane)} ${middle} C ${x(lane)} ${COMPACT_GRAPH_ROW_HEIGHT}, ${x(target)} ${middle}, ${x(target)} ${COMPACT_GRAPH_ROW_HEIGHT}`,
        color: trackColors[target]!,
      });
    }
    lanes = Math.max(lanes, lane + 1, pending.length);
    while (pending.length && pending.at(-1) === undefined) pending.pop();
    return { commit, lane, x: x(lane), color, incoming, segments };
  });
  return { rows, width: x(lanes - 1) + 12 };
}

export type CommitRail = ReturnType<typeof layoutCompactCommitGraph>['rows'][number];
