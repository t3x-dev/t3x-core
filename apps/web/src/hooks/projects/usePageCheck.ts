import type { PageDesigns } from '@t3x-dev/api-client';
import { useQuery } from '@/hooks/shared/useQuery';
import { fetchPageDesigns } from '@/infrastructure/pageDesigns';

/** The shared page of one version, compared with that version each time it is read. */
export function usePageCheck(projectId: string, head: string | null, enabled: boolean) {
  const { data, error, refetch } = useQuery<PageDesigns>({
    queryKey: ['page-check', projectId, head],
    enabled: enabled && Boolean(head),
    staleTime: 5_000,
    queryFn: (signal) => fetchPageDesigns(projectId, head ?? '', signal),
  });
  return { design: data?.approved ?? null, failed: Boolean(error), refresh: refetch };
}
