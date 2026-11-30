'use client';

import { useEffect, useState } from 'react';
import type { ExploreSession } from '@/domain/exploreViewer';
import { getExploreSession } from '@/infrastructure/auth';
import {
  getSessionUserId,
  subscribeSessionReadInvalidation,
  subscribeSessionUser,
} from '@/infrastructure/session';

export function useExploreSession(initial: ExploreSession) {
  const [session, setSession] = useState(initial);
  useEffect(() => {
    if (initial.viewer === 'member' && initial.scope === 'local') return;
    let request: AbortController | undefined;
    let member = initial.viewer === 'member';
    let userId = getSessionUserId();
    async function refresh() {
      if (request || document.hidden) return;
      const pending = new AbortController();
      request = pending;
      const next = await getExploreSession(pending.signal).catch(
        () => ({ viewer: 'guest' }) as const
      );
      if (request !== pending || pending.signal.aborted) return;
      request = undefined;
      member = next.viewer === 'member';
      setSession(next);
    }
    const unsubscribeReads = subscribeSessionReadInvalidation(refresh);
    const unsubscribeUser = subscribeSessionUser(() => {
      const nextId = getSessionUserId();
      if (nextId === userId) return;
      userId = nextId;
      request?.abort();
      request = undefined;
      setSession({ viewer: 'guest' });
      refresh();
    });
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) refresh();
    };
    const timer = window.setInterval(() => {
      if (member) refresh();
    }, 60_000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', restored);
    return () => {
      request?.abort();
      window.clearInterval(timer);
      unsubscribeReads();
      unsubscribeUser();
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', restored);
    };
  }, [initial]);
  return session;
}
