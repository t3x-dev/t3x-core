'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { WorkspaceChecksRedirect } from '@/components/checks/WorkspaceChecksRedirect';
import { LoadingSpinner } from '@/components/layout/ApiStatus';
import { useWorkspaceLocation } from '@/components/workspaces/WorkspaceReviewHistory';
import { WorkspaceSnapshotReview } from '@/components/workspaces/WorkspaceSnapshotReview';
import {
  getCanonicalRepositoryPath,
  getProjectIdRepoPath,
  repositoryBranch,
  workspaceShellLocation,
} from '@/domain/project/repoPath';
import { draftHref, isBranchDraft } from '@/domain/project/workspaceEntry';
import { useSessionUserId } from '@/hooks/shared/useSession';
import { useRepositoryViewData } from './RepositoryRouteContext';

interface ProjectWorkspacesTabProps {
  projectId: string;
  workspaceBranch?: string | null;
  fixedReview?: { workspaceId: string; snapshotId: string; number: string };
}

/** Fixed reviews, and links from before Workspace moved into the chat page. */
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
    <OldWorkspaceLink
      key={JSON.stringify([sessionUserId, projectId])}
      projectId={projectId}
      workspaceBranch={workspaceBranch}
    />
  );
}

/** Sends an old link to the same draft in Workspace. */
function OldWorkspaceLink({ projectId, workspaceBranch }: ProjectWorkspacesTabProps) {
  const router = useRouter();
  const userId = useSessionUserId();
  const { pathname, params } = useWorkspaceLocation();
  const base = getCanonicalRepositoryPath(pathname) ?? getProjectIdRepoPath(projectId);
  const branch = workspaceBranch ?? repositoryBranch(pathname, params);
  const workspaceId = params.get('workspace')?.trim();
  const tool = params.get('workspaceMode') === 'review' ? 'review' : undefined;
  const { workspaces } = useRepositoryViewData(projectId);
  const draft = workspaces.workspaces.find((item) => item.id === workspaceId);
  const known = branch && workspaceId && isBranchDraft(workspaceId, branch, userId);
  const href = !workspaceId
    ? workspaceShellLocation(base, branch)
    : draft
      ? draftHref(base, draft.targetBranch, draft.id, userId, tool)
      : known
        ? draftHref(base, branch, workspaceId, userId, tool)
        : undefined;
  useEffect(() => {
    if (href) router.replace(href, { scroll: false });
  }, [href, router]);
  if (href || workspaces.loading) return <LoadingSpinner message="Opening Workspace…" />;
  return (
    <div className="space-y-2 p-6 text-sm">
      <p role="alert">{workspaces.error ?? 'This draft was not found in this project.'}</p>
      <Link className="underline" href={workspaceShellLocation(base, branch)} prefetch={false}>
        Open Workspace
      </Link>
    </div>
  );
}
