'use client';

import type { RepositorySchemaStartup } from '@t3x-dev/api-client';
import { useParams } from 'next/navigation';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { resolveStudioWorkspaceId } from '@/domain/workspaces/studioTargets';
import type { useRepositoryAddress } from '@/hooks/projects/useRepositoryAddress';
import {
  createStudioPreviewCache,
  invalidateStudioPreviews,
  prefetchStudioDraft,
  StudioPreviewCacheContext,
} from '@/hooks/schemas/studioPreviewCache';
import { prefetchBoundStudioPreview } from '@/hooks/schemas/useStudioPreview';
import { type UseBranchesResult, useBranches } from '@/hooks/shared/useBranches';
import { useSessionUserId } from '@/hooks/shared/useSession';
import {
  type UseProjectWorkspacesResult,
  useProjectWorkspaces,
} from '@/hooks/workspaces/useProjectWorkspaces';
import {
  WorkspaceActivityCacheContext,
  type WorkspaceActivitySnapshot,
} from '@/hooks/workspaces/workspaceActivityCache';
import type { DirectoryStateEntry } from '@/store/projectStore';
import type { WorkspaceCandidate } from '@/types/workspaces';

export const RepositoryAddressContext = createContext<
  ReturnType<typeof useRepositoryAddress> & { directoryStateEntry?: DirectoryStateEntry }
>({
  current: null,
  retry: () => {},
});

export function useRepositoryRouteParams() {
  const {
    owner,
    repository: name,
    repoPath,
  } = useParams<{
    owner: string;
    repository: string;
    repoPath?: string[];
  }>();
  const segments = repoPath ?? [];
  return {
    owner,
    name,
    segments,
    creating: segments.length === 0 && name.toLowerCase() === 'new',
    organizationSettings:
      segments.length === 0 &&
      owner.toLowerCase() === 't3x-dev' &&
      name.toLowerCase() === 'settings',
  };
}

const RepositoryViewDataContext = createContext<{
  projectId: string;
  branches: UseBranchesResult;
  workspaces: UseProjectWorkspacesResult;
  initialSchema?: RepositorySchemaStartup;
  loadSchemaInventory?: () => void;
  prefetchSchema: (branch?: string | null, workspaceId?: string | null) => void;
} | null>(null);

export function RepositoryViewData({
  active,
  children,
  projectId,
  stateBranch,
  schemaBranch,
  schemaWorkspaceId,
  workspaceBranch,
  scopeToBranch,
  initialSchema,
}: {
  active: boolean;
  children: ReactNode;
  projectId: string | null;
  stateBranch?: string;
  schemaBranch?: string;
  schemaWorkspaceId?: string;
  workspaceBranch?: string;
  scopeToBranch?: boolean;
  initialSchema?: RepositorySchemaStartup;
}) {
  const userId = useSessionUserId();
  const [retained, setRetained] = useState<{
    projectId: string;
    branch?: string;
    fullInventory: boolean;
  }>();
  const retainedProject = retained && retained.projectId === projectId ? retained : undefined;
  const enabled = Boolean(projectId && (active || retainedProject));
  // A retained project list can predate the workspace inherited by a newly created branch.
  const listBranch =
    active && (scopeToBranch || !retainedProject?.fullInventory)
      ? workspaceBranch
      : retainedProject?.branch;
  const fullInventory = listBranch === undefined && !initialSchema?.workspace;
  useEffect(() => {
    setRetained((previous) => {
      if (!active || !projectId) return previous?.projectId === projectId ? previous : undefined;
      return previous?.projectId === projectId &&
        previous.branch === listBranch &&
        previous.fullInventory === fullInventory
        ? previous
        : { projectId, branch: listBranch, fullInventory };
    });
  }, [active, fullInventory, listBranch, projectId]);
  const activityCache = useMemo<{ current: WorkspaceActivitySnapshot | null }>(
    () => ({ current: null }),
    [projectId]
  );
  const studioPreviewCache = useMemo(
    () => (projectId ? createStudioPreviewCache() : null),
    [projectId]
  );
  const initialTarget = initialSchema?.workspace as WorkspaceCandidate | null | undefined;
  const initialWorkspaces = useMemo(
    () => (initialTarget ? [initialTarget] : undefined),
    [initialTarget]
  );
  const branches = useBranches(
    projectId,
    enabled,
    initialTarget ? (initialSchema?.branch ?? undefined) : undefined,
    stateBranch
  );
  const workspaces = useProjectWorkspaces(projectId, enabled, initialWorkspaces, listBranch);
  const loadSchemaInventory = initialTarget
    ? () => {
        if (!branches.hasFullList && !branches.loading) void branches.refresh();
        if (workspaces.workspaces === initialWorkspaces && !workspaces.loading)
          void workspaces.refresh();
      }
    : undefined;
  const prefetchSchema = useCallback(
    (branch?: string | null, workspaceId?: string | null) => {
      if (!studioPreviewCache || !projectId || workspaces.error || !(branch || workspaceId)) return;
      const targetId = resolveStudioWorkspaceId(workspaces.workspaces, workspaceId ?? '', branch);
      const target = workspaces.workspaces.find(({ id }) => id === targetId);
      if (
        !target ||
        (branch && target.targetBranch !== branch) ||
        target.status === 'committed' ||
        target.revision === undefined ||
        (target.id === initialTarget?.id && target.revision === initialTarget.revision)
      )
        return;
      if (
        target.schemaActivity?.hasEditCandidate &&
        target.schemaActivity.hasPendingTask === false
      ) {
        void prefetchStudioDraft(
          studioPreviewCache,
          userId,
          projectId,
          target.id,
          target.revision,
          target.targetBranch
        );
      } else if (
        target.schemaActivity?.hasEditCandidate === false &&
        target.schemaBindings.length
      ) {
        // The editor can show this bound version read-only while checking pending changes.
        prefetchBoundStudioPreview(
          studioPreviewCache,
          userId,
          projectId,
          target.id,
          target.revision,
          target.targetBranch
        );
      }
    },
    [projectId, studioPreviewCache, initialTarget, userId, workspaces.error, workspaces.workspaces]
  );
  useEffect(() => {
    prefetchSchema(schemaBranch, schemaWorkspaceId);
  }, [prefetchSchema, schemaBranch, schemaWorkspaceId]);
  useEffect(() => {
    if (!studioPreviewCache) return;
    const invalidateCandidate = ({
      projectId: changedProject,
      workspaceId,
    }: {
      projectId: string;
      workspaceId: string;
    }) => {
      if (changedProject === projectId) invalidateStudioPreviews(studioPreviewCache, workspaceId);
    };
    const updated = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (detail) invalidateCandidate(detail);
    };
    const storage = (event: StorageEvent) => {
      if (event.key !== 't3x-schema-candidate-updated' || !event.newValue) return;
      try {
        invalidateCandidate(JSON.parse(event.newValue));
      } catch {
        // Ignore malformed cross-tab notifications.
      }
    };
    window.addEventListener('t3x-schema-candidate-updated', updated);
    window.addEventListener('storage', storage);
    return () => {
      window.removeEventListener('t3x-schema-candidate-updated', updated);
      window.removeEventListener('storage', storage);
      invalidateStudioPreviews(studioPreviewCache);
    };
  }, [projectId, studioPreviewCache]);
  return (
    <RepositoryViewDataContext.Provider
      value={
        enabled && projectId
          ? { projectId, branches, workspaces, initialSchema, loadSchemaInventory, prefetchSchema }
          : null
      }
    >
      <WorkspaceActivityCacheContext.Provider value={enabled ? activityCache : null}>
        <StudioPreviewCacheContext.Provider value={enabled ? studioPreviewCache : null}>
          {children}
        </StudioPreviewCacheContext.Provider>
      </WorkspaceActivityCacheContext.Provider>
    </RepositoryViewDataContext.Provider>
  );
}

export function useRepositoryBranches(
  projectId: string | null,
  enabled: boolean,
  stateBranch?: string
) {
  const context = useContext(RepositoryViewDataContext);
  const shared = context?.projectId === projectId ? context : null;
  const branches = useBranches(projectId, enabled && !shared, undefined, stateBranch);
  return shared?.branches ?? branches;
}

export function useRepositoryViewData(
  projectId: string,
  workspaceBranch?: string,
  stateBranch?: string
) {
  const context = useContext(RepositoryViewDataContext);
  const shared = context?.projectId === projectId ? context : null;
  const branches = useRepositoryBranches(projectId, true, stateBranch);
  const workspaces = useProjectWorkspaces(projectId, !shared, undefined, workspaceBranch);
  return { ...shared, branches, workspaces: shared?.workspaces ?? workspaces };
}

export function usePrefetchRepositorySchema() {
  return useContext(RepositoryViewDataContext)?.prefetchSchema;
}
