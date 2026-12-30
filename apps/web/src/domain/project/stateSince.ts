import type { StateSince } from '@t3x-dev/api-client';
import { type ChangeKind, changeCrumbs, storedCrumbs } from '@/domain/changes/changePresentation';
import { moveChange } from '@/domain/changes/moves';
import { committedStateDiff } from '@/domain/diff/committedStateDiff';
import type { ApiCommit } from '@/types/api';

type SinceCommit = StateSince['commits'][number];

export interface SinceChange {
  id: string;
  /** The place now, and where a moved item was. A relation has none. */
  path?: string;
  beforePath?: string;
  kind: ChangeKind;
  crumbs: readonly string[];
  before?: unknown;
  after?: unknown;
  /** The commit that last touched this place, when it could be found. */
  commit?: SinceCommit;
}

const inside = (path: string, other: string) => path === other || path.startsWith(`${other}/`);

/** True when this person decided every change, so there is nothing new to tell them. */
export function onlyOwnCommits({ commits, complete, person_id: person }: StateSince) {
  return (
    complete && commits.every((commit) => (commit.decided_by ?? commit.committed_by)?.id === person)
  );
}

/**
 * One row for each place that differs now, from the value last seen to the value today. A value
 * that changed several times shows once, and one that changed back does not show.
 */
export function changesSince(
  since: StateSince,
  baseline: ApiCommit,
  head: ApiCommit,
  history: ReadonlyMap<string, ApiCommit> = new Map()
): SinceChange[] {
  const diff = committedStateDiff(baseline.content, head.content, since.moves);
  const steps = since.commits.map((commit) => {
    const after = history.get(commit.digest);
    const before = after?.parents[0] ? history.get(after.parents[0]) : undefined;
    if (!after || !before) return { commit, paths: null };
    const { changes, moved } = committedStateDiff(before.content, after.content, after.moves);
    return {
      commit,
      paths: [
        ...(moved?.changes ?? changes).map((change) => change.structurePath ?? change.path),
        ...(moved?.moves ?? []).map((move) => move.to),
      ],
    };
  });
  // Newest first. Stop at a commit that could not be read, because it may be the one.
  const lastCommit = (path: string) => {
    if (since.complete && steps.length === 1) return steps[0]!.commit;
    for (const { commit, paths } of steps) {
      if (!paths) return undefined;
      if (paths.some((other) => inside(path, other) || inside(other, path))) return commit;
    }
    return undefined;
  };
  return [
    ...(diff.moved?.moves ?? []).map((move) => ({
      id: `moved:${move.to}`,
      path: move.to,
      beforePath: move.from,
      ...moveChange(move),
      commit: lastCommit(move.to),
    })),
    ...(diff.moved?.changes ?? diff.changes).map((change) => {
      const path = change.structurePath ?? change.path;
      const values = change.values ?? { before: change.beforeValue, after: change.afterValue };
      return {
        id: change.id,
        path,
        kind: change.kind === 'modified' ? ('edited' as const) : change.kind,
        crumbs: storedCrumbs(change),
        before: values.before,
        after: values.after,
        commit: lastCommit(path),
      };
    }),
    ...(diff.relations ?? []).map(({ kind, edge, id }) => ({
      id: `relation:${id}`,
      kind,
      crumbs: ['Relations', ...changeCrumbs(edge.from).slice(-1)],
      ...(kind === 'added'
        ? { after: `${edge.type} ${edge.to}` }
        : { before: `${edge.type} ${edge.to}` }),
    })),
  ];
}
