import { DEFAULT_OWNER_SLUG } from '@/domain/project/repoPath';
import { useNamespaceAccounts } from './useNamespaceAccounts';

/** Who owns a new project at first. Unknown until the person's accounts are read. */
export function useDefaultOwner(): string | undefined {
  const { activeAccount, accounts } = useNamespaceAccounts();
  const authDisabled = process.env.NEXT_PUBLIC_AUTH_DISABLED?.toLowerCase() === 'true';
  return (
    activeAccount?.namespace.slug ??
    accounts[0]?.namespace.slug ??
    (authDisabled ? DEFAULT_OWNER_SLUG : undefined)
  );
}
