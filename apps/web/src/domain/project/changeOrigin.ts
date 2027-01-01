import type { WorkspaceAuthoringAction, WorkspaceCommitChanges } from '@t3x-dev/api-client';
import type { TreeNode } from '@t3x-dev/core';
import {
  findValueOrigin,
  type ValueOrigin,
  type ValuePlace,
  valueAtPlace,
} from '@t3x-dev/core/value-origin';
import { authoringSemanticPath } from '@/domain/workspaces/authoringSemanticPath';
import type { ApiCommit } from '@/types/api';
import { pointerSteps } from './pullRequestMergeReview';
import { earlierStatePath, stateAddress } from './stateNodeHistory';
import { indexStatePointValues, readStatePointValue } from './stateViewModel';

export type ChangePlace = ValuePlace;
export type ChangeOrigin = ValueOrigin<ApiCommit>;

const record = (value: unknown) =>
  value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : undefined;

function treesOf(commit: ApiCommit): TreeNode[] {
  if (commit.contentUnavailable) throw new Error('The content of an earlier commit is missing.');
  return (commit.content as { trees?: TreeNode[] }).trees ?? [];
}

/** Reads the place of a change. A list position counts in the target branch, so it needs its head. */
export function changePlace(id: string, target: ApiCommit): ChangePlace {
  const [node, path, item] = JSON.parse(id) as [string, string, string?];
  const section = valueAtPlace(treesOf(target), { node, steps: [] });
  let at: unknown = record(section)?.slots;
  const steps = pointerSteps(path).map((step) => {
    const list = Array.isArray(at);
    at = record(at)?.[step];
    const key = list ? record(at)?.key : undefined;
    return typeof key === 'string' ? { key } : step;
  });
  return { node, steps, ...(item === undefined ? {} : { item }) };
}

type Read = (hash: string) => Promise<ApiCommit>;

/** Where the value of a pull request change comes from. */
export const findChangeOrigin = (head: ApiCommit, place: ChangePlace, read: Read) =>
  findValueOrigin(head, place, {
    read,
    valueAt: (commit, at) => valueAtPlace(treesOf(commit), at),
  });

/** Where a value shown in State comes from, also through moves and renames. */
export const findStateOrigin = (head: ApiCommit, path: string, read: Read) =>
  findValueOrigin(
    head,
    { node: stateAddress(path), steps: [] },
    {
      read,
      valueAt: (commit, { node }) =>
        treesOf(commit) && readStatePointValue(commit.content, node).value,
      before: (commit, at, parent) => ({
        ...at,
        node:
          earlierStatePath(
            commit,
            at.node,
            indexStatePointValues(commit.content),
            indexStatePointValues(parent.content)
          ) ?? at.node,
      }),
    }
  );

/** The path of a place, as Schema rules and recorded edits name it. */
export const placePath = ({ node, steps }: ChangePlace) =>
  [node, ...steps.map((step) => (typeof step === 'string' ? step : `[key=${step.key}]`))].join('/');

/** The recorded edit that led to the value, when the commit was written in a Workspace. */
export function originAction(
  data: WorkspaceCommitChanges | undefined,
  place: ChangePlace
): WorkspaceAuthoringAction | undefined {
  if (data?.source !== 'authoring') return undefined;
  const path = stateAddress(placePath(place));
  const holds = (value: unknown) =>
    Array.isArray(value) &&
    value.some((entry) => {
      const key = record(entry)?.key;
      const name =
        typeof entry === 'string' ? entry : typeof key === 'string' ? { key } : undefined;
      return name !== undefined && JSON.stringify(name) === place.item;
    });
  // A project can record an edit as its whole document, so compare the value itself.
  const inside = (whole: unknown) => {
    const trees = (Array.isArray(whole) ? whole : (record(whole)?.trees ?? [])) as TreeNode[];
    const value = place.steps.length
      ? valueAtPlace(trees, { node: place.node, steps: place.steps })
      : readStatePointValue({ trees }, place.node).value;
    return place.item === undefined ? JSON.stringify(value) : holds(value);
  };
  const matches = data.actions.filter(({ cards }) =>
    cards.some((card) => {
      if (/^content(?:\/trees)?$/.test(card.path))
        return inside(card.before) !== inside(card.after);
      const at = stateAddress(authoringSemanticPath(card.path) ?? card.path);
      if (!(`${path}/`.startsWith(`${at}/`) || `${at}/`.startsWith(`${path}/`))) return false;
      // The same list can be edited more than once. Only one edit brought or removed this item.
      return place.item === undefined || at !== path || holds(card.before) !== holds(card.after);
    })
  );
  return matches.toSorted((left, right) => right.action.sequence - left.action.sequence)[0]?.action;
}
