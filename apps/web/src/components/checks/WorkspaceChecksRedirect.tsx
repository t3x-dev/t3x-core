'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import { checksHref } from '@/domain/project/checks';
import { getCanonicalRepositoryPath } from '@/domain/project/repoPath';

/** Resolve legacy bookmarks without mounting the authoring workbench. */
export function WorkspaceChecksRedirect({
  projectId,
  workspaceId,
  reviewNumber,
}: {
  projectId: string;
  workspaceId?: string;
  reviewNumber?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = new URLSearchParams(useSearchParams().toString());
  params.delete('reviewPane');
  if (!reviewNumber) params.set('workspaceMode', 'review');
  const snapshotId = params.get('reviewSnapshot');
  const href = checksHref(projectId, {
    repositoryPath: getCanonicalRepositoryPath(pathname),
    recordId: reviewNumber
      ? `review-${reviewNumber}`
      : snapshotId
        ? `review:${snapshotId}`
        : undefined,
    workspace: reviewNumber ? undefined : (workspaceId ?? params.get('workspace') ?? undefined),
    returnTo: pathname + (params.size ? '?' + params : ''),
  });
  useEffect(() => {
    router.replace(href);
  }, [router, href]);
  return (
    <p className="p-6 text-sm">
      Opening repository Run… <Link href={href}>Continue to Run</Link>
    </p>
  );
}
