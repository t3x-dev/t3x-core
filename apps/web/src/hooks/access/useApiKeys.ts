'use client';

import { useCallback } from 'react';
import { createApiKey, revokeApiKey } from '@/commands/apiKeys';
import type { CreateT3xApiKeyInput } from '@/domain/apiKeys';
import { useQuery } from '@/hooks/shared/useQuery';
import { listApiKeys } from '@/queries/apiKeys';

/** The keys that still belong to someone. A revoked key is gone for good. */
export function useApiKeys() {
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ['api-keys'],
    queryFn: () => listApiKeys(),
  });
  const create = useCallback(
    async (input: CreateT3xApiKeyInput) => {
      const key = await createApiKey(input);
      refetch();
      return key;
    },
    [refetch]
  );
  const revoke = useCallback(
    async (id: string) => {
      await revokeApiKey(id);
      refetch();
    },
    [refetch]
  );
  return {
    keys: data?.filter((key) => !key.revoked_at) ?? null,
    error,
    isLoading,
    refetch,
    create,
    revoke,
  };
}
