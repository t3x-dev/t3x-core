'use client';

import { useRouter } from 'next/navigation';
import { type ComponentProps, lazy, Suspense, useEffect } from 'react';
import { LoadingSpinner } from '@/components/layout/ApiStatus';
import { useWorkspaceLocation } from '@/components/workspaces/WorkspaceReviewHistory';
import { accountWorkspaceHref, repositoryBranch } from '@/domain/project/repoPath';

const loadWorkspaces = () => import('./ProjectWorkspacesTab');
const Workspaces = lazy(() =>
  loadWorkspaces().then(({ ProjectWorkspacesTab }) => ({ default: ProjectWorkspacesTab }))
);

export function preloadProjectWorkspaces() {
  void loadWorkspaces().catch(() => {});
}

export function ProjectWorkspacesEntry(props: ComponentProps<typeof Workspaces>) {
  const router = useRouter();
  const { pathname, params } = useWorkspaceLocation();
  const live =
    !props.fixedReview && !params.has('reviewSnapshot') && params.get('reviewPane') !== 'checks';
  const href = live
    ? accountWorkspaceHref(
        props.projectId,
        props.workspaceBranch ?? repositoryBranch(pathname, params),
        new URLSearchParams(params.toString())
      )
    : null;
  useEffect(() => {
    if (href) router.replace(href + window.location.hash, { scroll: false });
  }, [href, router]);
  if (href) return <LoadingSpinner message="Opening Workspace…" />;
  return (
    <Suspense fallback={<LoadingSpinner message="Loading Workspace…" />}>
      <Workspaces {...props} />
    </Suspense>
  );
}
