'use client';

import { useSessionUserId } from '@/hooks/shared/useSession';
import {
  selectActiveNamespaceAccount,
  useNamespaceAccountStore,
} from '@/store/namespaceAccountStore';
import { useNamespaceAccountsQuery } from './useNamespaceAccounts';

/** Where a new project goes from a project page. A guest cannot add one to the account of
 * somebody else, so theirs starts in their own. */
export function useNewProjectOwner(owner?: string | null) {
  const signedIn = Boolean(useSessionUserId());
  const local = process.env.NEXT_PUBLIC_AUTH_DISABLED?.toLowerCase() === 'true';
  const accounts = useNamespaceAccountsQuery(signedIn && !local).data?.namespaces;
  const active = useNamespaceAccountStore(selectActiveNamespaceAccount);
  if (!accounts?.length || accounts.some(({ namespace }) => namespace.slug === owner))
    return { owner, foreign: false };
  const own = active ?? accounts.find(({ namespace }) => namespace.kind === 'personal');
  return { owner: (own ?? accounts[0]).namespace.slug, foreign: true };
}
