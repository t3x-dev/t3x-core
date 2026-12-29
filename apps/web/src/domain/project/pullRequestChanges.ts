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
  isPresenceConflict,
  type MergeChoices,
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
