import { useCallback } from 'react';
import { fetchMovesBetween } from '@/queries/movesBetween';

/** Loads what moved between two versions on demand. */
export function useMovesBetween() {
  const loadMoves = useCallback(fetchMovesBetween, []);
  return { loadMoves };
}
