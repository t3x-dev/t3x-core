import type { ApiCommit } from '@/types/api';
import { layoutHistoryLanes } from './historyLaneLayout';

export const COMPACT_GRAPH_ROW_HEIGHT = 23;
const timelineColors = [
  'var(--accent-commit)',
  'var(--accent-extract)',
  'var(--diff-added-text)',
  'var(--accent-pending)',
];

export interface CompactGraphSegment {
  d: string;
  color: string;
}

type TimelineOptions = { mode: 'all' | 'firstParent' | 'matches' };

/** Newest-first topological rows. Lanes track pending parent hashes, not branch
 * labels: merges into the same branch still retain their distinct parent edges. */
export function layoutCompactCommitGraph(
  commits: readonly ApiCommit[],
  timeline?: TimelineOptions
) {
  const { nodes, lanes: branches } = layoutHistoryLanes(commits);
  const ordered = nodes.toReversed();
  const colors = new Map(
    ordered.map((node) => [
      node.hash,
      timeline ? timelineColors[node.lane % timelineColors.length]! : node.color,
    ])
  );
  const pending: Array<string | undefined> = [];
  const trackColors: string[] = [];
  const x = (lane: number) => (timeline ? 13 : 10) + lane * (timeline ? 16 : 12);
  // Keep the main track on the left even if the most recent edit is on a side branch.
  const reserveMain =
    timeline?.mode === 'all' && branches[0]?.branch === 'main' && branches.length > 1;
  const main = new Set(ordered.filter((node) => node.branch === 'main').map((node) => node.hash));
  function freeLane(hash: string) {
    if (reserveMain && !main.has(hash) && !pending.length) pending.push(undefined);
    const index = pending.indexOf(undefined, reserveMain && !main.has(hash) ? 1 : 0);
    return index < 0 ? pending.length : index;
  }
  let lanes = 1;
  const rows = ordered.map(({ commit, lane: branchIndex }) => {
    const color = colors.get(commit.hash)!;
    let lane = pending.indexOf(commit.hash);
    const incoming = lane >= 0;
    if (!incoming) lane = freeLane(commit.hash);
    const segments: CompactGraphSegment[] = [];
    const continuations: CompactGraphSegment[] = [];
    const middle = COMPACT_GRAPH_ROW_HEIGHT / 2;
    // A side branch can reach the fork before the last mainline row.
    // Join that rail into main here instead of bending main into the side lane.
    const first = commit.parents[0];
    const join =
      reserveMain && lane === 0 && first && main.has(first) ? pending.indexOf(first) : -1;
    for (const [index, hash] of pending.entries()) {
      if (!hash) continue;
      const stroke = trackColors[index] ?? colors.get(hash) ?? color;
      const through = `M ${x(index)} 0 V ${COMPACT_GRAPH_ROW_HEIGHT}`;
      if (timeline) continuations.push({ d: through, color: stroke });
      segments.push({
        d:
          join > 0 && index === join
            ? `M ${x(index)} 0 V ${middle} C ${x(index)} ${COMPACT_GRAPH_ROW_HEIGHT}, ${x(0)} ${middle}, ${x(0)} ${COMPACT_GRAPH_ROW_HEIGHT}`
            : hash === commit.hash
              ? `M ${x(index)} 0 V ${middle}`
              : through,
        color: stroke,
      });
    }
    if (join > 0) pending[join] = undefined;
    pending[lane] = undefined;
    const parents =
      timeline?.mode === 'matches'
        ? []
        : timeline?.mode === 'firstParent'
          ? commit.parents.slice(0, 1)
          : commit.parents;
    for (const [index, parent] of [...new Set(parents)].entries()) {
      let target = pending.indexOf(parent);
      if (target < 0) {
        const switchToMain =
          reserveMain && main.has(parent) && !main.has(commit.hash) && !pending[0];
        target = switchToMain ? 0 : index === 0 ? lane : freeLane(parent);
        pending[target] = parent;
        trackColors[target] =
          reserveMain && target > 0 && main.has(parent) ? color : (colors.get(parent) ?? color);
      }
      segments.push({
        d:
          target === lane
            ? `M ${x(lane)} ${middle} V ${COMPACT_GRAPH_ROW_HEIGHT}`
            : `M ${x(lane)} ${middle} C ${x(lane)} ${COMPACT_GRAPH_ROW_HEIGHT}, ${x(target)} ${middle}, ${x(target)} ${COMPACT_GRAPH_ROW_HEIGHT}`,
        color: timeline && target < lane ? color : trackColors[target]!,
      });
    }
    lanes = Math.max(lanes, lane + 1, pending.length);
    while (pending.length && pending.at(-1) === undefined) pending.pop();
    return { commit, lane, x: x(lane), color, incoming, segments, continuations, branchIndex };
  });
  return { rows, width: x(lanes - 1) + (timeline ? 14 : 12) };
}

export type CommitRail = ReturnType<typeof layoutCompactCommitGraph>['rows'][number];
