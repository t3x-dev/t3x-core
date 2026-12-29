import { useEffect } from 'react';
import { useQuery } from '@/hooks/shared/useQuery';
import { loadProjectYSchemaVersions } from '@/infrastructure/schemaComposition';
import { fetchProject } from '@/queries/project';
import { useSchemaCatalog } from './useSchemaCatalog';

export type LibraryScope = 'all' | 'mine' | 'official';

export function useLibraryProject(projectId: string | undefined) {
  return useQuery({
    queryKey: ['schema-library-project', projectId],
    enabled: !!projectId,
    queryFn: async () => {
      const project = await fetchProject(projectId!, false);
      if (project.project_id !== projectId)
        throw new Error('Could not confirm the destination repository.');
      return project;
    },
  });
}

/** Repository results include restricted releases. Public Browse always uses the visitor catalog. */
export function useSchemaLibrary(
  projectId: string | null,
  scope: LibraryScope,
  filters: URLSearchParams,
  enabled: boolean
) {
  const mine = !!projectId && scope === 'mine';
  const official = !!projectId && scope === 'official';
  const query = new URLSearchParams(filters);
  if (!projectId || official) query.set('group', 'artifact');
  if (official) query.set('view', 'library');
  if (official && !query.has('publisher')) query.set('publisher', 't3x');
  if (mine) query.set('limit', '100');
  const project = official ? null : projectId;
  const catalog = useSchemaCatalog(
    project,
    query.toString(),
    enabled,
    project ? 'member' : 'guest'
  );
  const published = useQuery({
    queryKey: ['schema-library-versions', projectId],
    enabled: enabled && mine,
    queryFn: async () => {
      const { items } = await loadProjectYSchemaVersions(projectId!);
      return new Set(
        items.flatMap((item) => (item.artifactVersionId ? [item.artifactVersionId] : []))
      );
    },
  });
  // Filter before grouping. A new release by another repository must not hide this one's version.
  const seen = new Set<string>();
  const items = projectId
    ? catalog.data?.items.filter(({ identity, release }) => {
        if (official && (identity.ownerProjectId || identity.visibility !== 'official'))
          return false;
        if (mine && !published.data?.has(release.artifactVersionId)) return false;
        if (seen.has(identity.artifactId)) return false;
        seen.add(identity.artifactId);
        return true;
      })
    : undefined;
  const more = !!catalog.data?.has_more && (!mine || !!published.data?.size);
  const searching = !!projectId && !items?.length && more && !catalog.moreError;
  const { loadMore, morePending } = catalog;
  useEffect(() => {
    if (searching && !morePending) void loadMore();
  }, [searching, morePending, loadMore]);
  if (!projectId) return catalog;
  return {
    ...catalog,
    data:
      catalog.data && items && !(mine && !published.data)
        ? { ...catalog.data, items, has_more: more }
        : undefined,
    loading: catalog.loading || searching || (mine && published.isLoading),
    error: catalog.error ?? (mine ? published.error?.message : undefined),
    retry: () => {
      if (mine && published.error) published.refetch();
      if (catalog.error) catalog.retry();
    },
  };
}
