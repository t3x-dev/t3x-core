'use client';
import { namespaceQueryKey } from '@/hooks/accounts/useNamespaceAccounts';
import { useQuery } from '@/hooks/shared/useQuery';
import { ApiError } from '@/infrastructure/core';
import {
  fetchManagedContent,
  updateManagedContentMetadata,
  withdrawManagedContent,
} from '@/infrastructure/managedContent';

export function useManagedContent(
  namespaceId: string,
  cursor: string | null,
  refreshAuthority: () => void
) {
  const page = useQuery({
    queryKey: namespaceQueryKey(namespaceId, 'content-snapshots', cursor),
    queryFn: (signal) => fetchManagedContent(namespaceId, cursor, signal),
    staleTime: 0,
  });
  async function withdraw(snapshotId: string) {
    try {
      await withdrawManagedContent(namespaceId, snapshotId);
    } catch (error) {
      if (error instanceof ApiError && ['FORBIDDEN', 'UNAUTHORIZED'].includes(error.code))
        refreshAuthority();
      else page.refetch();
      throw error;
    }
    page.refetch();
  }
  async function updateMetadata(
    snapshotId: string,
    input: { title: string; summary: string; tags: string[] }
  ) {
    try {
      await updateManagedContentMetadata(namespaceId, snapshotId, input);
    } catch (error) {
      if (error instanceof ApiError && ['FORBIDDEN', 'UNAUTHORIZED'].includes(error.code))
        refreshAuthority();
      else page.refetch();
      throw error;
    }
    page.refetch();
  }
  return { ...page, withdraw, updateMetadata };
}
