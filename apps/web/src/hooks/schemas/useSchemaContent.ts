import { useCommitByHash } from '@/hooks/commits/useCommitByHash';
import { useQuery } from '@/hooks/shared/useQuery';

export function useSchemaContent(projectId: string, digest: string | null) {
  const { loadCommit } = useCommitByHash();
  return useQuery({
    queryKey: ['schema-uses', projectId, digest],
    enabled: !!digest,
    queryFn: async () => {
      const commit = await loadCommit(digest!, projectId);
      if (commit.hash !== digest || commit.project_id !== projectId || commit.contentUnavailable)
        throw new Error('Content for this commit is unavailable.');
      return commit;
    },
  });
}
