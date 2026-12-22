'use client';

import { useParams, usePathname, useRouter, useSearchParams } from 'next/navigation';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CanvasWorkspace } from '@/components/canvas';
import { ProjectChecksPage } from '@/components/checks/ProjectChecksPage';
import { ErrorMessage, LoadingSpinner } from '@/components/layout/ApiStatus';
import { ProjectDemoTourOverlay } from '@/components/onboarding/ProjectDemoTourOverlay';
import { ProjectCommunityTab } from '@/components/project/ProjectCommunityTab';
import { useRepositoryProjectDetail } from '@/components/project/ProjectDetailContext';
import { ProjectReviewsTab } from '@/components/project/ProjectReviewsTab';
import { ProjectSchemasTab } from '@/components/project/ProjectSchemasTab';
import { ProjectShell } from '@/components/project/ProjectShell';
import { ProjectStateTab } from '@/components/project/ProjectStateTab';
import { ProjectWorkspacesEntry } from '@/components/project/ProjectWorkspacesEntry';
import {
  type ProjectTabId,
  parseProjectTab,
  resolveProjectTab,
} from '@/components/project/projectTabModel';
import { WorkspaceReviewHistory } from '@/components/workspaces/WorkspaceReviewHistory';
import { isRefHeadIntegrityInvalid } from '@/domain/format/errors';
import { checksReturnTo } from '@/domain/project/checks';
import { repositoryObjectHref } from '@/domain/project/objectLocation';
import {
  getCanonicalRepositoryPath,
  getProjectRepoPath,
  repositoryBranch,
  repositoryBranchHref,
  workspaceShellLocation,
} from '@/domain/project/repoPath';
import { toYSchemaValidationSummary } from '@/domain/project/yschemaValidation';
import { useCanvasDeletionWiring } from '@/hooks/canvas/useCanvasDeletionWiring';
import { useCanvasNodeActions } from '@/hooks/canvas/useCanvasNodeActions';
import {
  COMMIT_CREATED_EVENT,
  COMMITS_BROADCAST_CHANNEL,
  isCommitCreatedForProject,
} from '@/hooks/commits/commitEvents';
import { useIntroDemoCompletion } from '@/hooks/onboarding/useIntroDemoCompletion';
import { usePinsCrud } from '@/hooks/pins/usePinsCrud';
import { fetchLatestYSchemaValidation, runYSchemaValidation } from '@/queries/yschemaValidation';
import { useCanvasStore } from '@/store/canvasStore';
import { type ProjectSummary, useProjectStore } from '@/store/projectStore';
import { isIntroDemoQueryEnabled } from '@/utils/introDemo';
import { recordRecentProjectOpen } from '@/utils/recentProjects';

const RepositoryWorkspaceShell = lazy(
  () => import('@/components/project/RepositoryWorkspaceShell')
);

export default function ProjectDetailPage() {
  return (
    <Suspense>
      <WorkspaceReviewHistory>
        <ProjectDetailPageContent />
      </WorkspaceReviewHistory>
    </Suspense>
  );
}

interface ProjectDetailPageContentProps {
  commitAddress?: { id: string; number: string };
  directoryProject?: ProjectSummary;
  fixedReview?: { workspaceId: string; snapshotId: string; number: string };
  initialTabOverride?: ProjectTabId;
  projectIdOverride?: string;
  ownerSlugOverride?: string;
  namespaceIdOverride?: string | null;
  surface?: 'canvas' | 'repository';
  workspaceBranch?: string | null;
}

function isNotFoundError(error: Error | null): boolean {
  if (!error) return false;
  const normalized = error.message.toLowerCase();
  return normalized.includes('404') || normalized.includes('not found');
}

export function ProjectDetailPageContent({
  commitAddress,
  directoryProject,
  fixedReview,
  initialTabOverride,
  projectIdOverride,
  ownerSlugOverride,
  namespaceIdOverride,
  surface = 'repository',
  workspaceBranch,
}: ProjectDetailPageContentProps = {}) {
  const params = useParams<{ projectId?: string }>();
  const pathname = usePathname();
  const router = useRouter();
  const routeProjectId = typeof params.projectId === 'string' ? params.projectId : '';
  const projectId = projectIdOverride ?? routeProjectId;

  const searchParams = useSearchParams();
  const isCanvasSurface = surface === 'canvas';
  const activeTab = resolveProjectTab(
    initialTabOverride ?? parseProjectTab(searchParams.get('tab')),
    searchParams.get('schemaView')
  );
  const isSettingsRedirect = activeTab === 'settings';
  const isHistoryRedirect = activeTab === 'history';
  const isSchemaStudio = activeTab === 'schemas';
  const isSchemaRelease = activeTab === 'browse' && searchParams.get('schemaView') === 'release';
  const isEmbeddedCanvasSurface =
    !isCanvasSurface && activeTab === 'state' && searchParams.get('view') === 'canvas';
  const isCanvasActive = isCanvasSurface || isEmbeddedCanvasSurface;
  const showIntroDemo = isIntroDemoQueryEnabled(searchParams);
  const introDemoStage = searchParams.get('introDemoStage');
  // Old Leaf-tour bookmarks now lead to State delivery.
  const projectTourStage =
    introDemoStage === 'leaf' || introDemoStage === 'delivery' ? 'delivery' : 'details';
  const [projectTourOpen, setProjectTourOpen] = useState(showIntroDemo);
  const { completeIntroDemo } = useIntroDemoCompletion(projectId);

  useEffect(() => {
    if (showIntroDemo) setProjectTourOpen(true);
  }, [showIntroDemo]);

  useEffect(() => {
    if (!isSettingsRedirect && !isHistoryRedirect) return;
    const query = new URLSearchParams(searchParams.toString());
    query.delete('tab');
    router.replace(
      `/project/${encodeURIComponent(projectId)}/${isHistoryRedirect ? 'history' : 'settings'}${query.size ? `?${query}` : ''}${window.location.hash}`
    );
  }, [isHistoryRedirect, isSettingsRedirect, projectId, router, searchParams]);

  const projectFromStore = useProjectStore(
    (state) => state.details?.[projectId] ?? state.projects.find((item) => item.id === projectId)
  );
  const {
    project: fetchedProject,
    loading: projectLookupLoading,
    error: projectLookupError,
    retry: retryProjectDetail,
  } = useRepositoryProjectDetail(projectId || null);
  const [yschemaValidation, setYschemaValidation] = useState(() =>
    toYSchemaValidationSummary(null)
  );
  const [yschemaValidationRunning, setYschemaValidationRunning] = useState(false);
  const [yschemaValidationLoading, setYschemaValidationLoading] = useState(false);
  const [yschemaValidationError, setYschemaValidationError] = useState<string | null>(null);
  const projectBase = fetchedProject
    ? (projectFromStore ?? fetchedProject)
    : (directoryProject ?? projectFromStore);
  const project = useMemo(
    () => (projectBase ? { ...projectBase, yschemaValidation } : null),
    [projectBase, yschemaValidation]
  );
  const { fetch: fetchPins } = usePinsCrud();
  const { load: loadCanvas } = useCanvasNodeActions();
  useCanvasDeletionWiring(isCanvasActive);

  useEffect(() => {
    if (project) {
      recordRecentProjectOpen(project.id);
    }
  }, [project?.id]);

  // Canvas store for loading project data
  const canvasLoading = useCanvasStore((state) => state.loading);
  const canvasError = useCanvasStore((state) => state.loadError);
  const canvasAutoRefreshBlocked = isRefHeadIntegrityInvalid(canvasError);
  const loadedProjectId = useCanvasStore((state) => state.projectId);
  const closeNodeModal = useCanvasStore((state) => state.closeNodeModal);

  // Parse initial viewport from URL params
  const initialViewport = useMemo(() => {
    const zoom = searchParams.get('zoom');
    const x = searchParams.get('x');
    const y = searchParams.get('y');
    if (zoom !== null && x !== null && y !== null) {
      return { x: Number(x), y: Number(y), zoom: Number(zoom) };
    }
    return undefined;
  }, []); // intentionally empty — only read once on mount

  useEffect(() => {
    if (!isCanvasActive || !showIntroDemo) return;
    closeNodeModal();
  }, [closeNodeModal, isCanvasActive, showIntroDemo]);

  const handleViewportChange = useCallback((_viewport: { x: number; y: number; zoom: number }) => {
    // Viewport state is intentionally local to keep owner/repo URLs clean.
  }, []);

  useEffect(() => {
    if (activeTab !== 'state' || isCanvasSurface || !projectBase?.id) {
      setYschemaValidation(null);
      setYschemaValidationLoading(false);
      return;
    }

    let cancelled = false;
    setYschemaValidation(null);
    setYschemaValidationLoading(true);

    fetchLatestYSchemaValidation(projectBase.id)
      .then((run) => {
        if (!cancelled) setYschemaValidation(toYSchemaValidationSummary(run));
      })
      .catch(() => {
        if (!cancelled) setYschemaValidation(null);
      })
      .finally(() => {
        if (!cancelled) setYschemaValidationLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeTab, isCanvasSurface, projectBase?.id]);

  const handleRunYSchemaValidation = useCallback(
    async (commitHash: string, schemaName: string) => {
      if (!projectBase?.id) return;
      setYschemaValidationRunning(true);
      setYschemaValidationError(null);

      try {
        const run = await runYSchemaValidation(projectBase.id, {
          commit_hash: commitHash,
          schema_name: schemaName,
        });
        setYschemaValidation(toYSchemaValidationSummary(run));
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Validation run failed';
        setYschemaValidationError(message);
      } finally {
        setYschemaValidationRunning(false);
      }
    },
    [projectBase?.id]
  );

  // Load fresh project data whenever this page is entered. The canvas store
  // persists across routes, so returning from Chat after a commit must not
  // reuse a stale draft/staging view for the same project.
  useEffect(() => {
    if (isCanvasActive && projectId) {
      void loadCanvas(projectId);
    }
  }, [isCanvasActive, projectId, loadCanvas]);

  // Refresh project data when page becomes visible OR on a 30s polling interval.
  // This ensures canvas stays up-to-date when commits are created from Chat.
  const lastRefreshRef = useRef(0);
  useEffect(() => {
    if (!isCanvasActive || !projectId || canvasAutoRefreshBlocked) return;

    const refreshIfStale = () => {
      const now = Date.now();
      if (now - lastRefreshRef.current > 5000) {
        lastRefreshRef.current = now;
        // Use incremental merge to avoid clearing existing edges/positions
        void loadCanvas(projectId, { merge: true });
      }
    };

    // Refresh on tab re-focus
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') refreshIfStale();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    const refreshForCommit = (payload: unknown) => {
      if (!isCommitCreatedForProject(payload, projectId)) return;
      lastRefreshRef.current = 0; // bypass throttle for explicit commit signals
      refreshIfStale();
    };

    const onCommitCreated = (event: Event) => {
      refreshForCommit((event as CustomEvent<unknown>).detail);
    };
    window.addEventListener(COMMIT_CREATED_EVENT, onCommitCreated);

    // Poll every 30s while page is visible
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') refreshIfStale();
    }, 30_000);

    // Listen for commit broadcasts from chat page — refresh immediately
    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel(COMMITS_BROADCAST_CHANNEL);
      channel.onmessage = (event: MessageEvent<unknown>) => {
        refreshForCommit(event.data);
      };
    } catch {
      // BroadcastChannel not supported
    }

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener(COMMIT_CREATED_EVENT, onCommitCreated);
      clearInterval(interval);
      channel?.close();
    };
  }, [canvasAutoRefreshBlocked, isCanvasActive, projectId, loadCanvas]);

  // Initialize pins store for the project
  useEffect(() => {
    if (isCanvasActive && projectId) {
      void fetchPins(projectId);
    }
  }, [isCanvasActive, projectId, fetchPins]);

  // Show loading while projects list is still loading, or while confirming a
  // direct/new project URL that is not present in the list cache yet.
  const projectLookupPending = !projectBase && !projectLookupError;

  if (isSettingsRedirect || isHistoryRedirect) {
    return null;
  }

  if ((projectLookupLoading && !project) || projectLookupPending) {
    return (
      <div className="flex h-full flex-col">
        <LoadingSpinner message="Loading project..." />
      </div>
    );
  }

  const notFound = isNotFoundError(projectLookupError);
  const detailAccessFailed =
    projectLookupError &&
    'code' in projectLookupError &&
    ['UNAUTHORIZED', 'FORBIDDEN', 'SESSION_NOT_CURRENT', 'NOT_FOUND'].includes(
      String(projectLookupError.code)
    );
  if (projectLookupError && !notFound && (!directoryProject || detailAccessFailed)) {
    return (
      <div className="flex h-full flex-col">
        <ErrorMessage error={projectLookupError} onRetry={retryProjectDetail} />
      </div>
    );
  }

  // Show not-found page only when a single-project lookup confirms it.
  if (!project || notFound) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-8">
        <div className="rounded-2xl bg-muted/50 p-8 text-center backdrop-blur-sm">
          <p className="text-lg font-semibold text-foreground">Project not found</p>
          <p className="mt-1 text-sm text-muted-foreground">
            The project <code className="rounded bg-muted px-1.5 py-0.5 text-xs">{projectId}</code>{' '}
            does not exist or was deleted.
          </p>
          <button
            onClick={() => router.push('/')}
            className="mt-4 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
            type="button"
          >
            Back to projects
          </button>
        </div>
      </div>
    );
  }

  if (isCanvasSurface) {
    if (canvasLoading || loadedProjectId !== projectId) {
      return (
        <div className="flex h-full flex-col">
          <LoadingSpinner message="Loading project data..." />
        </div>
      );
    }

    if (canvasError) {
      return (
        <div className="flex h-full flex-col">
          <ErrorMessage
            error={canvasError}
            onRetry={() => projectId && void loadCanvas(projectId)}
          />
        </div>
      );
    }

    return (
      <div className="flex h-full min-h-0 flex-col">
        <CanvasWorkspace
          key={projectId}
          projectName={project.name}
          focusedCommitHash={commitAddress?.id}
          stateHref={
            commitAddress && project.canonical_path
              ? repositoryObjectHref(
                  project.canonical_path,
                  'commits',
                  commitAddress.number,
                  new URLSearchParams({ view: 'overview' })
                )
              : repositoryBranchHref(
                  getProjectRepoPath(project),
                  '',
                  repositoryBranch(pathname, searchParams) ?? 'main',
                  new URLSearchParams({ view: 'overview' })
                )
          }
          initialViewport={initialViewport}
          onViewportChange={handleViewportChange}
        />
        <ProjectDemoTourOverlay
          open={projectTourOpen}
          onClose={() => setProjectTourOpen(false)}
          onDone={() => setProjectTourOpen(false)}
          onSkip={() => void completeIntroDemo()}
          interactionMode="guided"
          stage={projectTourStage}
        />
      </div>
    );
  }

  const renderStateTab = () => {
    return (
      <ProjectStateTab
        key={projectId}
        onRunValidation={
          projectIdOverride && !fetchedProject ? undefined : handleRunYSchemaValidation
        }
        projectId={projectId}
        commitAddress={commitAddress}
        projectName={project.name}
        projectDescription={project.description}
        projectOwner={project.owner}
        repositoryNamespace={project.namespace ?? ownerSlugOverride}
        projectVisibility={project.visibility}
        repositoryProfile={project.repositoryProfile}
        repositoryPath={project.canonical_path ?? undefined}
        canManageAgentAccess={fetchedProject?.canManageAgentAccess === true}
        canEditRepository={projectIdOverride ? fetchedProject?.canEdit === true : project.canEdit}
        detailsError={directoryProject ? projectLookupError?.message : undefined}
        onRetryDetails={retryProjectDetail}
        validation={project.yschemaValidation}
        validationError={yschemaValidationError}
        validationLoading={yschemaValidationLoading}
        validationRunning={yschemaValidationRunning}
      />
    );
  };

  const shellBranch = repositoryBranch(pathname, searchParams) ?? 'main';
  const activeContent = (() => {
    switch (activeTab) {
      case 'checks':
        return <ProjectChecksPage projectId={projectId} />;
      case 'schemas':
      case 'discover':
      case 'browse':
        return <ProjectSchemasTab projectId={projectId} tab={activeTab} />;
      case 'workspace-shell':
        return (
          <Suspense fallback={<LoadingSpinner message="Loading workspace…" />}>
            <RepositoryWorkspaceShell
              key={JSON.stringify([projectId, shellBranch])}
              projectId={projectId}
              name={project.name}
              description={project.description}
              branch={shellBranch}
              onBranchChange={(branch) =>
                router.push(workspaceShellLocation(getProjectRepoPath(project), branch), {
                  scroll: false,
                })
              }
              canEdit={(projectIdOverride ? fetchedProject?.canEdit : project.canEdit) === true}
            />
          </Suspense>
        );
      case 'workspaces':
        return (
          <ProjectWorkspacesEntry
            projectId={projectId}
            workspaceBranch={workspaceBranch}
            fixedReview={fixedReview}
          />
        );
      case 'reviews':
        return (
          <ProjectReviewsTab
            canEdit={(projectIdOverride ? fetchedProject?.canEdit : project.canEdit) === true}
            reviewSource={checksReturnTo(searchParams.get('returnTo'), projectId, pathname)}
            initialPullRequestNumber={Number(searchParams.get('pr')) || undefined}
            initialDetailTab={searchParams.get('prTab') ?? undefined}
            initialCheckId={
              searchParams.get('prTab') === 'checks' && searchParams.getAll('prCheck').length === 1
                ? searchParams.get('prCheck') || undefined
                : undefined
            }
            onDetailTabChange={(tab) => {
              const next = new URLSearchParams(searchParams.toString());
              next.set('prTab', tab);
              if (tab !== 'checks') next.delete('prCheck');
              router.replace(`${pathname}?${next}`, { scroll: false });
            }}
            key={projectId}
            onPullRequestNumberChange={(number) => {
              const next = new URLSearchParams(searchParams.toString());
              next.delete('prCheck');
              if (number) next.set('pr', String(number));
              else {
                next.delete('pr');
                next.delete('prTab');
                next.delete('returnTo');
              }
              const query = next.toString();
              const href = query ? `${pathname}?${query}` : pathname;
              if (number) router.push(href, { scroll: false });
              else router.replace(href, { scroll: false });
            }}
            projectId={projectId}
            repositoryPath={getCanonicalRepositoryPath(pathname)}
          />
        );
      case 'community':
        return (
          <ProjectCommunityTab
            projectId={projectId}
            namespaceId={
              fetchedProject?.namespaceId === undefined
                ? namespaceIdOverride
                : fetchedProject.namespaceId
            }
          />
        );
      default:
        return renderStateTab();
    }
  })();

  return (
    <>
      <ProjectShell
        activeTab={activeTab}
        branch={workspaceBranch ?? repositoryBranch(pathname, searchParams)}
        immersive={isSchemaStudio || isSchemaRelease}
        ownerSlug={project.namespace ?? ownerSlugOverride}
        pageTitle={
          fixedReview
            ? `Review #${fixedReview.number}`
            : commitAddress
              ? `Commit #${commitAddress.number}`
              : activeTab === 'workspaces' && searchParams.get('reviewSnapshot')
                ? 'Review'
                : workspaceBranch
                  ? `Workspace · ${workspaceBranch}`
                  : undefined
        }
        project={project}
        projectIdNavigation={!!routeProjectId}
        pullRequestNumber={Number(searchParams.get('pr')) || undefined}
        workspaceId={searchParams.get('workspace')}
      >
        {activeContent}
      </ProjectShell>
      {isEmbeddedCanvasSurface ? (
        <ProjectDemoTourOverlay
          interactionMode="guided"
          onClose={() => setProjectTourOpen(false)}
          onDone={() => setProjectTourOpen(false)}
          onSkip={() => void completeIntroDemo()}
          open={projectTourOpen}
          stage={projectTourStage}
        />
      ) : null}
    </>
  );
}
