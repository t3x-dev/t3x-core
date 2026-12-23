import type { CheckRecord } from '@/domain/project/checks';
import { checkedStateFields, checkedStateHash } from '@/domain/project/runNavigation';
import { useQuery } from '@/hooks/shared/useQuery';
import { fetchCommitByHash } from '@/queries/commitByHash';

export function useRunFields(
  record: CheckRecord,
  projectId: string,
  repositoryPath: string | undefined,
  hasPaths: boolean
) {
  const hash = hasPaths ? checkedStateHash(record, projectId) : undefined;
  const { data, error } = useQuery({
    queryKey: ['run-fields', projectId, hash, repositoryPath],
    enabled: Boolean(hash),
    queryFn: async () =>
      hash
        ? checkedStateFields(
            await fetchCommitByHash(hash, projectId),
            projectId,
            hash,
            repositoryPath
          )
        : undefined,
  });
  return !error && hash ? data : undefined;
}
