'use client';
import type { SchemaCatalogPage, SchemaReleasePresentationReference } from '@t3x-dev/api-client';
import { useEffect, useRef, useState } from 'react';
import type { ExploreViewer } from '@/domain/exploreViewer';
import { useQuery } from '@/hooks/shared/useQuery';
import { useSessionReadEpoch, useSessionUserId } from '@/hooks/shared/useSession';
import {
  fetchGuestCatalog,
  fetchGuestCollections,
  fetchSchemaCatalog,
  fetchSchemaCollections,
  fetchSchemaIntroduction,
} from '@/infrastructure/schemaCatalog';
import { fetchAuthoringTarget } from '@/infrastructure/stateAuthoring';

export function useSchemaCatalog(
  projectId: string | null,
  query: string,
  enabled = true,
  viewer: ExploreViewer = 'member'
) {
  const user = useSessionUserId();
  const session = useSessionReadEpoch();
  const key = JSON.stringify([
    viewer,
    viewer === 'member' ? [user, session] : null,
    projectId,
    query,
  ]);
  const [result, setResult] = useState<{ key: string; data?: SchemaCatalogPage; error?: string }>();
  const [retry, setRetry] = useState(0);
  const [morePending, setMorePending] = useState(false);
  const epoch = useRef(0);
  const inFlight = useRef<AbortController | undefined>(undefined);
  useEffect(() => {
    const current = ++epoch.current;
    setMorePending(false);
    setResult(undefined);
    if (!enabled) return;
    const request = new AbortController();
    (viewer === 'guest'
      ? fetchGuestCatalog(query, request.signal)
      : fetchSchemaCatalog(projectId, query, request.signal)
    )
      .then((data) => {
        if (epoch.current === current) setResult({ key, data });
      })
      .catch((error: unknown) => {
        if (epoch.current === current)
          setResult({ key, error: error instanceof Error ? error.message : 'Catalog unavailable' });
      });
    return () => {
      ++epoch.current;
      request.abort();
      inFlight.current?.abort();
      inFlight.current = undefined;
    };
  }, [projectId, query, key, enabled, retry, viewer]);
  const current = enabled && result?.key === key ? result : undefined;
  async function loadMore() {
    if (!current?.data?.next_cursor || inFlight.current || !enabled) return;
    const request = new AbortController();
    inFlight.current = request;
    setMorePending(true);
    const requestEpoch = epoch.current;
    const params = new URLSearchParams(query);
    params.set('cursor', current.data.next_cursor);
    try {
      const page =
        viewer === 'guest'
          ? await fetchGuestCatalog(params.toString(), request.signal)
          : await fetchSchemaCatalog(projectId, params.toString(), request.signal);
      if (epoch.current !== requestEpoch) return;
      setResult((previous) => {
        if (previous?.key !== key || !previous.data) return previous;
        const byId = new Map(
          [...previous.data.items, ...page.items].map((item) => [
            item.release.artifactVersionId,
            item,
          ])
        );
        return { key, data: { ...page, items: [...byId.values()] } };
      });
    } catch (error) {
      if (epoch.current === requestEpoch)
        setResult((previous) =>
          previous?.key === key
            ? {
                ...previous,
                error: error instanceof Error ? error.message : 'Could not load more releases',
              }
            : previous
        );
    } finally {
      if (epoch.current === requestEpoch) {
        inFlight.current = undefined;
        setMorePending(false);
      }
    }
  }
  return {
    data: current?.data,
    error: current?.data ? undefined : current?.error,
    moreError: current?.data ? current.error : undefined,
    loading: enabled && !current,
    morePending,
    loadMore,
    retry: () => setRetry((value) => value + 1),
  };
}
const collectionReads = new Map<string, ReturnType<typeof fetchSchemaCollections>>();

export function useSchemaCollections(enabled: boolean, viewer: ExploreViewer) {
  const userId = useSessionUserId();
  const key = JSON.stringify([viewer, userId]);
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ['explore-schema-collections', viewer, userId],
    enabled,
    queryFn: () => {
      const current = collectionReads.get(key);
      if (current) return current;
      const request = (
        viewer === 'guest' ? fetchGuestCollections() : fetchSchemaCollections()
      ).finally(() => collectionReads.delete(key));
      collectionReads.set(key, request);
      return request;
    },
  });
  return { items: data ?? [], error: error?.message, loading: isLoading, retry: refetch };
}
export function useSchemaIntroduction(reference?: SchemaReleasePresentationReference | null) {
  const projectId = reference?.projectId;
  const commitDigest = reference?.commitDigest;
  const presentationDigest = reference?.presentationDigest;
  const key = `${projectId}:${commitDigest}:${presentationDigest}`;
  const [result, setResult] = useState<{
    key: string;
    data?: Awaited<ReturnType<typeof fetchSchemaIntroduction>>;
    error?: string;
  }>();
  useEffect(() => {
    let cancelled = false;
    setResult(undefined);
    if (!projectId || !commitDigest || !presentationDigest) return;
    fetchSchemaIntroduction({ projectId, commitDigest, presentationDigest })
      .then((data) => {
        if (!cancelled) setResult({ key, data });
      })
      .catch((error: unknown) => {
        if (!cancelled)
          setResult({
            key,
            error: error instanceof Error ? error.message : 'Introduction unavailable',
          });
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, commitDigest, presentationDigest, key]);
  const current = result?.key === key ? result : undefined;
  return { data: current?.data, error: current?.error, loading: !!reference && !current };
}
export function usePublishIntroduction(projectId: string | undefined, enabled: boolean) {
  const key = `${projectId}:${enabled}`;
  const [result, setResult] = useState<{
    key: string;
    data?: Awaited<ReturnType<typeof fetchSchemaIntroduction>>;
    reference?: SchemaReleasePresentationReference;
    error?: string;
  }>();
  useEffect(() => {
    let cancelled = false;
    setResult(undefined);
    if (!enabled || !projectId) return;
    (async () => {
      const target = await fetchAuthoringTarget(projectId, 'main');
      if (!target.head || !target.canEdit) return { key };
      const data = await fetchSchemaIntroduction({ projectId, commitDigest: target.head });
      return {
        key,
        data,
        reference: data
          ? { projectId, commitDigest: target.head, presentationDigest: data.digest }
          : undefined,
      };
    })()
      .then((data) => {
        if (!cancelled) setResult(data);
      })
      .catch((error: unknown) => {
        if (!cancelled)
          setResult({
            key,
            error: error instanceof Error ? error.message : 'Introduction unavailable',
          });
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, enabled, key]);
  return result?.key === key ? result : undefined;
}
