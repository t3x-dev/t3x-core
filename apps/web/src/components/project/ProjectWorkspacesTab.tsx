'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { WorkspaceChecksRedirect } from '@/components/checks/WorkspaceChecksRedirect';
import { useWorkspaceLocation } from '@/components/workspaces/WorkspaceReviewHistory';
import { WorkspaceSnapshotReview } from '@/components/workspaces/WorkspaceSnapshotReview';
import { WorkspaceWorkbench } from '@/components/workspaces/WorkspaceWorkbench';
import {
  getProjectWorkspaceStarterCandidate,
  repairLeakedWorkspacePreviewCandidate,
} from '@/data/workspaceCandidates';
import { repositoryObjectHref } from '@/domain/project/objectLocation';
import {
  accountWorkspaceHref,
  getCanonicalRepositoryPath,
  getProjectIdRepoPath,
  repositoryBranch,
  repositoryBranchHref,
  workspaceLocation,
} from '@/domain/project/repoPath';
import { selectWorkspaceForBranch } from '@/domain/workspaces/navigation';
import {
  useProjectMaterials,
  WorkspaceMaterialInventoryContext,
} from '@/hooks/materials/useProjectMaterials';
import { useRepositoryObjectAddressResolver } from '@/hooks/projects/useRepositoryObjectAddress';
import { useSessionUserId } from '@/hooks/shared/useSession';
import { useWorkspaceReady, WorkspaceRouteContext } from '@/hooks/workspaces/workspaceRoute';
import { usePinsStore } from '@/store/pinsStore';
import type { SourceBundleItem, WorkspaceCandidate } from '@/types/workspaces';
import { markNavigationTiming } from '@/utils/navigationTiming';
import { BranchLoadError } from './BranchLoadError';
import { useRepositoryViewData } from './RepositoryRouteContext';

interface ProjectWorkspacesTabProps {
  projectId: string;
  workspaceBranch?: string | null;
  fixedReview?: { workspaceId: string; snapshotId: string; number: string };
}

export function ProjectWorkspacesTab({
  projectId,
  workspaceBranch,
  fixedReview,
}: ProjectWorkspacesTabProps) {
  const sessionUserId = useSessionUserId();
  const { params } = useWorkspaceLocation();
  const snapshotId = fixedReview?.snapshotId ?? params.get('reviewSnapshot');
  const workspaceId = fixedReview?.workspaceId ?? params.get('workspace');
  if (
    !fixedReview &&
    params.has('reviewSnapshot') &&
    (!snapshotId?.trim() ||
      ['.', '..', 'latest'].includes(snapshotId) ||
      (workspaceId && ['.', '..'].includes(workspaceId)) ||
      params.getAll('reviewSnapshot').length !== 1 ||
      params.getAll('workspace').length > 1)
  )
    return (
      <p role="alert" className="p-6 text-sm">
        Invalid fixed Review address.
      </p>
    );
  if (params.get('reviewPane') === 'checks')
    return (
      <WorkspaceChecksRedirect
        projectId={projectId}
        workspaceId={workspaceId ?? undefined}
        reviewNumber={fixedReview?.number}
      />
    );
  if (snapshotId) {
    if (!workspaceId?.trim())
      return (
        <p role="alert" className="p-6 text-sm">
          A Workspace ID is required to open this review snapshot.
        </p>
      );
    return (
      <WorkspaceSnapshotReview
        key={JSON.stringify([sessionUserId, projectId, workspaceId, snapshotId])}
        projectId={projectId}
        workspaceId={workspaceId}
        snapshotId={snapshotId}
        reviewNumber={fixedReview?.number}
      />
    );
  }
  return (
    <ProjectWorkspacesContent
      key={JSON.stringify([sessionUserId, projectId])}
      projectId={projectId}
      workspaceBranch={workspaceBranch}
    />
  );
}

function ProjectWorkspacesContent({ projectId, workspaceBranch }: ProjectWorkspacesTabProps) {
  const resolveObjectAddress = useRepositoryObjectAddressResolver();
  const { pathname, params: searchParams } = useWorkspaceLocation();
  const accountRoute = useContext(WorkspaceRouteContext);
  const repositoryPath = accountRoute?.repositoryPath ?? getCanonicalRepositoryPath(pathname);
  const router = useRouter();
  const routeQuery = searchParams.toString();
  const navigationScope = useMemo(
    () => ({ active: true, request: 0 }),
    [projectId, pathname, routeQuery]
  );
  const activeNavigation = useRef(navigationScope);
  activeNavigation.current = navigationScope;
  useEffect(() => {
    navigationScope.active = true;
    return () => {
      navigationScope.active = false;
      ++navigationScope.request;
    };
  }, [navigationScope]);
  const captureNavigation = useCallback(() => {
    const request = ++navigationScope.request;
    return () =>
      navigationScope.active &&
      activeNavigation.current === navigationScope &&
      navigationScope.request === request;
  }, [navigationScope]);
  const [materialsProject, setMaterialsProject] = useState<string>();
  const hasPinnedMaterials = usePinsStore(
    (state) =>
      state.currentProjectId === projectId && state.pins.some((pin) => pin.type === 'import')
  );
  const needsMaterials = materialsProject === projectId || hasPinnedMaterials;
  const projectMaterials = useProjectMaterials(projectId, needsMaterials);
  const openMaterials = () => setMaterialsProject(projectId);
  const onSourceMaterialUploaded = async () => {
    if (needsMaterials) await projectMaterials.refresh();
    else openMaterials();
  };
  const branch = workspaceBranch ?? repositoryBranch(pathname, searchParams);
  const requestedWorkspaceId = searchParams.get('workspace')?.trim() || null;
  const { branches: projectBranches, workspaces: projectWorkspaces } = useRepositoryViewData(
    projectId,
    requestedWorkspaceId ? undefined : (branch ?? undefined)
  );
  const revalidateWorkspaces = projectWorkspaces.revalidate;
  const refreshWorkspaces = projectWorkspaces.refresh;
  useEffect(() => revalidateWorkspaces(), [revalidateWorkspaces]);
  const sessionUserId = useSessionUserId();
  const {
    branchHeads,
    branches,
    loading: branchesLoading,
    error: branchesError,
    refresh: refreshBranches,
    create: createBranch,
  } = projectBranches;
  const branchKnown = Object.hasOwn(branchHeads, branch ?? 'main');
  const branchHead = branchKnown ? branchHeads[branch ?? 'main'] : null;
  const starterCandidate = useMemo(
    () =>
      getProjectWorkspaceStarterCandidate(
        projectId,
        projectMaterials.materials,
        branch ?? 'main',
        branchHead,
        sessionUserId
      ),
    [branch, branchHead, projectId, projectMaterials.materials, sessionUserId]
  );
  const candidates = useMemo(
    () => mergePersistedWorkspaceCandidates(starterCandidate, projectWorkspaces.workspaces),
    [projectWorkspaces.workspaces, starterCandidate]
  );
  const branchWorkspace = branch ? selectWorkspaceForBranch(candidates, branch, branchHead) : null;
  const requestedCandidate = candidates.find((candidate) => candidate.id === requestedWorkspaceId);
  useEffect(() => {
    if (branch || !requestedCandidate || projectWorkspaces.loading) return;
    if (accountRoute) {
      router.replace(
        accountWorkspaceHref(
          projectId,
          requestedCandidate.targetBranch,
          new URLSearchParams(routeQuery)
        ) + window.location.hash,
        { scroll: false }
      );
      return;
    }
    if (!repositoryPath) return;
    router.replace(
      `${workspaceLocation(
        repositoryPath,
        requestedCandidate.targetBranch,
        new URLSearchParams(routeQuery)
      )}${window.location.hash}`,
      { scroll: false }
    );
  }, [
    accountRoute,
    projectId,
    branch,
    repositoryPath,
    requestedCandidate,
    projectWorkspaces.loading,
    routeQuery,
    router,
  ]);
  const selectedCandidate = requestedWorkspaceId
    ? requestedCandidate && (!branch || requestedCandidate.targetBranch === branch)
      ? requestedCandidate
      : null
    : branchWorkspace;
  const visibleCandidates = branch ? (selectedCandidate ? [selectedCandidate] : []) : candidates;
  const selectedWorkspaceId = branch ? (selectedCandidate?.id ?? null) : requestedWorkspaceId;
  const hasMatchingPersistedWorkspace = Boolean(
    selectedCandidate &&
      selectedCandidate.revision !== undefined &&
      (requestedWorkspaceId || selectedCandidate.status !== 'committed')
  );
  const missingBranch = branch && !branchesLoading && !branchesError && !branchKnown;
  const navigationError =
    projectWorkspaces.error ??
    (missingBranch
      ? `Branch ${branch} was not found in this project.`
      : requestedWorkspaceId && !requestedCandidate
        ? `Workspace ${requestedWorkspaceId} was not found in this project.`
        : requestedWorkspaceId && branch && requestedCandidate?.targetBranch !== branch
          ? `Workspace ${requestedWorkspaceId} belongs to ${requestedCandidate?.targetBranch}, not ${branch}.`
          : null);

  const workbenchLoading =
    (projectWorkspaces.loading &&
      (projectWorkspaces.workspaces.length === 0 || (branch && !hasMatchingPersistedWorkspace))) ||
    (Boolean(branch) && branchesLoading && !branchKnown && !hasMatchingPersistedWorkspace);

  useWorkspaceReady(
    !workbenchLoading &&
      !!(navigationError || (branchesError && !branchKnown && !hasMatchingPersistedWorkspace))
  );
  useEffect(() => {
    markNavigationTiming('workspaces', 'shell');
    if (
      !workbenchLoading &&
      !navigationError &&
      !(branchesError && !branchKnown && !hasMatchingPersistedWorkspace)
    ) {
      markNavigationTiming('workspaces', 'data');
      const frame = requestAnimationFrame(() => markNavigationTiming('workspaces', 'ready'));
      return () => cancelAnimationFrame(frame);
    }
  }, [
    workbenchLoading,
    navigationError,
    branchesError,
    branchKnown,
    hasMatchingPersistedWorkspace,
  ]);

  const handleWorkspaceSelect = useCallback(
    (workspaceId: string) => {
      const params = new URLSearchParams(searchParams.toString());
      params.set('workspace', workspaceId);
      router.replace(`?${params.toString()}`, { scroll: false });
    },
    [router, searchParams]
  );

  const handleWorkspaceBranchChange = useCallback(
    async (nextBranch: string, requestNavigation?: (navigate: () => void) => void) => {
      const isCurrent = captureNavigation();
      if (!isCurrent()) return;
      const branchesReady = await refreshBranches();
      if (!isCurrent() || branchesReady === false) return;
      const params = new URLSearchParams(routeQuery);
      params.set('branch', nextBranch);
      params.delete('workspace');
      params.delete('chat');
      const href = accountRoute
        ? accountWorkspaceHref(projectId, nextBranch, params)
        : repositoryPath
          ? workspaceLocation(repositoryPath, nextBranch, params)
          : `?${params}`;
      const navigate = () => {
        if (isCurrent()) router.replace(href, { scroll: false });
      };
      if (requestNavigation) requestNavigation(navigate);
      else navigate();
    },
    [
      accountRoute,
      projectId,
      captureNavigation,
      refreshBranches,
      repositoryPath,
      router,
      routeQuery,
    ]
  );

  const handleCreateWorkspaceBranch = useCallback(
    async (
      name: string,
      fromBranch: string,
      requestNavigation?: (navigate: () => void) => void
    ) => {
      const isCurrent = captureNavigation();
      if (!isCurrent()) return;
      await createBranch(name, fromBranch);
      if (!isCurrent()) return;
      await refreshWorkspaces();
      if (!isCurrent()) return;
      await handleWorkspaceBranchChange(name, requestNavigation);
    },
    [captureNavigation, createBranch, refreshWorkspaces, handleWorkspaceBranchChange]
  );

  const handleViewCommitInState = useCallback(
    async (commitHash: string, branch: string) => {
      const isCurrent = captureNavigation();
      const params = new URLSearchParams({
        branch,
        commit: commitHash,
        view: 'canvas',
      });
      const address =
        repositoryPath && /^sha256:[0-9a-f]{64}$/.test(commitHash)
          ? await resolveObjectAddress(projectId, 'commit', commitHash).catch(() => null)
          : null;
      if (!isCurrent()) return;
      router.push(
        repositoryPath && address
          ? repositoryObjectHref(repositoryPath, 'commits', address.number, params)
          : repositoryBranchHref(
              repositoryPath ?? getProjectIdRepoPath(projectId),
              '',
              branch,
              params
            )
      );
    },
    [captureNavigation, pathname, projectId, repositoryPath, resolveObjectAddress, router]
  );

  return (
    <WorkspaceMaterialInventoryContext.Provider
      value={{
        open: openMaterials,
        loading: !needsMaterials || projectMaterials.loading,
        error: projectMaterials.error,
        retry: projectMaterials.refresh,
      }}
    >
      <div className="flex h-full min-h-0 flex-col">
        <BranchLoadError
          error={branchesError}
          loading={branchesLoading}
          onRetry={refreshBranches}
        />
        {!(branchesError && !branchKnown && !hasMatchingPersistedWorkspace && !navigationError) && (
          <WorkspaceWorkbench
            branchOptions={branches}
            candidates={visibleCandidates}
            errorMessage={navigationError ?? undefined}
            key={projectId}
            projectId={projectId}
            selectedWorkspaceId={selectedWorkspaceId}
            viewState={workbenchLoading ? 'loading' : navigationError ? 'error' : 'ready'}
            onSelectedWorkspaceChange={branch ? undefined : handleWorkspaceSelect}
            onSourceMaterialUploaded={onSourceMaterialUploaded}
            onViewCommitInState={handleViewCommitInState}
            onWorkspacesRefresh={projectWorkspaces.refresh}
            onWorkspaceBranchChange={handleWorkspaceBranchChange}
            onCreateWorkspaceBranch={handleCreateWorkspaceBranch}
          />
        )}
      </div>
    </WorkspaceMaterialInventoryContext.Provider>
  );
}

function mergePersistedWorkspaceCandidates(
  starterCandidate: WorkspaceCandidate,
  persistedCandidates: WorkspaceCandidate[]
): WorkspaceCandidate[] {
  const mergedCandidates = persistedCandidates.map((persistedCandidate) =>
    mergeWorkspaceCandidate(
      starterCandidate,
      repairLeakedWorkspacePreviewCandidate(persistedCandidate, starterCandidate)
    )
  );
  const branchCandidates = mergedCandidates.filter(
    (candidate) => candidate.targetBranch === starterCandidate.targetBranch
  );
  const openWorkspace = branchCandidates.find((candidate) => candidate.status !== 'committed');
  if (openWorkspace) return mergedCandidates;

  const currentCommittedWorkspace = branchCandidates.find(
    (candidate) =>
      candidate.status === 'committed' &&
      candidate.lastCommitHash === starterCandidate.baseCommitHash
  );
  if (currentCommittedWorkspace) return mergedCandidates;

  const previousCommittedWorkspace = branchCandidates.find(
    (candidate) => candidate.status === 'committed'
  );
  if (previousCommittedWorkspace && starterCandidate.baseCommitHash) {
    const nextWorkspace = buildNextWorkspaceAtBranchHead(
      starterCandidate,
      previousCommittedWorkspace
    );
    return mergedCandidates.map((candidate) =>
      candidate.id === previousCommittedWorkspace.id ? nextWorkspace : candidate
    );
  }

  return [...mergedCandidates, starterCandidate];
}

function buildNextWorkspaceAtBranchHead(
  starterCandidate: WorkspaceCandidate,
  previousCommittedWorkspace: WorkspaceCandidate
): WorkspaceCandidate {
  return {
    ...starterCandidate,
    id: previousCommittedWorkspace.id,
    ...(previousCommittedWorkspace.revision === undefined
      ? {}
      : { revision: previousCommittedWorkspace.revision }),
    outputTargets:
      previousCommittedWorkspace.outputTargets.length > 0
        ? previousCommittedWorkspace.outputTargets
        : starterCandidate.outputTargets,
    schemaBindings: Array.isArray(previousCommittedWorkspace.schemaBindings)
      ? previousCommittedWorkspace.schemaBindings
      : starterCandidate.schemaBindings,
    sourceBundle: mergeSourceBundles(
      starterCandidate.sourceBundle,
      previousCommittedWorkspace.sourceBundle.filter((source) => source.type !== 'chat')
    ),
    yopsDraft: {
      id: previousCommittedWorkspace.yopsDraft.id,
      operations: [],
    },
  };
}

function mergeWorkspaceCandidate(
  previewCandidate: WorkspaceCandidate,
  persistedCandidate: WorkspaceCandidate
): WorkspaceCandidate {
  const persistedOutputTargets = Array.isArray(persistedCandidate.outputTargets)
    ? persistedCandidate.outputTargets
    : [];
  const persistedSchemaBindings = Array.isArray(persistedCandidate.schemaBindings)
    ? persistedCandidate.schemaBindings
    : previewCandidate.schemaBindings;

  return {
    ...previewCandidate,
    ...persistedCandidate,
    outputTargets:
      persistedOutputTargets.length > 0 ? persistedOutputTargets : previewCandidate.outputTargets,
    schemaBindings: persistedSchemaBindings,
    sourceBundle: mergeSourceBundles(
      previewCandidate.sourceBundle,
      persistedCandidate.sourceBundle
    ),
  };
}

function mergeSourceBundles(
  previewSources: SourceBundleItem[],
  persistedSources: SourceBundleItem[]
): SourceBundleItem[] {
  const mergedById = new Map<string, SourceBundleItem>();

  for (const source of persistedSources) {
    mergedById.set(source.id, source);
  }
  for (const source of previewSources) {
    if (!mergedById.has(source.id)) {
      mergedById.set(source.id, source);
    }
  }

  return Array.from(mergedById.values());
}
