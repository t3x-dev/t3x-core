'use client';

import { useNamespaceAccountsQuery } from './useNamespaceAccounts';
import { useNamespaceCollaboration } from './useNamespaceCollaboration';

/** Project access does not imply permission to see the organization's directory.
 * A denied member read would also invalidate the otherwise valid project data. */
export function useProjectNamespaceMembers(namespaceId: string | null) {
  const local = process.env.NEXT_PUBLIC_AUTH_DISABLED?.toLowerCase() === 'true';
  const accounts = useNamespaceAccountsQuery(Boolean(namespaceId && !local), 0);
  const account =
    !local && !accounts.error && !accounts.isLoading
      ? accounts.data?.namespaces.find(
          (item) =>
            item.namespace.namespace_id === namespaceId &&
            item.authorized_actions.includes('namespace:members:read')
        )
      : undefined;
  const canReadMembers = Boolean(namespaceId && (local || account));
  const { membersQuery } = useNamespaceCollaboration({
    namespaceId,
    canReadMembers,
    canManageInvitations: false,
    membersStaleTime: 0,
  });
  const loading = Boolean(
    namespaceId && ((!local && accounts.isLoading) || (canReadMembers && membersQuery.isLoading))
  );
  const list = membersQuery.data;
  const members =
    canReadMembers &&
    !loading &&
    !membersQuery.error &&
    list?.namespace_id === namespaceId &&
    list.authorized_actions.includes('namespace:members:read')
      ? list.members.filter((member) => member.namespace_id === namespaceId)
      : null;
  return { members, loading, namespace: members ? account?.namespace.slug : undefined };
}
