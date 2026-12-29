import type { WorkspaceAuthoringAction, WorkspaceCommitChanges } from '@t3x-dev/api-client';
import type { TreeNode } from '@t3x-dev/core';
import { authoringSemanticPath } from '@/domain/workspaces/authoringSemanticPath';
import type { ApiCommit } from '@/types/api';
import { pointerSteps } from './pullRequestMergeReview';
import { serializeStateNodeHistoryValue } from './stateNodeHistory';

/** A place that means the same in every version, also when list items moved. */
export interface ChangePlace {
  node: string;
  steps: Array<string | { key: string }>;
  /** The list item that was added or removed, as the merge names it. */
  item?: string;
}

/** Where a value came from: the commit that gave it, or how far T3X looked. */
export type ChangeOrigin =
  | { kind: 'commit'; commit: ApiCommit; value: unknown }
  | { kind: 'older'; value: unknown };

const LIMIT = 50;
const record = (value: unknown) =>
  value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : undefined;
const same = (left: unknown, right: unknown) =>
  left === undefined || right === undefined
    ? left === right
    : serializeStateNodeHistoryValue(left) === serializeStateNodeHistoryValue(right);

function section(commit: ApiCommit, path: string): TreeNode | undefined {
  if (commit.contentUnavailable) throw new Error('The content of an earlier commit is missing.');
  let nodes = (commit.content as { trees?: TreeNode[] }).trees ?? [];
  let found: TreeNode | undefined;
  for (const key of path.split('/')) {
    found = nodes.find((node) => node.key === key);
    if (!found) return undefined;
    nodes = found.children ?? [];
  }
  return found;
}

/** Reads the place of a change. A list position counts in the target branch, so it needs its head. */
export function changePlace(id: string, target: ApiCommit): ChangePlace {
  const [node, path, item] = JSON.parse(id) as [string, string, string?];
  let at: unknown = section(target, node)?.slots;
  const steps = pointerSteps(path).map((step) => {
    const list = Array.isArray(at);
    at = record(at)?.[step];
    const key = list ? record(at)?.key : undefined;
    return typeof key === 'string' ? { key } : step;
  });
  return { node, steps, ...(item === undefined ? {} : { item }) };
}

export function valueAtPlace(commit: ApiCommit, { node, steps, item }: ChangePlace): unknown {
  const found = section(commit, node);
  if (!found) return undefined;
  if (!steps.length) return found;
  let at: unknown = found.slots;
  for (const step of steps) {
    if (typeof step === 'string') {
      const holder = record(at);
      at = holder && Object.hasOwn(holder, step) ? holder[step] : undefined;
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
export async function findChangeOrigin(
  head: ApiCommit,
  place: ChangePlace,
  read: (hash: string) => Promise<ApiCommit>
): Promise<ChangeOrigin> {
  const value = valueAtPlace(head, place);
  let commit = head;
  for (let step = 0; step < LIMIT; step++) {
    const parents = await Promise.all(commit.parents.map(read));
    const earlier = parents.find((parent) => same(valueAtPlace(parent, place), value));
    if (!earlier) return { kind: 'commit', commit, value };
    commit = earlier;
  }
  return { kind: 'older', value };
}

/** The recorded edit that led to the value, when the commit was written in a Workspace. */
export function originAction(
  data: WorkspaceCommitChanges | undefined,
  place: ChangePlace
): WorkspaceAuthoringAction | undefined {
  if (data?.source !== 'authoring') return undefined;
  const path = [
    place.node,
    ...place.steps.map((step) => (typeof step === 'string' ? step : `[key=${step.key}]`)),
  ].join('/');
  const holds = (value: unknown) =>
    Array.isArray(value) &&
    value.some((entry) => {
      const key = record(entry)?.key;
      const name =
        typeof entry === 'string' ? entry : typeof key === 'string' ? { key } : undefined;
      return name !== undefined && JSON.stringify(name) === place.item;
    });
  const matches = data.actions.filter(({ cards }) =>
    cards.some((card) => {
      const at = authoringSemanticPath(card.path);
      if (!at || !(`${path}/`.startsWith(`${at}/`) || `${at}/`.startsWith(`${path}/`)))
        return false;
      // The same list can be edited more than once. Only one edit brought or removed this item.
      return place.item === undefined || at !== path || holds(card.before) !== holds(card.after);
    })
  );
  return matches.toSorted((left, right) => right.action.sequence - left.action.sequence)[0]?.action;
}
