import { useRef } from 'react';
import type { ChangeOrigin } from '@/domain/project/changeOrigin';
import { findRuleOrigin, type RuledCommit, recordedRules } from '@/domain/schemas/ruleOrigin';
import { useQuery } from '@/hooks/shared/useQuery';
import { getCommitChanges } from '@/infrastructure/commits';
import { fetchCommitByHash } from '@/queries/commitByHash';
import type { ApiCommit } from '@/types/api';

async function readRules(hash: string, projectId: string): Promise<RuledCommit> {
  const [commit, changes] = await Promise.all([
    fetchCommitByHash(hash, projectId),
    getCommitChanges(projectId, hash),
  ]);
  return { ...commit, rules: recordedRules(changes.schemaReview?.draft) };
}

/** The commit behind the rule of an opened field. The next field reuses what was read. */
export function useRuleOrigin(
  commit: Pick<ApiCommit, 'hash' | 'project_id'> | null | undefined,
  path: string | undefined
) {
  const known = useRef(new Map<string, Promise<RuledCommit>>());
  return useQuery<ChangeOrigin>({
    queryKey: ['rule-origin', commit?.project_id, commit?.hash, path],
    enabled: !!commit && path !== undefined,
    queryFn: async () => {
      const { hash: head, project_id: projectId } = commit!;
      const read = (hash: string) => {
        const pending = known.current.get(hash) ?? readRules(hash, projectId);
        known.current.set(hash, pending);
        // A failed read must not stay, or trying again would fail too.
        pending.catch(() => known.current.delete(hash));
        return pending;
      };
      return findRuleOrigin(await read(head), path!, read);
    },
    staleTime: 600_000,
  });
}
