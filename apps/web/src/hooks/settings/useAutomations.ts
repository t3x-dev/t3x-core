import { useQuery } from '@/hooks/shared/useQuery';
import { getAutomations } from '@/infrastructure/automations';

/** Every recipe and webhook, across all the repositories this person can open. */
export function useAutomations() {
  return useQuery({
    queryKey: ['automations'],
    queryFn: (signal) => getAutomations(signal),
  });
}
