import { createRepositorySemanticState } from '@t3x-dev/core';
import { useQuery } from '@/hooks/shared/useQuery';
import { fetchCommitByHash } from '@/queries/commitByHash';

// Browse a specific commit without constructing or persisting a Workspace draft.
export function useCommittedContent(projectId: string, hash: string) {
  return useQuery({
    queryKey: ['workspace-committed-content', projectId, hash],
    queryFn: async () => {
      const commit = await fetchCommitByHash(hash, projectId);
      if (commit.project_id !== projectId || commit.hash !== hash)
        throw new Error('Commit does not match the selected version.');
      if (commit.contentUnavailable || !commit.content)
        throw new Error('Content unavailable for this version.');
      return createRepositorySemanticState(commit.content).value;
    },
  });
}
