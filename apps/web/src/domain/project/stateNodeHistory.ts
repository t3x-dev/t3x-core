import { earlierPlace } from '@t3x-dev/core/value-origin';
import * as yaml from 'js-yaml';
import type { StructuredDiffKind } from '@/domain/diff/structuredStateDiff';
import { readStatePointValue } from '@/domain/project/stateViewModel';
import type { ApiCommit } from '@/types/api';

export interface StateNodeHistoryValue {
  exists: boolean;
  value?: unknown;
  text: string;
}

export interface StateNodeHistoryEntry {
  commit: ApiCommit;
  parentHash: string | null;
  kind: StructuredDiffKind;
  /** The path at this revision. A later move can have given it another one. */
  path: string;
  /** The written path before this revision moved it. */
  movedFrom?: { path: string; written: string; to: string };
  before: StateNodeHistoryValue;
  after: StateNodeHistoryValue;
}

/** State addresses join the written path and its dotted names with slashes. */
export function stateAddress(path: string): string {
  return path
    .trim()
    .replace(/^\/+/, '')
    .replace(/\.+/g, '/')
    .replace(/\/{2,}/g, '/')
    .replace(/\/$/, '');
}

/** Follow the moves recorded with a revision back to the path its first parent used. */
export function movedStatePath(commit: ApiCommit, path: string) {
  let current = path;
  let moved: { path: string; written: string; to: string } | undefined;
  for (const move of [...(commit.moves ?? [])].reverse()) {
    const to = stateAddress(move.to);
    if (current !== to && !current.startsWith(`${to}/`)) continue;
    current = `${stateAddress(move.from)}${current.slice(to.length)}`;
    moved = { path: current, written: move.from, to: moved?.to ?? move.to };
  }
  return moved && current !== path ? moved : undefined;
}

type PointValues = ReadonlyMap<string, { value: unknown } | null>;

/**
 * The address a value had in the parent, or null when this revision wrote it. It follows recorded
 * moves and items that changed their number in a list, with the rule the server uses too.
 */
export function earlierStatePath(
  commit: ApiCommit,
  path: string,
  now: PointValues,
  before: PointValues
): string | null {
  const read = (values: PointValues) => (at: readonly string[]) => values.get(at.join('/'))?.value;
  const moved = movedStatePath(commit, path)?.path ?? path;
  return (
    earlierPlace(path.split('/'), moved.split('/'), read(now), read(before))?.join('/') ?? null
  );
}

export function serializeStateNodeHistoryValue(value: unknown): string {
  return yaml.dump(value, { sortKeys: true, noRefs: true, lineWidth: -1 }).trimEnd();
}

function valueAt(commit: ApiCommit | null, path: string): StateNodeHistoryValue {
  const node = commit ? readStatePointValue(commit.content, path) : { exists: false };
  return {
    exists: node.exists,
    ...(node.exists && { value: node.value }),
    text: node.exists ? serializeStateNodeHistoryValue(node.value) : '',
  };
}

export function stateNodeHistoryEntry(
  commit: ApiCommit,
  parent: ApiCommit | null,
  path: string
): StateNodeHistoryEntry | null {
  const after = valueAt(commit, path);
  const origin = after.exists && parent ? movedStatePath(commit, path) : undefined;
  const earlier = origin ? valueAt(parent, origin.path) : undefined;
  const movedFrom = earlier?.exists ? origin : undefined;
  const before = movedFrom ? earlier! : valueAt(parent, path);
  if (!movedFrom && before.exists === after.exists && before.text === after.text) return null;
  return {
    commit,
    path,
    ...(movedFrom ? { movedFrom } : {}),
    parentHash: parent?.hash ?? null,
    kind: !before.exists ? 'added' : !after.exists ? 'removed' : 'modified',
    before,
    after,
  };
}
