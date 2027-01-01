'use client';

import Link from 'next/link';
import { notFound, useRouter } from 'next/navigation';
import { Suspense, useContext, useEffect } from 'react';
import { ProjectDetailPageContent } from '@/app/project/[projectId]/page';
import { ErrorMessage, LoadingSpinner } from '@/components/layout/ApiStatus';
import { NewRepositoryPage } from '@/components/project/NewRepositoryPage';
import { OrganizationSettingsPage } from '@/components/project/OrganizationSettingsPage';
import { PermanentFilePage } from '@/components/project/PermanentFilePage';
import { PublicRepositoryPage } from '@/components/project/PublicRepositoryPage';
import { parseProjectTab } from '@/components/project/projectTabModel';
import { RepositoryFrame, RepositoryViewLoading } from '@/components/project/RepositoryFrame';
import { RepositoryNestedPage } from '@/components/project/RepositoryNestedPage';
import {
  RepositoryAddressContext,
  useRepositoryBranches,
  useRepositoryRouteParams,
} from '@/components/project/RepositoryRouteContext';
import { RepositoryUnavailable } from '@/components/project/RepositoryUnavailable';
import { Button } from '@/components/ui/button';
import { useWorkspaceLocation } from '@/components/workspaces/WorkspaceReviewHistory';
import {
  numberedRepositoryObject,
  permanentFile,
  repositoryObjectHref,
} from '@/domain/project/objectLocation';
import { getProjectIdRepoPath, repositoryBranchRoute } from '@/domain/project/repoPath';
import {
  isRetiredRepositoryLocation,
  isSupportedRepositorySuffix,
  repositoryLocation,
} from '@/domain/project/repositoryLocation';
import { useRepositoryObjectAddress } from '@/hooks/projects/useRepositoryObjectAddress';
import { useProjectStore } from '@/store/projectStore';
import { carryRepositorySettingsReturn } from '@/utils/repositorySettingsReturn';

function OwnerRepoProjectPageContent() {
  const { owner, segments, creating, organizationSettings } = useRepositoryRouteParams();
  const { pathname, params } = useWorkspaceLocation();
  const router = useRouter();
  // Preserve the URL's encoded suffix: encoding route params again can turn
  // %3A into %253A on every canonical redirect and prevent the route from settling.
  const suffixSegments = pathname.split('/').slice(3);
  const suffix = suffixSegments.length ? `/${suffixSegments.join('/')}` : '';
  const repositoryPath = pathname.split('/').slice(0, 3).join('/');
  const knownProject = useProjectStore(
    (state) =>
      Object.values(state.details).find((project) => project.canonical_path === repositoryPath) ??
      state.projects.find((project) => project.canonical_path === repositoryPath)
  );
  const branchRoute = repositoryBranchRoute(suffix);
  const routeBranch = branchRoute?.branch ?? null;
  const numbered = numberedRepositoryObject(suffix);
  // Native History selections update the pathname without replacing the mounted
  // Next route. Its catch-all params can still describe the original branch list.
  const viewIndex = branchRoute ? 2 : 0;
  const pageSegments = (suffixSegments[viewIndex] === 'history' ? suffixSegments : segments).slice(
    viewIndex
  );
  const historyPreview = numbered?.section === 'history' && params.get('view') === 'list';
  const view =
    numbered?.section === 'reviews'
      ? 'workspaces'
      : numbered?.section === 'commits'
        ? 'state'
        : (pageSegments[0] ?? 'state');
  const query = params.toString();
  const { current, directoryStateEntry, retry } = useContext(RepositoryAddressContext);
  const address = current?.address;
  const invalidBranch =
    !branchRoute && ['.', '..'].includes(new URLSearchParams(query).get('branch')?.trim() ?? '');
  const supported = isSupportedRepositorySuffix(suffix) && !invalidBranch;
  const search = new URLSearchParams(query);
  const legacyView = branchRoute || pageSegments.length ? view : (search.get('tab') ?? view);
  // The live Workspace validates its branch while the workspace list loads.
  const liveWorkspace =
    legacyView === 'workspaces' &&
    !numbered &&
    !search.has('reviewSnapshot') &&
    search.get('reviewPane') !== 'checks';
  const branchForPage =
    liveWorkspace ||
    legacyView === 'workspace-shell' ||
    (legacyView === 'workspaces' && search.has('reviewSnapshot'))
      ? null
      : (routeBranch ??
        (!numbered && legacyView === 'state' && !search.get('commit')
          ? search.get('branch')?.trim() || 'main'
          : null));
  // The picker and the branch route share an inventory across selections.
  // Only a branch route requires its branch to exist.
  const historyList =
    view === 'history' && (historyPreview || (!numbered && !search.has('commit')));
  const branches = useRepositoryBranches(
    address?.project_id ?? null,
    Boolean(supported && address && (branchForPage || historyList))
  );
  const legacySnapshot =
    legacyView === 'workspaces' && search.get('reviewPane') !== 'checks'
      ? search.get('reviewSnapshot')
      : null;
  const legacyCommit =
    legacyView === 'state' || legacyView === 'history' ? search.get('commit') : null;
  const exactSnapshot =
    legacySnapshot && /^rvs_[0-9a-f]{32}$/.test(legacySnapshot) ? legacySnapshot : undefined;
  const exactCommit =
    legacyCommit && /^sha256:[0-9a-f]{64}$/.test(legacyCommit) ? legacyCommit : undefined;
  const object = useRepositoryObjectAddress(
    supported && address?.canonical_path ? address.project_id : undefined,
    numbered?.kind ?? (exactSnapshot ? 'review' : 'commit'),
    historyPreview ? undefined : (numbered?.number ?? exactSnapshot ?? exactCommit)
  );
  const resolvingExactObject = Boolean((exactSnapshot || exactCommit) && object.isLoading);
  let target =
    address && supported && !resolvingExactObject
      ? repositoryLocation(
          address.canonical_path ?? getProjectIdRepoPath(address.project_id),
          suffix,
          query,
          '',
          repositoryPath
        )
      : null;
  if (target && address?.canonical_path && !numbered && object.data) {
    if (
      exactSnapshot &&
      search.getAll('reviewSnapshot').length === 1 &&
      search.getAll('workspace').length === 1 &&
      object.data.id === exactSnapshot &&
      object.data.workspaceId === search.get('workspace')
    ) {
      target = repositoryObjectHref(address.canonical_path, 'reviews', object.data.number, search);
    } else if (exactCommit) {
      if (legacyView === 'history' && routeBranch) search.set('branch', routeBranch);
      target =
        legacyView === 'history'
          ? repositoryObjectHref(address.canonical_path, 'history', object.data.number, search)
          : repositoryLocation(address.canonical_path, `/commits/${object.data.number}`, query);
    }
  }
  const canonicalizing = target !== null && target !== `${pathname}${query ? `?${query}` : ''}`;
  useEffect(() => {
    if (!canonicalizing || !target) return;
    if (address && suffix === '/settings') {
      carryRepositorySettingsReturn(address.project_id, target.split('?')[0], repositoryPath);
    }
    router.replace(`${target}${window.location.hash}`, { scroll: false });
  }, [address, canonicalizing, repositoryPath, router, suffix, target]);

  if (creating) return <NewRepositoryPage />;
  if (organizationSettings) return <OrganizationSettingsPage ownerSlug={owner} />;
  if (isRetiredRepositoryLocation(suffix, search)) notFound();
  if (!current || canonicalizing || resolvingExactObject) {
    return <RepositoryViewLoading project={knownProject} />;
  }
  if (current.error) {
    const code = 'code' in current.error ? current.error.code : undefined;
    if (code === 'NOT_FOUND' || code === 'FORBIDDEN') {
      return <PublicRepositoryPage viewer="member" unavailable={<RepositoryUnavailable />} />;
    }
    return (
      <RepositoryFrame>
        <ErrorMessage error={current.error} onRetry={retry} />
      </RepositoryFrame>
    );
  }
  if (!address) return null;
  const numberMissing =
    numbered && (object.error as { code?: string } | null)?.code === 'NOT_FOUND';
  if (!supported || numberMissing)
    return (
      <RepositoryFrame>
        <div className="flex flex-col items-center gap-4 p-8 text-center">
          <h1 className="font-medium">This page does not exist</h1>
          <Button asChild variant="outline">
            <Link href={address.canonical_path ?? getProjectIdRepoPath(address.project_id)}>
              Back to the project
            </Link>
          </Button>
        </div>
      </RepositoryFrame>
    );
  if (!address.canonical_path)
    return <LoadingSpinner message="Opening repository by ID; its name needs migration." />;
  const file = permanentFile(suffix);
  if (file)
    return (
      <PermanentFilePage
        key={suffix}
        projectId={address.project_id}
        repositoryPath={address.canonical_path}
        {...file}
      />
    );
  if (branchForPage && !branches.branches.includes(branchForPage)) {
    const readsHeadDirectly = legacyView === 'state';
    const studioSelectsWorkspace =
      legacyView === 'schemas' && search.get('schemaView') !== 'review';
    if (branches.loading && !readsHeadDirectly && !studioSelectsWorkspace)
      return <RepositoryViewLoading />;
    if (!branches.loading && branches.error && !(readsHeadDirectly && directoryStateEntry))
      return (
        <RepositoryFrame>
          <ErrorMessage error={new Error(branches.error)} onRetry={branches.refresh} />
        </RepositoryFrame>
      );
    if (!branches.loading && !branches.error)
      return (
        <p role="alert" className="p-6">
          There is no branch called {branchForPage}.
          {branchForPage !== 'main' && (
            <>
              {' It may have been deleted. '}
              <Link
                className="font-semibold underline underline-offset-2"
                href={address.canonical_path ?? getProjectIdRepoPath(address.project_id)}
              >
                Go to main
              </Link>
            </>
          )}
        </p>
      );
  }
  if (numbered && !historyPreview) {
    if (object.isLoading) return <RepositoryViewLoading />;
    if (!object.data || (numbered.kind === 'review' && !object.data.workspaceId))
      return (
        <RepositoryFrame>
          <ErrorMessage
            error={object.error ?? new Error('Repository object not found.')}
            onRetry={object.refetch}
          />
        </RepositoryFrame>
      );
  }
  if (
    [
      'settings',
      'diff',
      'merge',
      'changes',
      'checks',
      'reviews',
      'issues',
      'history',
      'sources',
    ].includes(view)
  )
    return (
      <RepositoryNestedPage
        key={address.project_id}
        projectId={address.project_id}
        segments={pageSegments}
        historyBranches={historyList ? branches : undefined}
        commitHash={numbered?.kind === 'commit' ? object.data?.id : undefined}
      />
    );
  return (
    <ProjectDetailPageContent
      key={address.project_id}
      initialTabOverride={parseProjectTab(view)}
      ownerSlugOverride={address.namespace ?? undefined}
      namespaceIdOverride={address.namespace_id}
      projectIdOverride={address.project_id}
      directoryProject={directoryStateEntry?.project}
      workspaceBranch={
        numbered?.kind === 'review'
          ? object.data?.branch
          : view === 'workspaces'
            ? routeBranch
            : null
      }
      commitAddress={numbered?.kind === 'commit' && object.data ? object.data : undefined}
      fixedReview={
        numbered?.kind === 'review' && object.data?.workspaceId
          ? {
              workspaceId: object.data.workspaceId,
              snapshotId: object.data.id,
              number: numbered.number,
            }
          : undefined
      }
    />
  );
}

export default function OwnerRepoProjectPage() {
  return (
    <Suspense fallback={null}>
      <OwnerRepoProjectPageContent />
    </Suspense>
  );
}
