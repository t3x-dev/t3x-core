import { useState } from 'react';
import { invalidateQueries, useQuery } from '@/hooks/shared/useQuery';
import { fetchProjectOriginal, sendToOriginal } from '@/queries/projectOriginal';

const KEY = 'project-original';

/** What a branch of a copy changed. Null when the original takes no changes. */
export function useProjectOriginal(
  projectId: string,
  { branch = 'main', head = '', enabled = true } = {}
) {
  return useQuery({
    queryKey: [KEY, projectId, branch, head],
    staleTime: 0,
    queryFn: (signal) => fetchProjectOriginal(projectId, branch, signal),
    enabled,
  });
}

export function useSendToOriginal(projectId: string) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<unknown>();
  return {
    sending,
    error,
    send: async (input: Parameters<typeof sendToOriginal>[1]) => {
      setSending(true);
      setError(undefined);
      try {
        const sent = await sendToOriginal(projectId, input);
        invalidateQueries(KEY);
        return sent;
      } catch (reason) {
        setError(reason);
        return null;
      } finally {
        setSending(false);
      }
    },
  };
}
