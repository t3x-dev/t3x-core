import { useState } from 'react';
import { invalidateQueries, useQuery } from '@/hooks/shared/useQuery';
import { fetchProjectOriginal, sendToOriginal } from '@/queries/projectOriginal';

const KEY = 'project-original';

/** What a copy changed since it was made. Null when its original takes no changes. */
export function useProjectOriginal(projectId: string, head: string, withChanges = false) {
  return useQuery({
    queryKey: [KEY, projectId, head, withChanges],
    staleTime: 0,
    queryFn: (signal) => fetchProjectOriginal(projectId, withChanges, signal),
  });
}

export function useSendToOriginal(projectId: string) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<unknown>();
  return {
    sending,
    error,
    send: async (words: { title: string; description: string }) => {
      setSending(true);
      setError(undefined);
      try {
        const sent = await sendToOriginal(projectId, words);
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
