/**
 * useCommitsList — imperative commits-list loader (per-project, per-branch).
 */

import { useCallback } from 'react';
import { fetchCommits } from '@/infrastructure/commits';

export function useCommitsList() {
  const loadCommits = useCallback(
    async (
      projectId: string,
      branch?: string,
      limit?: number,
      offset?: number,
      signal?: AbortSignal
    ) => fetchCommits(projectId, branch, limit, offset, signal),
    []
  );
  return { loadCommits };
}
