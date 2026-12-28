import { useQuery } from '@/hooks/shared/useQuery';
import { getAccountUsage } from '@/infrastructure/usage';

export type { AccountUsage } from '@/infrastructure/usage';

export function useAccountUsage(days: number) {
  return useQuery({
    queryKey: ['account-usage', days],
    queryFn: (signal) => getAccountUsage(days, signal),
  });
}
