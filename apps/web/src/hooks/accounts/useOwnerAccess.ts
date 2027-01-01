'use client';

import { useSession } from '@/hooks/shared/useSession';
import { useNamespaceAccountStore } from '@/store/namespaceAccountStore';
import { useNamespaceAccountsQuery } from './useNamespaceAccounts';

/** Whether the page of an owner is this person's own, or shows what the owner shares with them.
 * Asking for the whole list of somebody else would be refused. */
export function useOwnerAccess(owner: string, enabled: boolean): 'member' | 'guest' | 'unknown' {
  const local = process.env.NEXT_PUBLIC_AUTH_DISABLED?.toLowerCase() === 'true';
  const { getUser } = useSession();
  const known = useNamespaceAccountStore((state) => state.accounts);
  const query = useNamespaceAccountsQuery(enabled && !local);
  if (!enabled || local || query.error || getUser()?.username === owner) return 'member';
  const accounts = query.data?.namespaces ?? known;
  if (accounts.some(({ namespace }) => namespace.slug === owner)) return 'member';
  return query.data ? 'guest' : 'unknown';
}
