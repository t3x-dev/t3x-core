import { useState } from 'react';
import { useDefaultOwner } from '@/hooks/accounts/useDefaultOwner';
import { useNamespaceAccounts } from '@/hooks/accounts/useNamespaceAccounts';
import { useFreeProjectName } from './useFreeProjectName';
import { type ProjectSource, useRepositorySetup } from './useRepositorySetup';

/** Everything a person can choose when they make a project. Every choice already has an answer. */
export function useNewProject({
  suggestion,
  source,
  file,
  routeOwner,
}: {
  suggestion: string;
  source?: ProjectSource;
  /** A project file to start from, instead of a source. */
  file?: File;
  /** The owner in the address of the page. */
  routeOwner?: string;
}) {
  const { accounts, isLoading } = useNamespaceAccounts();
  const defaultOwner = useDefaultOwner();
  const first = routeOwner || defaultOwner || '';
  const [chosenOwner, setOwner] = useState<string>();
  const owner = chosenOwner ?? first;
  const name = useFreeProjectName(owner, suggestion);
  const [visibility, setVisibility] = useState<'private' | 'public'>('private');
  const [keepContent, setWithContent] = useState(true);
  const withContent = keepContent && source?.content !== false;
  const setup = useRepositorySetup();
  return {
    owner,
    /** Nobody knows yet under whose name the project goes. */
    findingOwner: !owner && isLoading,
    owners: [...new Set([first, ...accounts.map((account) => account.namespace.slug)])],
    setOwner,
    name,
    source,
    visibility,
    setVisibility,
    withContent,
    setWithContent,
    setup,
    create: () =>
      setup.create({
        name: name.check.result?.name ?? name.name,
        owner,
        visibility,
        ...(file ? { file } : source ? { source, withContent } : {}),
      }),
  };
}
export type NewProject = ReturnType<typeof useNewProject>;
