import { chooseMerge } from '@t3x-dev/core/merge-choices';
import {
  type ApiPullRequestMergeReviewNode,
  contentOf,
  itemFieldIn,
} from '@/domain/project/pullRequestMergeReview';

/** The changes that the server lists for these sections. */
export const changesOf = (nodes: unknown[]) => {
  const sections = nodes as ApiPullRequestMergeReviewNode[];
  return chooseMerge(
    contentOf(sections, 'base'),
    contentOf(sections, 'source'),
    contentOf(sections, 'target'),
    {},
    itemFieldIn(sections)
  ).changes;
};

/** A merge review as the server sends it, from the sections that a test describes. */
export const withChanges = <T extends { nodes: unknown[] }>(review: T) => ({
  choices: null,
  ...review,
  changes: changesOf(review.nodes),
});

/** The id of the change at a place, for example `candidate/product` and `/title`. */
export const changeId = (node: string, path = '') => JSON.stringify([node, path]);
