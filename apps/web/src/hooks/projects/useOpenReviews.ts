import { useQuery } from '@/hooks/shared/useQuery';
import { useSessionUserId } from '@/hooks/shared/useSession';
import { fetchOpenReviews, fetchWaitingReviews } from '@/queries/reviews';

export function useOpenReviews(namespace: string | undefined, enabled: boolean) {
  const userId = useSessionUserId();
  return useQuery({
    queryKey: ['open-reviews', userId, namespace],
    staleTime: 5_000,
    enabled,
    queryFn: (signal) => fetchOpenReviews(namespace, signal),
  });
}

export function useWaitingReviews(namespace: string | undefined, enabled: boolean) {
  const userId = useSessionUserId();
  return useQuery({
    queryKey: ['open-reviews', 'waiting', userId, namespace],
    staleTime: 5_000,
    enabled,
    queryFn: (signal) => fetchWaitingReviews(namespace, signal),
  });
}
