import { useQuery } from '@/hooks/shared/useQuery';
import { getPersonalModelPreferences } from '@/infrastructure/auth';
import { fetchModelAccessConfig } from '@/queries/providers';

/** The model that new work starts with. A server without accounts has one for everyone. */
export function useDefaultModel(local: boolean) {
  return useQuery({
    queryKey: ['default-model', local],
    queryFn: async () =>
      local
        ? (await fetchModelAccessConfig()).default_model
        : (await getPersonalModelPreferences()).compose_default,
  });
}
