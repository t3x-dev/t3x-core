/**
 * React hooks for Core API data fetching
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  Branch,
  Commit,
  CommitDetail,
  Conversation,
  Project,
  ProjectDetail,
  Turn,
  TurnDetail,
} from '@/infrastructure';
import * as api from '@/infrastructure';

// ============================================================================
// Generic fetch hook with proper dependency handling
// ============================================================================

interface UseApiState<T> {
  data: T | null;
  loading: boolean;
  error: Error | null;
  refetch: () => void;
}

/**
 * Generic hook for API calls with automatic refetch on dependency changes.
 * Uses useRef to track the fetcher function and avoid stale closures.
 */
function useApiCall<T, D extends unknown[]>(
  fetcherFactory: (...deps: D) => () => Promise<T>,
  deps: D
): UseApiState<T> {
  // All callers use primitive resource/pagination dependencies. Own the result
  // by that identity, not merely by whether this component is still mounted.
  const key = JSON.stringify(deps);
  const [snapshot, setSnapshot] = useState<{
    key: string;
    data: T | null;
    loading: boolean;
    error: Error | null;
  }>();
  const mountedRef = useRef(false);
  const activeKeyRef = useRef(key);
  activeKeyRef.current = key;
  const requestRef = useRef(0);
  const fetcherRef = useRef(fetcherFactory(...deps));
  fetcherRef.current = fetcherFactory(...deps);

  const doFetch = useCallback(async () => {
    if (!mountedRef.current || activeKeyRef.current !== key) return;
    const request = ++requestRef.current;
    const isCurrent = () =>
      mountedRef.current && activeKeyRef.current === key && requestRef.current === request;
    setSnapshot((current) => ({
      key,
      data: current?.key === key ? current.data : null,
      loading: true,
      error: null,
    }));
    try {
      const data = await fetcherRef.current();
      if (isCurrent()) setSnapshot({ key, data, loading: false, error: null });
    } catch (err) {
      if (isCurrent())
        setSnapshot((current) => ({
          key,
          data: current?.key === key ? current.data : null,
          loading: false,
          error: err instanceof Error ? err : new Error(String(err)),
        }));
    }
  }, [key]);

  useEffect(() => {
    mountedRef.current = true;
    void doFetch();
    return () => {
      mountedRef.current = false;
      ++requestRef.current;
    };
  }, [doFetch]);

  const current = snapshot?.key === key ? snapshot : undefined;
  return {
    data: current?.data ?? null,
    loading: current?.loading ?? true,
    error: current?.error ?? null,
    refetch: doFetch,
  };
}

export function useTurn(turnHash: string | undefined) {
  return useApiCall(
    (hash: string | undefined) => async () => {
      if (!hash) return null;
      return api.getTurn(hash);
    },
    [turnHash]
  );
}

// ============================================================================
// Re-export types for convenience
// ============================================================================

export type {
  Project,
  ProjectDetail,
  Conversation,
  Turn,
  TurnDetail,
  Branch,
  Commit,
  CommitDetail,
};
