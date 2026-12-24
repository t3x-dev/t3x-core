'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { checksHref } from '@/domain/project/checks';
import { historyCommitHref } from '@/domain/project/objectLocation';
import { getCanonicalRepositoryPath, getProjectIdHistoryPath } from '@/domain/project/repoPath';
import { workspaceReviewHref } from '@/domain/workspaces/reviewNavigation';
import { commitReviewTarget } from '@/domain/workspaces/reviewRecord';
import { useProjectChecks } from '@/hooks/projects/useProjectChecks';
import type { ApiCommit } from '@/types/api';
import { safeInternalReturnTo } from '@/utils/navigationReturn';

/** Mounted only for the selected Commit, never once per timeline row. */
export function CommitReviewLink({
  commit,
  inWorkspace,
  className,
}: {
  commit: ApiCommit;
  inWorkspace?: boolean;
  className?: string;
}) {
  const projectId = commit.project_id;
  const path = usePathname();
  const params = new URLSearchParams(useSearchParams().toString());
  const repositoryPath = getCanonicalRepositoryPath(path);
  const { current } = useProjectChecks(
    projectId,
    undefined,
    new URLSearchParams({ kind: 'review', commit: commit.hash }).toString()
  );
  if (!current || (!current.error && !current.records.length)) return null;
  const target =
    current.records.length === 1 && !current.next
      ? commitReviewTarget(current.records[0], commit.hash)
      : null;
  // Keep the selected revision and filters without nesting previous Review return links.
  const source = new URL(safeInternalReturnTo(params.get('returnTo'), '/'), 'https://t3x.local');
  params.delete('returnTo');
  if (
    repositoryPath &&
    source.pathname.startsWith(repositoryPath + '/branches/') &&
    source.pathname.endsWith('/history') &&
    !source.searchParams.has('commit')
  ) {
    source.searchParams.delete('returnTo');
    params.set('returnTo', source.pathname + source.search);
  }
  const history = inWorkspace
    ? getProjectIdHistoryPath(projectId, { repositoryPath, branch: commit.branch })
    : path + (params.size ? '?' + params : '');
  const returnTo = historyCommitHref(history, commit);
  const href = target
    ? workspaceReviewHref(projectId, target.workspace, { ...target, repositoryPath, returnTo })
    : checksHref(projectId, { repositoryPath, commit: commit.hash, returnTo });
  return (
    <Link
      href={href}
      className={className}
      target={inWorkspace ? '_blank' : undefined}
      rel={inWorkspace ? 'noopener noreferrer' : undefined}
    >
      {target
        ? target.original
          ? 'View original review'
          : 'View result snapshot'
        : current.error
          ? 'Review unavailable · Open Run'
          : 'View review records in Run'}
      {inWorkspace && <span className="sr-only"> (opens in a new tab)</span>}
    </Link>
  );
}
