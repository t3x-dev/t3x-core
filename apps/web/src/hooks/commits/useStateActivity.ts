import type { ItemStatus } from '@/domain/format/itemStatus';
import { reviewState } from '@/domain/project/reviews';
import { useQuery } from '@/hooks/shared/useQuery';
import { listCommits } from '@/infrastructure/commits';
import { getProjectReviews } from '@/infrastructure/reviews';

/** One page of commits is enough for a count and a week of activity. */
export const COMMITS_READ = 100;

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/** The keys that State lists: the parts of each stored tree, or the keys of a plain value. */
function sectionKeys(side: unknown): string[] {
  if (!isObject(side)) return [];
  const content = isObject(side.content) ? side.content : side;
  if (!Array.isArray(content.trees)) return Object.keys(side);
  return content.trees
    .filter(isObject)
    .flatMap((tree) => [
      String(tree.key),
      ...(isObject(tree.slots) ? Object.keys(tree.slots) : []),
      ...(Array.isArray(tree.children)
        ? tree.children.filter(isObject).map((child) => String(child.key))
        : []),
    ]);
}

/** When the branch changed, and which sections have a review that is not finished. */
export function useStateActivity(projectId: string, branch: string | undefined, enabled: boolean) {
  const commits = useQuery({
    queryKey: ['state-activity', projectId, branch],
    queryFn: (signal) => listCommits(projectId, branch, COMMITS_READ, 0, signal, 'summary'),
    enabled,
  });
  const reviews = useQuery({
    queryKey: ['state-reviews', projectId],
    queryFn: (signal) => getProjectReviews(projectId, 'open', undefined, signal),
    enabled,
  });
  const sections = new Map<string, ItemStatus>();
  for (const review of reviews.data?.reviews ?? []) {
    const { status } = reviewState(review);
    if (!status || !review.change || (review.branch ?? 'main') !== (branch ?? 'main')) continue;
    // Reviews arrive newest first, so the newest one speaks for its section.
    for (const side of [review.change.before, review.change.after])
      for (const key of sectionKeys(side)) if (!sections.has(key)) sections.set(key, status);
  }
  return { times: commits.data?.map((commit) => commit.committed_at), sections };
}
