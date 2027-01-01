import { equalValues, hasOwn, type MergeValue } from './three-way';
import type { TreeNode } from './types';

/** A place that means the same in every version, also when list items moved. */
export interface ValuePlace {
  node: string;
  steps: Array<string | { key: string }>;
  /** The list item that was added or removed, as the merge names it. */
  item?: string;
}

/** The parts of a commit that tell where a value comes from. */
export interface OriginCommit {
  hash: string;
  parents: string[];
}

/** Where a value came from: the commit that gave it, or how far the search looked. */
export type ValueOrigin<C extends OriginCommit = OriginCommit> =
  | {
      kind: 'commit';
      commit: C;
      value: unknown;
      /** The place in that commit. A later move can have given it another path. */
      place: ValuePlace;
      /** The merges that carried the value here, the earliest one last. */
      merges: string[];
    }
  | { kind: 'older'; value: unknown };

const LIMIT = 50;

const record = (value: unknown) =>
  value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : undefined;

function section(trees: TreeNode[], path: string): TreeNode | undefined {
  let nodes = trees;
  let found: TreeNode | undefined;
  for (const key of path.split('/')) {
    found = nodes.find((node) => node.key === key);
    if (!found) return undefined;
    nodes = found.children ?? [];
  }
  return found;
}

/** Reads the value at a place. `undefined` means that it is not there. */
export function valueAtPlace(trees: TreeNode[], { node, steps, item }: ValuePlace): unknown {
  const found = section(trees, node);
  if (!found || !steps.length) return found;
  let at: unknown = found.slots;
  for (const step of steps) {
    if (typeof step === 'string') {
      const holder = record(at);
      at = holder && hasOwn(holder, step) ? holder[step] : undefined;
    } else at = Array.isArray(at) ? at.find((entry) => record(entry)?.key === step.key) : undefined;
  }
  if (item === undefined) return at;
  const name: unknown = JSON.parse(item);
  return Array.isArray(at)
    ? at.find((entry) =>
        typeof name === 'string' ? entry === name : record(entry)?.key === record(name)?.key
      )
    : undefined;
}

const same = (left: unknown, right: unknown) =>
  equalValues(left as MergeValue | undefined, right as MergeValue | undefined);

/** The entry of an older list that is this item: the same one, or the one with the same key. */
function indexInOlder(item: unknown, older: unknown[]) {
  const equal = older.findIndex((other) => same(other, item));
  const key = record(item)?.key;
  return equal >= 0 || typeof key !== 'string'
    ? equal
    : older.findIndex((other) => record(other)?.key === key);
}

/**
 * Where an entry was one version earlier. `moved` is its place after following the recorded moves,
 * and an item of a list may have had another number. This is the one rule that says whether an
 * entry is still the same one. Returns null when its value was not there before.
 */
export function earlierPlace(
  place: readonly string[],
  moved: readonly string[],
  now: (place: readonly string[]) => unknown,
  before: (place: readonly string[]) => unknown
): string[] | null {
  const value = now(place);
  if (value === undefined) return null;
  const lead = moved.length - place.length;
  const at = [...moved];
  for (let end = 1; end <= place.length; end++) {
    if (end + lead < 1) continue;
    if (same(before(at), value)) return at;
    const list = now(place.slice(0, end - 1));
    const older = before(at.slice(0, end - 1 + lead));
    if (!Array.isArray(list) || !Array.isArray(older)) continue;
    const index = indexInOlder(list[Number(place[end - 1])], older);
    if (index < 0) return null;
    at[end - 1 + lead] = String(index);
  }
  return same(before(at), value) ? at : null;
}

/**
 * Follows a value back to the commit that gave it. A merge that only took the value over leads on
 * to the branch where it was written.
 */
export async function findValueOrigin<C extends OriginCommit>(
  head: C,
  start: ValuePlace,
  {
    read,
    valueAt,
    before = (_, place) => place,
  }: {
    read: (hash: string) => Promise<C>;
    valueAt: (commit: C, place: ValuePlace) => unknown;
    /** The place in a parent, when the commit moved it. */
    before?: (commit: C, place: ValuePlace, parent: C) => ValuePlace;
  }
): Promise<ValueOrigin<C>> {
  const value = valueAt(head, start);
  const merges: string[] = [];
  let commit = head;
  let place = start;
  for (let step = 0; step < LIMIT; step++) {
    const parents = await Promise.all(commit.parents.map(read));
    const child = commit;
    const from = parents
      .map((parent) => ({ parent, at: before(child, place, parent) }))
      .find(({ parent, at }) => same(valueAt(parent, at), value));
    if (!from) return { kind: 'commit', commit, value, place, merges };
    if (from.parent !== parents[0]) merges.push(commit.hash);
    commit = from.parent;
    place = from.at;
  }
  return { kind: 'older', value };
}
