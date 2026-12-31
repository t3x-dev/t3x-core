import { useCallback, useState } from 'react';
import { formatUserFacingError } from '@/domain/format/errors';
import { createBranch, deleteBranch } from '@/infrastructure/branches';
import { ApiError } from '@/infrastructure/core';
import type { Branch } from '@/infrastructure/types';

export interface BranchToDelete {
  name: string;
  head: string | null;
  parent?: string | null;
}

export const branchToDelete = (branch: Branch): BranchToDelete => ({
  name: branch.name,
  head: branch.head_commit_hash ?? null,
  parent: branch.parent_branch,
});

/** Deletes a branch and brings it back. Both only move a name: every commit stays. */
export function useDeleteBranch(projectId: string) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async (action: () => Promise<unknown>, failed: string) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      return 'done' as const;
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === 'BRANCH_NOT_MERGED')
        return 'not_merged' as const;
      setError(formatUserFacingError(cause, failed));
      return 'failed' as const;
    } finally {
      setBusy(false);
    }
  }, []);

  return {
    busy,
    error,
    remove: ({ name, head }: BranchToDelete, unmerged = false) =>
      run(() => deleteBranch(projectId, name, head, unmerged), `${name} was not deleted.`),
    restore: ({ name, head, parent }: BranchToDelete) =>
      run(
        () => createBranch(projectId, name, parent ?? undefined, undefined, head ?? undefined),
        `${name} was not restored.`
      ),
  };
}
