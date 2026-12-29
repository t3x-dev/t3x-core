'use client';

/**
 * useSession — view-facing wrapper around local-session helpers
 * (localStorage-backed user presentation only). Keeps components off
 * @/infrastructure directly.
 */

import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { postLogout } from '@/infrastructure/logout';
import {
  clearSession as clearSessionInfra,
  getSessionReadEpoch,
  getSessionUserId,
  getSessionUser as getSessionUserInfra,
  getSessionUserSnapshot,
  type SessionUser,
  setSessionUser as setSessionUserInfra,
  subscribeSessionReadInvalidation,
  subscribeSessionUser,
} from '@/infrastructure/session';

export type { SessionUser };

export function useSession() {
  const getUser = useCallback(() => getSessionUserInfra(), []);
  const setUser = useCallback((user: SessionUser) => setSessionUserInfra(user), []);
  const clear = useCallback(async () => {
    try {
      await postLogout();
      clearSessionInfra();
    } catch (error) {
      console.error('Failed to log out server session', error);
    }
  }, []);
  return { getUser, setUser, clear };
}

export function useSessionUserId() {
  return useSyncExternalStore(subscribeSessionUser, getSessionUserId, () => null);
}

/** The signed-in person as this browser last knew them. */
export function useSessionUser(): SessionUser | null {
  const stored = useSyncExternalStore(subscribeSessionUser, getSessionUserSnapshot, () => null);
  return useMemo(() => (stored ? getSessionUserInfra() : null), [stored]);
}

export function useSessionReadEpoch() {
  return useSyncExternalStore(subscribeSessionReadInvalidation, getSessionReadEpoch, () => 0);
}
