import type { TreeNode } from '@t3x-dev/core';
import {
  type ChangeKind,
  changeCrumbs,
  displayName,
  type NamedChange,
} from '@/domain/changes/changePresentation';
import { valueText } from '@/domain/format/valueText';
import {
  type ApiPullRequestMergeReview,
  type ApiPullRequestMergeReviewNode,
  type MergeChoice,
  type MergeChoices,
  pointerSteps,
} from './pullRequestMergeReview';
import { withMoves } from './pullRequestMoves';

/**
 * `open` waits for a person. `included` goes in without a conflict, and nobody has answered it yet.
 * `reviewed` goes in, and a person said so. `kept` answers a conflict with the value of the
 * target branch, and `own` with a value that a person wrote.
 */
export type ChangeDecision = 'open' | 'included' | 'reviewed' | 'kept' | 'own';

/** One change of a pull request. A review is about the change, never about the person. */
export interface PullRequestChange extends NamedChange {
  id: string;
  /** Names the change in words for a screen reader. No other change has the same name. */
  name: string;
  /** The section that holds the change. */
  path: string;
  /** Left out when the change is the whole section. */
  field?: string;
  /** What the target branch has now. */
  before?: unknown;
  /** What the merge gives, or the value that a reviewer wrote. */
  after?: unknown;
  /** What the pull request proposes. */
  proposed?: unknown;
  /** The value that both branches started from. */
  base?: unknown;
  /** Both branches changed this, so the merge waits for a decision. */
  conflict: boolean;
  decision: ChangeDecision;
  /** The address of a moved entry on each branch, because they differ. */
  at?: { target: string; source: string };
  /** What a moved or renamed entry held at its old place. */
  held?: unknown;
}

/** The names a person gave, in place of the stored path. */
export function nodeCrumbs(node: ApiPullRequestMergeReviewNode) {
  const crumbs = changeCrumbs(node.path);
  const title = node.slots.find(({ key }) => key === 'title');
  const name = title?.merged ?? title?.source ?? title?.target;
  if (typeof name === 'string' && name.trim()) crumbs[crumbs.length - 1] = name.trim();
  return crumbs;
}

const kindOf = (before: unknown, after: unknown): ChangeKind =>
  before === undefined ? 'added' : after === undefined ? 'removed' : 'edited';

/** A whole section with everything inside it, without the stored envelope. */
function sectionValue(section: unknown): unknown {
  if (section === undefined) return undefined;
  const { slots, children } = section as TreeNode;
  return {
    ...slots,
    ...Object.fromEntries(children.map((child) => [child.key, sectionValue(child)])),
  };
}

/** Names each step inside a field. A list item goes by its name, or else by its position. */
function innerCrumbs(
  field: unknown,
  path: string,
  steps: string[],
  named: Record<string, string> = {}
) {
  let at = field;
  const pointer = path.split('/');
  return steps.map((step, index) => {
    // Everything before this step is the address of the list or group that holds it.
    const name = named[pointer.slice(0, index + 2).join('/')];
    const list = Array.isArray(at);
    at = at !== null && typeof at === 'object' ? (at as Record<string, unknown>)[step] : undefined;
    if (!list) return displayName(step);
    const item = at as Record<string, unknown> | null | undefined;
    const key = (name && item?.[name]) ?? item?.key;
    return typeof key === 'string' || typeof key === 'number'
      ? displayName(String(key))
      : displayName(`[${step}]`);
  });
}

const decided = (choice: MergeChoice | undefined, conflict: boolean): ChangeDecision => {
  if (choice === undefined) return conflict ? 'open' : 'included';
  return choice === 'source' ? 'reviewed' : choice === 'target' ? 'kept' : 'own';
};

/**
 * Every change that the pull request makes to the target branch, conflicts first. A change that
 * is not used stays in the list and in its place, so a press never moves the next button.
 */
export function pullRequestChanges(
  review: Pick<ApiPullRequestMergeReview, 'nodes' | 'changes' | 'moves'>,
  choices: MergeChoices = {}
): PullRequestChange[] {
  const nodes = new Map(review.nodes.map((node) => [node.path, node]));
  const proposed = review.changes.filter(({ from }) => from !== 'target');
  const places = proposed.map(({ node, path }) => node + path);
  const items = proposed.map((change): PullRequestChange => {
    const node = nodes.get(change.node);
    const [field, ...inner] = pointerSteps(change.path);
    const value = change.path ? (side: unknown) => side : sectionValue;
    const choice = choices[change.id];
    const before = value(change.target);
    const proposal = value(change.source);
    const after = typeof choice === 'object' ? choice.value : proposal;
    const place = change.node + change.path;
    const slot = node?.slots.find(({ key }) => key === field);
    const several = places.indexOf(place) !== places.lastIndexOf(place);
    return {
      id: change.id,
      name:
        place.replaceAll('/', '.') +
        (several ? `: ${valueText(change.source ?? change.target)}` : ''),
      path: change.node,
      ...(field === undefined ? {} : { field }),
      crumbs: [
        ...(node ? nodeCrumbs(node) : changeCrumbs(change.node)),
        ...(field === undefined
          ? []
          : [
              displayName(field),
              ...innerCrumbs(slot?.target ?? slot?.source, change.path, inner, node?.item_fields),
              ...(change.item === undefined ? [] : [displayName(String(change.item))]),
            ]),
      ],
      kind: kindOf(before, after),
      before,
      after,
      proposed: proposal,
      base: value(change.base),
      conflict: change.conflict,
      decision: decided(choice, change.conflict),
    };
  });
  return withMoves(items, review.moves).sort(
    (left, right) => Number(right.conflict) - Number(left.conflict)
  );
}

/** The changes that a place in the comparison belongs to. A whole section covers all inside it. */
export const changesAt = (changes: PullRequestChange[], path: string, field?: string) =>
  changes.filter((change) =>
    change.field === undefined
      ? `${path}/`.startsWith(`${change.path}/`)
      : change.path === path && (field === undefined || change.field === field)
  );
