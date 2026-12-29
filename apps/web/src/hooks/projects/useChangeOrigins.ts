import {
  type ChangeOrigin,
  type ChangePlace,
  changePlace,
  findChangeOrigin,
} from '@/domain/project/changeOrigin';
import type { PullRequestChange } from '@/domain/project/pullRequestChanges';
import type { ApiPullRequestMergeReview } from '@/domain/project/pullRequestMergeReview';
import { useQuery } from '@/hooks/shared/useQuery';
import { fetchCommitByHash } from '@/queries/commitByHash';
import type { ApiCommit } from '@/types/api';

export interface ChangeOrigins {
  place: ChangePlace;
  /** Left out when the branch never had a value here. */
  target?: ChangeOrigin;
  source?: ChangeOrigin;
}

/** Finds the commit behind the value on each branch of a pull request. */
export function useChangeOrigins(
  projectId: string,
  review: Pick<ApiPullRequestMergeReview, 'source_commit_id' | 'target_commit_id'>,
  change: Pick<PullRequestChange, 'id' | 'before' | 'proposed' | 'base'>
) {
  const { source_commit_id: source, target_commit_id: target } = review;
  return useQuery<ChangeOrigins>({
    queryKey: ['change-origins', projectId, source, target, change.id],
    queryFn: async () => {
      const pending = new Map<string, Promise<ApiCommit>>();
      const read = (hash: string) => {
        const known = pending.get(hash) ?? fetchCommitByHash(hash, projectId);
        pending.set(hash, known);
        return known;
      };
      const [ours, theirs] = await Promise.all([read(target), read(source)]);
      const place = changePlace(change.id, ours);
      const find = (head: ApiCommit, value: unknown) =>
        value === undefined && change.base === undefined
          ? undefined
          : findChangeOrigin(head, place, read);
      const [ownSide, otherSide] = await Promise.all([
        find(ours, change.before),
        find(theirs, change.proposed),
      ]);
      return { place, target: ownSide, source: otherSide };
    },
    // Commits never change.
    staleTime: 600_000,
  });
}
