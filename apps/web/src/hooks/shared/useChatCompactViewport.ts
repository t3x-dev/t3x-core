'use client';

import { useCallback, useSyncExternalStore } from 'react';

const COMPACT_VIEWPORT_QUERY = '(max-width: 767px)';

/** Known in the first client render, so a phone never shows the wide layout for a moment. */
export function useCompactViewport(query = COMPACT_VIEWPORT_QUERY): boolean {
  const subscribe = useCallback(
    (changed: () => void) => {
      if (typeof window.matchMedia !== 'function') return () => {};
      const mediaQuery = window.matchMedia(query);
      mediaQuery.addEventListener('change', changed);
      return () => mediaQuery.removeEventListener('change', changed);
    },
    [query]
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia?.(query).matches ?? false,
    () => false
  );
}

export function useChatCompactViewport(): boolean {
  return useCompactViewport();
}
