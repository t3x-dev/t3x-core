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
    /** The place in the parents, when the commit moved it. */
    before?: (commit: C, place: ValuePlace) => ValuePlace;
  }
): Promise<ValueOrigin<C>> {
  const value = valueAt(head, start);
  const merges: string[] = [];
  let commit = head;
  let place = start;
  for (let step = 0; step < LIMIT; step++) {
    const parents = await Promise.all(commit.parents.map(read));
    const at = before(commit, place);
    const earlier = parents.find((parent) =>
      equalValues(valueAt(parent, at) as MergeValue | undefined, value as MergeValue | undefined)
    );
    if (!earlier) return { kind: 'commit', commit, value, place, merges };
    if (earlier !== parents[0]) merges.push(commit.hash);
    commit = earlier;
    place = at;
  }
  return { kind: 'older', value };
}
