import { useQuery } from '@/hooks/shared/useQuery';
import { useSessionUserId } from '@/hooks/shared/useSession';
import { fetchOpenReviews } from '@/queries/reviews';

export function useOpenReviews(namespace: string | undefined, enabled: boolean) {
  const userId = useSessionUserId();
  return useQuery({
    queryKey: ['open-reviews', userId, namespace],
    staleTime: 5_000,
    enabled,
    queryFn: (signal) => fetchOpenReviews(namespace, signal),
  });
}
