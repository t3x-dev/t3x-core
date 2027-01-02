'use client';

import { useParams, usePathname, useRouter, useSearchParams } from 'next/navigation';
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { ProjectChecksPage } from '@/components/checks/ProjectChecksPage';
import { ErrorMessage, LoadingSpinner } from '@/components/layout/ApiStatus';
import { ProjectCommunityTab } from '@/components/project/ProjectCommunityTab';
import { useRepositoryProjectDetail } from '@/components/project/ProjectDetailContext';
import { ProjectSchemasTab } from '@/components/project/ProjectSchemasTab';
import { ProjectShell } from '@/components/project/ProjectShell';
import { ProjectStateTab } from '@/components/project/ProjectStateTab';
import { ProjectWorkspacesEntry } from '@/components/project/ProjectWorkspacesEntry';
import { PullRequestPage } from '@/components/project/PullRequestPage';
import {
  type ProjectTabId,
  parseProjectTab,
  resolveProjectTab,
} from '@/components/project/projectTabModel';
import { ProjectReviewsPage } from '@/components/reviews/ProjectReviewsPage';
import { WorkspaceReviewHistory } from '@/components/workspaces/WorkspaceReviewHistory';
import { checksReturnTo } from '@/domain/project/checks';
import {
  getCanonicalRepositoryPath,
  getProjectRepoPath,
  pullRequestsHref,
  repositoryBranch,
  workspaceShellLocation,
} from '@/domain/project/repoPath';
import { toYSchemaValidationSummary } from '@/domain/project/yschemaValidation';
import { fetchLatestYSchemaValidation, runYSchemaValidation } from '@/queries/yschemaValidation';
import { type ProjectSummary, useProjectStore } from '@/store/projectStore';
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
  workspaceBranch,
}: ProjectDetailPageContentProps = {}) {
  const params = useParams<{ projectId?: string }>();
  const pathname = usePathname();
  const router = useRouter();
  const routeProjectId = typeof params.projectId === 'string' ? params.projectId : '';
  const projectId = projectIdOverride ?? routeProjectId;

  const searchParams = useSearchParams();
  const activeTab = resolveProjectTab(
    initialTabOverride ?? parseProjectTab(searchParams.get('tab')),
    searchParams.get('schemaView')
  );
  const isSettingsRedirect = activeTab === 'settings';
  const isHistoryRedirect = activeTab === 'history';
  const pullRequest = Number(searchParams.get('pr')) || undefined;
  // The list of pull requests is the page Reviews. An old link to it still works.
  const isOldPullRequestList =
    activeTab === 'reviews' &&
    !pullRequest &&
    !searchParams.has('new') &&
    (pathname.endsWith('/pull-requests') || searchParams.get('tab') === 'pull-requests');
  useEffect(() => {
    if (isOldPullRequestList) router.replace(pullRequestsHref(projectId, pathname));
  }, [isOldPullRequestList, pathname, projectId, router]);
  const isSchemaStudio = activeTab === 'schemas';
  const isSchemaRelease = activeTab === 'browse' && searchParams.get('schemaView') === 'release';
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
  useEffect(() => {
    if (project) {
      recordRecentProjectOpen(project.id);
    }
  }, [project?.id]);

  useEffect(() => {
    if (activeTab !== 'state' || !projectBase?.id) {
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
  }, [activeTab, projectBase?.id]);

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

  // Show loading while projects list is still loading, or while confirming a
  // direct/new project URL that is not present in the list cache yet.
  const projectLookupPending = !projectBase && !projectLookupError;

  if (isSettingsRedirect || isHistoryRedirect || isOldPullRequestList) {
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
            The project <code className="rounded bg-muted px-2 py-0.5 text-xs">{projectId}</code>{' '}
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
        startedFrom={fetchedProject?.startedFrom}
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

  const canEdit = (projectIdOverride ? fetchedProject?.canEdit : project.canEdit) === true;
  const shellBranch = repositoryBranch(pathname, searchParams) ?? 'main';
  const activeContent = (() => {
    switch (activeTab) {
      case 'checks':
        return <ProjectChecksPage projectId={projectId} />;
      case 'schemas':
      case 'discover':
      case 'browse':
        return <ProjectSchemasTab projectId={projectId} tab={activeTab} canEdit={canEdit} />;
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
              canEdit={canEdit}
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
        if (!pullRequest && !(searchParams.has('new') && canEdit))
          return <ProjectReviewsPage projectId={projectId} />;
        return (
          <PullRequestPage
            canEdit={canEdit}
            reviewSource={checksReturnTo(searchParams.get('returnTo'), projectId, pathname)}
            startFrom={searchParams.get('from') ?? undefined}
            startIntoOriginal={searchParams.get('into') === 'original'}
            initialPullRequestNumber={pullRequest}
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
              next.delete('new');
              next.delete('from');
              next.delete('into');
              next.set('pr', String(number));
              router.push(`${pathname}?${next}`, { scroll: false });
            }}
            onBack={() => {
              const root = getCanonicalRepositoryPath(pathname);
              router.push(root ? `${root}/reviews` : `${pathname}?tab=reviews`);
            }}
            projectId={projectId}
            repositoryPath={getCanonicalRepositoryPath(pathname)}
          />
        );
      case 'community':
        return (
          <ProjectCommunityTab
            projectId={projectId}
            canManagePeople={fetchedProject?.canManageAgentAccess}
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
    <ProjectShell
      activeTab={activeTab}
      selectedTab={fixedReview ? 'reviews' : undefined}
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
  );
}
