'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  getSessionReadEpoch,
  getSessionUserId,
  subscribeSessionReadInvalidation,
  subscribeSessionUser,
} from '@/infrastructure/session';

interface UseQueryOptions<T> {
  queryKey: unknown[];
  queryFn: (signal: AbortSignal) => Promise<T>;
  enabled?: boolean;
  staleTime?: number;
}

interface UseQueryResult<T> {
  data: T | null;
  isLoading: boolean;
  error: Error | null;
  refetch: () => void;
}

// Simple result cache (capped at 200 entries to prevent unbounded growth)
const queryCache = new Map<string, { data: unknown; timestamp: number }>();
const queryPrefetches = new Map<
  string,
  { epoch: number; controller: AbortController; result: Promise<unknown> }
>();
const QUERY_CACHE_MAX_SIZE = 200;
const STALE_CLEANUP_MS = 60_000; // Prune entries older than 60s
let cacheSubscribed = false;
const accessChanged = new Error('Your access changed. Refresh to load this data.');

function getCacheKey(queryKey: unknown[]): string {
  return JSON.stringify(queryKey);
}

function setCachedQuery(key: string, data: unknown) {
  const now = Date.now();
  if (queryCache.size >= QUERY_CACHE_MAX_SIZE) {
    for (const [k, v] of queryCache) {
      if (now - v.timestamp > STALE_CLEANUP_MS) queryCache.delete(k);
    }
  }
  if (queryCache.size >= QUERY_CACHE_MAX_SIZE) {
    const oldest = queryCache.keys().next().value;
    if (oldest !== undefined) queryCache.delete(oldest);
  }
  queryCache.set(key, { data, timestamp: now });
}

function subscribeQueryCache() {
  if (cacheSubscribed) return;
  cacheSubscribed = true;
  subscribeSessionReadInvalidation(clearQueryCache);
  let userId = getSessionUserId();
  subscribeSessionUser(() => {
    const nextUser = getSessionUserId();
    if (nextUser !== userId) clearQueryCache();
    userId = nextUser;
  });
}

export function prefetchQuery<T>(
  queryKey: unknown[],
  queryFn: (signal: AbortSignal) => Promise<T>,
  staleTime: number
): (() => void) | undefined {
  subscribeQueryCache();
  const key = getCacheKey([...queryKey, getSessionUserId()]);
  const cached = queryCache.get(key);
  if ((cached && Date.now() - cached.timestamp < staleTime) || queryPrefetches.has(key)) return;
  const epoch = getSessionReadEpoch();
  const controller = new AbortController();
  const result = queryFn(controller.signal)
    .then((data) => {
      if (!controller.signal.aborted && epoch === getSessionReadEpoch()) setCachedQuery(key, data);
      return data;
    })
    .finally(() => {
      if (queryPrefetches.get(key)?.controller === controller) queryPrefetches.delete(key);
    });
  void result.catch(() => {});
  queryPrefetches.set(key, { epoch, controller, result });
  return () => {
    if (queryPrefetches.get(key)?.controller === controller) {
      queryPrefetches.delete(key);
      controller.abort();
    }
  };
}

type QuerySnapshot<T> = {
  key: string;
  epoch: number;
  data: T | null;
} & ({ status: 'loading' | 'success'; error: null } | { status: 'error'; error: Error });

export function useQuery<T>({
  queryKey,
  queryFn,
  enabled = true,
  staleTime = 30000,
}: UseQueryOptions<T>): UseQueryResult<T> {
  const userId = useSyncExternalStore(subscribeSessionUser, getSessionUserId, () => null);
  const epoch = useSyncExternalStore(
    subscribeSessionReadInvalidation,
    getSessionReadEpoch,
    () => 0
  );
  const cacheKey = getCacheKey([...queryKey, userId]);
  const [snapshot, setSnapshot] = useState<QuerySnapshot<T>>();
  const mountedRef = useRef(false);
  const requestRef = useRef(0);
  const controllerRef = useRef<AbortController | undefined>(undefined);
  const queryFnRef = useRef(queryFn);
  queryFnRef.current = queryFn;
  const activeKeyRef = useRef(cacheKey);
  activeKeyRef.current = cacheKey;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const fetchData = useCallback(async () => {
    if (!mountedRef.current || !enabled || !enabledRef.current || activeKeyRef.current !== cacheKey)
      return;
    controllerRef.current?.abort();
    const request = ++requestRef.current;
    const epoch = getSessionReadEpoch();
    const isCurrent = () =>
      mountedRef.current &&
      enabledRef.current &&
      activeKeyRef.current === cacheKey &&
      getSessionUserId() === userId &&
      requestRef.current === request;
    const cached = queryCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < staleTime) {
      setSnapshot({ key: cacheKey, epoch, data: cached.data as T, status: 'success', error: null });
      return;
    }

    setSnapshot((current) => ({
      key: cacheKey,
      epoch,
      data: current?.key === cacheKey && current.epoch === epoch ? current.data : null,
      status: 'loading',
      error: null,
    }));
    const controller = new AbortController();
    controllerRef.current = controller;
    try {
      const prefetch = queryPrefetches.get(cacheKey);
      const prefetched =
        prefetch?.epoch === epoch
          ? await prefetch.result.catch((error: unknown) => {
              if (!prefetch.controller.signal.aborted) throw error;
            })
          : undefined;
      if (!isCurrent()) return;
      if (getSessionReadEpoch() !== epoch) throw accessChanged;
      const result =
        prefetch?.epoch === epoch && !prefetch.controller.signal.aborted
          ? (prefetched as T)
          : await queryFnRef.current(controller.signal);
      if (!isCurrent()) return;
      if (getSessionReadEpoch() !== epoch) throw accessChanged;
      setSnapshot({ key: cacheKey, epoch, data: result, status: 'success', error: null });
      setCachedQuery(cacheKey, result);
    } catch (err) {
      if (!isCurrent()) return;
      const code = err instanceof Error && 'code' in err ? err.code : undefined;
      const denied =
        getSessionReadEpoch() !== epoch ||
        code === 'UNAUTHORIZED' ||
        code === 'FORBIDDEN' ||
        code === 'SESSION_NOT_CURRENT';
      if (denied) queryCache.delete(cacheKey);
      setSnapshot((current) => ({
        key: cacheKey,
        epoch: getSessionReadEpoch(),
        data: !denied && current?.key === cacheKey && current.epoch === epoch ? current.data : null,
        status: 'error',
        error: err instanceof Error ? err : new Error(String(err)),
      }));
    }
  }, [cacheKey, enabled, staleTime, userId]);

  useEffect(() => {
    subscribeQueryCache();
    mountedRef.current = true;
    if (enabled) void fetchData();
    else setSnapshot(undefined);
    return () => {
      mountedRef.current = false;
      ++requestRef.current;
      controllerRef.current?.abort();
    };
  }, [enabled, fetchData]);

  const refetch = useCallback(() => {
    if (!mountedRef.current || !enabledRef.current || activeKeyRef.current !== cacheKey) return;
    // Invalidate cache on refetch
    queryCache.delete(cacheKey);
    queryPrefetches.get(cacheKey)?.controller.abort();
    queryPrefetches.delete(cacheKey);
    fetchData();
  }, [cacheKey, fetchData]);

  const invalidated = enabled && snapshot?.key === cacheKey && snapshot.epoch !== epoch;
  const current = enabled && !invalidated && snapshot?.key === cacheKey ? snapshot : undefined;
  return {
    data: current?.data ?? null,
    isLoading: enabled && !invalidated && (!current || current.status === 'loading'),
    error: invalidated ? accessChanged : (current?.error ?? null),
    refetch,
  };
}

// Utility to invalidate cache entries by prefix
export function invalidateQueries(keyPrefix: string): void {
  const toDelete: string[] = [];
  for (const key of new Set([...queryCache.keys(), ...queryPrefetches.keys()])) {
    // Match serialized keys where the prefix appears as first or any element
    if (key.startsWith(`["${keyPrefix}"`) || key.includes(`"${keyPrefix}"`)) {
      toDelete.push(key);
    }
  }
  for (const key of toDelete) {
    queryCache.delete(key);
    queryPrefetches.get(key)?.controller.abort();
    queryPrefetches.delete(key);
  }
}

// Clear all cache entries (use on project navigation to prevent cross-project stale data)
export function clearQueryCache(): void {
  queryCache.clear();
  for (const { controller } of queryPrefetches.values()) controller.abort();
  queryPrefetches.clear();
}

export const clearAllCache = clearQueryCache;
