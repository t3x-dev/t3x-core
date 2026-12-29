import {
  type ChangeKind,
  changeCrumbs,
  displayName,
  type NamedChange,
} from '@/domain/changes/changePresentation';
import {
  type ApiPullRequestMergeReview,
  type ApiPullRequestMergeReviewNode,
  changedSlots,
  chosenSlotValue,
  isLeftOut,
  isPresenceConflict,
  type MergeChoices,
  newItemPath,
} from './pullRequestMergeReview';

export interface PullRequestChange extends NamedChange {
  key: string;
  path: string;
  /** Left out when the whole item was removed on one branch and edited on the other. */
  field?: string;
  before?: unknown;
  after?: unknown;
  /** Both branches changed this and nobody chose a value. `after` is what the PR proposes. */
  undecided: boolean;
}

const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);

/** The names a person gave, in place of the stored path. */
export function nodeCrumbs(node: ApiPullRequestMergeReviewNode) {
  const crumbs = changeCrumbs(node.path);
  const title = node.slots.find(({ key }) => key === 'title');
  const name = title?.merged ?? title?.source ?? title?.target;
  if (typeof name === 'string' && name.trim()) crumbs[crumbs.length - 1] = name.trim();
  return crumbs;
}

const fields = (node: ApiPullRequestMergeReviewNode, side: 'source' | 'target') =>
  node.presence[side]
    ? Object.fromEntries(
        node.slots.flatMap((slot) => (slot[side] === undefined ? [] : [[slot.key, slot[side]]]))
      )
    : undefined;

const kindOf = (before: unknown, after: unknown): ChangeKind =>
  before === undefined ? 'added' : after === undefined ? 'removed' : 'edited';

/** What merging does to the target branch. An edit made only on the target is not one of these. */
export function pullRequestChanges(
  review: Pick<ApiPullRequestMergeReview, 'nodes'>,
  choices: MergeChoices = {}
): PullRequestChange[] {
  const rows = review.nodes.flatMap((node): PullRequestChange[] => {
    if (node.status === 'target_only') return [];
    if (node.status === 'source_only' && isLeftOut(node.path, choices)) return [];
    const place = nodeCrumbs(node);
    const choice = choices[node.path];
    if (isPresenceConflict(node)) {
      if (choice?.node === 'target') return [];
      const before = fields(node, 'target');
      const after = fields(node, 'source');
      return [
        {
          key: node.path,
          path: node.path,
          crumbs: place,
          kind: kindOf(before, after),
          before,
          after,
          undecided: !choice?.node,
        },
      ];
    }
    return changedSlots(node).flatMap((slot) => {
      const { resolved, value } = chosenSlotValue(slot, choice?.slots[slot.key]);
      const after = resolved ? value : slot.source;
      if (resolved && same(slot.target, after)) return [];
      return [
        {
          key: JSON.stringify([node.path, slot.key]),
          path: node.path,
          field: slot.key,
          crumbs: [...place, displayName(slot.key)],
          kind: kindOf(slot.target, after),
          before: slot.target,
          after,
          undecided: !resolved,
        },
      ];
    });
  });
  // What still needs a person comes first.
  return rows.sort((left, right) => Number(right.undecided) - Number(left.undecided));
}

/** `open` waits for a person. `own` is a value that a reviewer wrote. */
export type ChangeDecision = 'open' | 'approved' | 'kept' | 'own';

export interface DecidableChange extends Omit<PullRequestChange, 'undecided'> {
  /** Both branches changed this, so the merge waits for a decision. */
  conflict: boolean;
  /** Left out when the merge engine cannot refuse this change on its own. */
  decision?: ChangeDecision;
}

/** An item that only the PR branch has, with everything inside it. */
function newItem(nodes: readonly ApiPullRequestMergeReviewNode[], path: string) {
  const value: Record<string, unknown> = {};
  for (const node of nodes) {
    if (node.path !== path && !node.path.startsWith(`${path}/`)) continue;
    let at = value;
    for (const part of node.path.slice(path.length).split('/').filter(Boolean))
      at = (at[part] ??= {}) as Record<string, unknown>;
    for (const slot of node.slots) if (slot.source !== undefined) at[slot.key] = slot.source;
  }
  return value;
}

/**
 * Every change of the PR as one thing to approve or not. A refused change stays in the list and in
 * its place, so a press never moves the next button.
 */
export function decidableChanges(
  review: Pick<ApiPullRequestMergeReview, 'nodes'>,
  choices: MergeChoices = {}
): DecidableChange[] {
  const items = review.nodes.flatMap((node): DecidableChange[] => {
    const { path } = node;
    const choice = choices[path];
    if (node.status === 'target_only') return [];
    if (node.status === 'source_only') {
      if (newItemPath(review, path) !== path) return [];
      return [
        {
          key: path,
          path,
          crumbs: nodeCrumbs(node),
          kind: 'added',
          after: newItem(review.nodes, path),
          conflict: false,
          decision: isLeftOut(path, choices) ? 'kept' : 'approved',
        },
      ];
    }
    if (isPresenceConflict(node)) {
      const before = fields(node, 'target');
      const after = fields(node, 'source');
      return [
        {
          key: path,
          path,
          crumbs: nodeCrumbs(node),
          kind: kindOf(before, after),
          before,
          after,
          conflict: true,
          decision: !choice?.node ? 'open' : choice.node === 'source' ? 'approved' : 'kept',
        },
      ];
    }
    return changedSlots(node).flatMap((slot): DecidableChange[] => {
      const picked = choice?.slots[slot.key];
      const after = slot.conflict
        ? picked?.kind === 'custom'
          ? chosenSlotValue(slot, picked).value
          : slot.source
        : slot.merged;
      if (!slot.conflict && same(slot.target, after)) return [];
      return [
        {
          key: JSON.stringify([path, slot.key]),
          path,
          field: slot.key,
          crumbs: [...nodeCrumbs(node), displayName(slot.key)],
          kind: kindOf(slot.target, after),
          before: slot.target,
          after,
          conflict: slot.conflict,
          ...(slot.conflict
            ? {
                decision: !picked
                  ? 'open'
                  : picked.kind === 'custom'
                    ? 'own'
                    : picked.kind === 'source'
                      ? 'approved'
                      : 'kept',
              }
            : {}),
        },
      ];
    });
  });
  const order = ({ conflict, decision }: DecidableChange) => (conflict ? 0 : decision ? 1 : 2);
  return items.sort((left, right) => order(left) - order(right));
}
