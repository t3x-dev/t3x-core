'use client';

import type { WorkspaceCommitChanges } from '@t3x-dev/api-client';
import { useEffect, useState } from 'react';
import { getCommitChanges } from '@/infrastructure/commits';

export function useWorkspaceCommitChanges(
  projectId: string,
  hash: string | null,
  initialBefore?: number
) {
  const scope = JSON.stringify([projectId, hash, initialBefore]);
  const [attempt, setAttempt] = useState(0);
  const [cursor, setCursor] = useState<{ scope: string; before: number }>();
  const page = cursor?.scope === scope ? cursor.before : initialBefore;
  const [state, setState] = useState<{
    scope: string;
    data?: WorkspaceCommitChanges;
    error?: string;
    loading: boolean;
  }>({ scope, loading: true });
  useEffect(() => {
    if (!hash) return;
    let active = true;
    const abort = new AbortController();
    setState((previous) => ({
      scope,
      data: previous.scope === scope ? previous.data : undefined,
      loading: true,
    }));
    void getCommitChanges(projectId, hash, page, abort.signal)
      .then((data) => {
        if (!active) return;
        if (data.projectId !== projectId || data.commitDigest !== hash)
          throw new Error('Commit changes do not match the selected project and Commit.');
        if (
          page !== undefined &&
          data.nextBeforeSequence !== null &&
          data.nextBeforeSequence >= page
        )
          throw new Error('Earlier action history did not advance. Retry this page.');
        setState((previous) => ({
          scope,
          loading: false,
          data:
            cursor?.scope === scope && previous.scope === scope && previous.data
              ? { ...data, actions: [...previous.data.actions, ...data.actions] }
              : data,
        }));
      })
      .catch((error: unknown) => {
        if (active)
          setState((previous) => ({
            ...previous,
            scope,
            loading: false,
            error: error instanceof Error ? error.message : 'Could not load committed changes.',
          }));
      });
    return () => {
      active = false;
      abort.abort();
    };
  }, [projectId, hash, page, cursor, scope, attempt]);
  return {
    ...(hash && state.scope === scope ? state : { scope, loading: !!hash }),
    retry: () => setAttempt((n) => n + 1),
    /** Read again from the first page, after something was removed. */
    reload: () => {
      setCursor(undefined);
      setAttempt((n) => n + 1);
    },
    loadMore: () => {
      if (!state.loading && state.data?.nextBeforeSequence)
        setCursor({ scope, before: state.data.nextBeforeSequence });
    },
  };
}
