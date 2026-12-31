import { reviewedSchema } from '@/domain/diff/committedSchemaDiff';
import type { ApiPullRequestMergeReview } from '@/domain/project/pullRequestMergeReview';
import { useQuery } from '@/hooks/shared/useQuery';
import { getCommitChanges } from '@/infrastructure/commits';
import { fetchProjectPullRequestMergeReview } from '@/queries/projectPullRequests';

/** What the source branch did to the schema since both branches were the same. */
async function readSchema(projectId: string, review: ApiPullRequestMergeReview) {
  const changes = review.schema_merge?.changes ?? [];
  const base = review.merge_base_commit_id;
  if (!changes.length || !base) return { total: changes.length };
  const read = (hash: string) =>
    getCommitChanges(projectId, hash).then(({ schemaReview }) => schemaReview?.draft);
  const [before, after] = await Promise.all([base, review.source_commit_id].map(read)).catch(
    // The number of changes is still true, so the content does not wait for the rules.
    () => []
  );
  return reviewedSchema({ base: before, draft: after, changes });
}

/** The comparison of a pull request, to read only. A newer version of it is read again. */
export function useMergeReview(projectId: string, number: string | null, version: string) {
  return useQuery({
    queryKey: ['merge-review', projectId, number, version],
    queryFn: async () => {
      const review = await fetchProjectPullRequestMergeReview(projectId, Number(number));
      return { review, schema: await readSchema(projectId, review) };
    },
    enabled: !!number,
    staleTime: 60_000,
  });
}
