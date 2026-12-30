import { type ChangeKind, storedCrumbs } from '@/domain/changes/changePresentation';
import { moveChange } from '@/domain/changes/moves';
import { type CommittedStateDiff, committedStateDiff } from '@/domain/diff/committedStateDiff';
import type { ApiCommit } from '@/types/api';
import { isConfigFileName } from './stateDirectory';
import { normalizePath } from './stateViewModel';

export interface PlacedChange {
  /** The normalized address, as rows have it. */
  path: string;
  kind: ChangeKind;
  crumbs: string[];
  before?: unknown;
  after?: unknown;
}

export interface FileChange {
  commit: ApiCommit;
  /** The value to show. Missing when the commit brought the whole file. */
  change?: PlacedChange;
  /** How many other values the same commit changed in this file. */
  others: number;
}

const inside = (path: string, parent: string) =>
  !parent || path === parent || path.startsWith(`${parent}/`);

function placed({ changes, moved }: CommittedStateDiff): PlacedChange[] {
  return [
    ...(moved?.changes ?? changes).map((change) => ({
      path: normalizePath(change.structurePath ?? change.path),
      kind: change.kind === 'modified' ? ('edited' as const) : change.kind,
      crumbs: storedCrumbs(change),
      before: change.values ? change.values.before : change.beforeValue,
      after: change.values ? change.values.after : change.afterValue,
    })),
    ...(moved?.moves ?? []).map((move) => ({
      ...moveChange(move),
      path: normalizePath(move.to),
    })),
  ];
}

/** Everything a commit changed, in the words people read. */
export function commitChanges(commit: ApiCommit, parent: ApiCommit): PlacedChange[] {
  return placed(committedStateDiff(parent.content, commit.content, commit.moves));
}

/** Names inside the file, because its row already says which file it is. */
export function crumbsInFile(crumbs: readonly string[]) {
  const file = crumbs.findLastIndex(isConfigFileName);
  return crumbs.slice(file + 1).slice(-2);
}

/** The value of one file that a commit changed. The address of the only file can be empty. */
export function lastFileChange(
  path: string,
  commit: ApiCommit,
  changes: readonly PlacedChange[] | undefined
): FileChange {
  const own = changes?.filter((change) => change.path !== path && inside(change.path, path)) ?? [];
  // A value that is still there says more than one that is gone.
  const change = own.find(({ kind }) => kind !== 'removed') ?? own[0];
  return { commit, change, others: Math.max(0, own.length - 1) };
}
