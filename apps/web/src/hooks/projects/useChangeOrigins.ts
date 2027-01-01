import {
  type ChangeOrigin,
  type ChangePlace,
  changePlace,
  findChangeOrigin,
  findStateOrigin,
} from '@/domain/project/changeOrigin';
import type { PullRequestChange } from '@/domain/project/pullRequestChanges';
import type { ApiPullRequestMergeReview } from '@/domain/project/pullRequestMergeReview';
import { useQuery } from '@/hooks/shared/useQuery';
import { listProjectPullRequests } from '@/infrastructure/pullRequests';
import { fetchCommitByHash } from '@/queries/commitByHash';
import type { ApiCommit } from '@/types/api';

export interface ChangeOrigins {
  place: ChangePlace;
  /** Left out when the branch never had a value here. */
  target?: ChangeOrigin;
  source?: ChangeOrigin;
}

/** The commit behind a value that State shows. */
export function useStateOrigin(
  head: ApiCommit,
  path: string,
  read: (hash: string, projectId: string) => Promise<ApiCommit>
) {
  return useQuery<ChangeOrigin>({
    queryKey: ['state-origin', head.project_id, head.hash, path],
    queryFn: () => findStateOrigin(head, path, (hash) => read(hash, head.project_id)),
    staleTime: 600_000,
  });
}

/**
 * The pull request whose merge brought a value in, when it is among the latest 100, and the merge
 * itself, which names the person who approved it.
 */
export function useApproval(projectId: string, merges: string[]) {
  const { data } = useQuery({
    queryKey: ['merged-pull-requests', projectId, merges[0]],
    queryFn: async (signal) =>
      (await listProjectPullRequests(projectId, { status: 'merged', limit: 100, signal }))
        .pull_requests,
    enabled: merges.length > 0,
    staleTime: 600_000,
  });
  const pullRequest = merges
    .toReversed()
    .flatMap((hash) => data?.find(({ merge_commit_id }) => merge_commit_id === hash) ?? [])
    .at(0);
  const hash = pullRequest?.merge_commit_id;
  const { data: merge } = useQuery({
    queryKey: ['merge-commit', projectId, hash],
    queryFn: () => fetchCommitByHash(hash as string, projectId),
    enabled: !!hash,
    staleTime: 600_000,
  });
  return pullRequest && { number: pullRequest.number, merge };
}

/** Finds the commit behind the value on each branch of a pull request. */
export function useChangeOrigins(
  projectId: string,
  review: Pick<ApiPullRequestMergeReview, 'source_commit_id' | 'target_commit_id'>,
  change: Pick<PullRequestChange, 'id' | 'before' | 'proposed' | 'base' | 'at'>
) {
  const { source_commit_id: source, target_commit_id: target } = review;
  return useQuery<ChangeOrigins>({
    queryKey: ['change-origins', projectId, source, target, change.id, change.at],
    queryFn: async () => {
      const pending = new Map<string, Promise<ApiCommit>>();
      const read = (hash: string) => {
        const known = pending.get(hash) ?? fetchCommitByHash(hash, projectId);
        pending.set(hash, known);
        return known;
      };
      const [ours, theirs] = await Promise.all([read(target), read(source)]);
      const place = changePlace(change.id, ours);
      const { at } = change;
      if (at) {
        const side = (head: ApiCommit, path: string, value: unknown) =>
          value === undefined ? undefined : findStateOrigin(head, path, read);
        const [own, other] = await Promise.all([
          side(ours, at.target, change.before),
          side(theirs, at.source, change.proposed),
        ]);
        return { place: { node: at.source, steps: [] }, target: own, source: other };
      }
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

/** The commit behind the value that a draft would replace. */
export function useBranchOrigin(
  base: { projectId: string; head: string } | undefined,
  path: string
) {
  return useQuery<ChangeOrigin>({
    queryKey: ['branch-origin', base?.projectId, base?.head, path],
    queryFn: async () => {
      if (!base) throw new Error('The draft has no base version.');
      const read = (hash: string) => fetchCommitByHash(hash, base.projectId);
      return findStateOrigin(await read(base.head), path, read);
    },
    enabled: !!base,
    staleTime: 600_000,
  });
}

/** Finds the commit behind the value of a field in both versions that History compares. */
export function useVersionOrigins(
  before: { head: ApiCommit; path: string } | undefined,
  after: { head: ApiCommit; path: string } | undefined
) {
  const side = (at?: { head: ApiCommit; path: string }) => at && [at.head.hash, at.path];
  return useQuery<{ before?: ChangeOrigin; after?: ChangeOrigin }>({
    queryKey: ['version-origins', side(before), side(after)],
    queryFn: async () => {
      const find = (at?: { head: ApiCommit; path: string }) =>
        at &&
        findStateOrigin(at.head, at.path, (hash) => fetchCommitByHash(hash, at.head.project_id));
      const [old, now] = await Promise.all([find(before), find(after)]);
      return { before: old, after: now };
    },
    staleTime: 600_000,
  });
}
