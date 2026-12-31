import { useCallback } from 'react';
import { committedSchemaCheck, type SchemaCheck, schemaCheck } from '@/domain/project/schemaCheck';
import { useBranches } from '@/hooks/shared/useBranches';
import { useQuery } from '@/hooks/shared/useQuery';
import { getCommitTransitionView } from '@/infrastructure/commits';
import { fetchProjectCheck, fetchProjectChecks } from '@/queries/checks';
import { fetchCommitByHash } from '@/queries/commitByHash';

async function loadCommittedCheck(projectId: string, commit: string, signal: AbortSignal) {
  try {
    // The check is saved for the branch where the commit was decided.
    const { branch } = await fetchCommitByHash(commit, projectId);
    const view = await getCommitTransitionView(projectId, branch, commit, signal);
    return committedSchemaCheck(view, commit);
  } catch {
    // Without its evidence a version stays unchecked.
    return undefined;
  }
}

async function loadSchemaCheck(
  projectId: string,
  commit: string,
  signal: AbortSignal
): Promise<SchemaCheck> {
  const params = new URLSearchParams({ commit, limit: '100' });
  let cursor: string | null = null;
  while (true) {
    if (cursor) params.set('cursor', cursor);
    const page = await fetchProjectChecks(projectId, params.toString(), signal);
    const check = schemaCheck(page.records, commit);
    if (check.record) {
      // The list leaves findings out. Read them only when there is something to explain.
      if (check.status !== 'failed') return check;
      const record = await fetchProjectCheck(projectId, check.record.id, signal);
      return schemaCheck([record], commit);
    }
    if (!page.next_cursor || page.next_cursor === cursor)
      return (await loadCommittedCheck(projectId, commit, signal)) ?? check;
    cursor = page.next_cursor;
  }
}

/** The Schema check saved for the newest version of one branch. Reading never starts a check. */
export function useSchemaCheck(projectId: string, branch: string, enabled: boolean) {
  const branches = useBranches(projectId, enabled);
  const head = branches.branchHeads[branch] ?? null;
  const { data, error, refetch } = useQuery<SchemaCheck>({
    queryKey: ['schema-check', projectId, head],
    enabled: enabled && Boolean(head),
    staleTime: 5_000,
    queryFn: (signal) => loadSchemaCheck(projectId, head ?? '', signal),
  });
  const { refresh: refreshBranches } = branches;
  const refresh = useCallback(() => {
    void refreshBranches();
    refetch();
  }, [refreshBranches, refetch]);
  const failed = Boolean(branches.error || error);
  return { head, check: failed ? null : data, failed, refresh };
}
