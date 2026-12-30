'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ExploreViewer } from '@/domain/exploreViewer';
import { useSessionReadEpoch, useSessionUserId } from '@/hooks/shared/useSession';
import {
  fetchExploreRelease,
  fetchGuestProject,
  fetchGuestProjects,
  fetchGuestRelease,
  fetchOwnRecentProjects,
  fetchPublicCatalogTags,
  fetchPublicProject,
  fetchPublicProjects,
  fetchPublicRepository,
  fetchSchemaTargets,
} from '@/infrastructure/explore';

/** Clear previous results immediately when the route changes; late responses cannot replace them. */
export function useExploreResource<T>(
  load: (key: string, signal: AbortSignal) => Promise<T>,
  key: string,
  enabled = true,
  scope = ''
) {
  const [result, setResult] = useState<{
    key: string;
    scope: string;
    load: typeof load;
    data?: T;
    error?: string;
  }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setResult(undefined);
    if (!enabled) return;
    const request = new AbortController();
    void load(key, request.signal).then(
      (data) => {
        if (!request.signal.aborted) setResult({ key, scope, load, data });
      },
      (error: unknown) => {
        if (!request.signal.aborted)
          setResult({
            key,
            scope,
            load,
            error: error instanceof Error ? error.message : 'Could not load this content.',
          });
      }
    );
    return () => request.abort();
  }, [load, key, enabled, attempt, scope]);
  const current =
    enabled && result?.key === key && result.scope === scope && result.load === load
      ? result
      : undefined;
  return {
    data: current?.data,
    error: current?.error,
    loading: enabled && !current,
    retry: () => setAttempt((value) => value + 1),
  };
}
export function useExplorePage<
  T extends { items: unknown[]; next_cursor: string | null; has_more: boolean },
>(
  load: (query: string, signal: AbortSignal) => Promise<T>,
  query: string,
  enabled: boolean,
  itemId: (item: T['items'][number]) => string
) {
  const first = useExploreResource(load, query, enabled);
  const [more, setMore] = useState<{ first: T; page: T; error?: string }>();
  const [pending, setPending] = useState(false);
  const generation = useRef(0);
  const inFlight = useRef<AbortController | undefined>(undefined);
  // Finish resetting pagination before the new page exposes Load more.
  useLayoutEffect(() => {
    generation.current++;
    setPending(false);
    setMore(undefined);
    return () => {
      generation.current++;
      inFlight.current?.abort();
      inFlight.current = undefined;
    };
  }, [query, enabled, first.data]);
  const current = more?.first === first.data ? more : undefined;
  const data = current?.page ?? first.data;
  async function loadMore() {
    if (!first.data || !data?.next_cursor || inFlight.current || !enabled) return;
    const epoch = generation.current;
    const request = new AbortController();
    inFlight.current = request;
    setPending(true);
    const params = new URLSearchParams(query);
    params.set('cursor', data.next_cursor);
    try {
      const page = await load(params.toString(), request.signal);
      if (epoch !== generation.current) return;
      const items = [
        ...new Map([...data.items, ...page.items].map((item) => [itemId(item), item])).values(),
      ];
      setMore({ first: first.data, page: { ...page, items } });
    } catch (error) {
      if (epoch === generation.current)
        setMore({
          first: first.data,
          page: data,
          error: error instanceof Error ? error.message : 'Could not load more.',
        });
    } finally {
      if (epoch === generation.current) {
        inFlight.current = undefined;
        setPending(false);
      }
    }
  }
  return {
    ...first,
    data,
    moreError: current?.error,
    morePending: pending,
    loadMore,
  };
}

export function usePublicProjects(query: string, enabled: boolean, viewer: ExploreViewer) {
  return useExplorePage(
    viewer === 'guest' ? fetchGuestProjects : fetchPublicProjects,
    query,
    enabled,
    (item) => item.projectId
  );
}
export function useSchemaTargets(query: string) {
  return useExplorePage(fetchSchemaTargets, query, true, (item) => item.projectId);
}
export function usePublicProject(projectId: string, viewer: ExploreViewer) {
  return useExploreResource(viewer === 'guest' ? fetchGuestProject : fetchPublicProject, projectId);
}
export function useOwnRecentProjects(scope: string, enabled: boolean) {
  return useExploreResource(fetchOwnRecentProjects, scope, enabled);
}
export function usePublicRepository(owner: string, name: string, enabled = true, scope = '') {
  const { data, ...read } = useExploreResource(
    fetchPublicRepository,
    JSON.stringify([owner, name]),
    enabled,
    scope
  );
  return { ...read, data: data ?? undefined, notFound: data === null };
}
/** An address can stay the same across sign-out, a restored page or a withdrawn publication. */
export function usePublicReading(owner: string, name: string, view: string) {
  const epoch = useSessionReadEpoch();
  const user = useSessionUserId();
  const [visit, setVisit] = useState(0);
  useEffect(() => {
    function refresh() {
      if (!document.hidden) setVisit((previous) => previous + 1);
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) refresh();
    }
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pageshow', restore);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('pageshow', restore);
    };
  }, []);
  return usePublicRepository(owner, name, true, JSON.stringify([view, epoch, user, visit]));
}
export function usePublicCatalogTags(
  type: 'schemas' | 'content' | 'projects',
  query: string,
  enabled: boolean
) {
  return useExploreResource(
    fetchPublicCatalogTags,
    `type=${type}&q=${encodeURIComponent(query)}&limit=20`,
    enabled
  );
}
export function useExploreRelease(query: string, enabled: boolean, viewer: ExploreViewer) {
  return useExploreResource(
    viewer === 'guest' ? fetchGuestRelease : fetchExploreRelease,
    query,
    enabled
  );
}
