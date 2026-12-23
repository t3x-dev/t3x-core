'use client';

import { CircleAlert, GitBranch, GitCommitHorizontal, GitPullRequest, Plus } from 'lucide-react';
import Link from 'next/link';
import { workspaceShellLocation } from '@/domain/project/repoPath';
import { useBranches } from '@/hooks/shared/useBranches';
import styles from './ProjectReviewsList.module.css';
import { StartRow } from './RepositoryStart';

export function FirstPullRequest({
  projectId,
  base,
  canEdit,
  preferredBase,
  onCompare,
}: {
  projectId: string;
  base: string;
  canEdit: boolean;
  preferredBase: string;
  onCompare: (branch: string) => void;
}) {
  // Only read the branch inventory for an empty repository list. Eligibility
  // still comes from the comparison endpoint when the user starts a PR.
  const { branches, branchHeads, loading, error, refresh, hasFullList } = useBranches(
    projectId,
    canEdit
  );
  if (!canEdit) return <StartRow icon={GitPullRequest} title="No pull requests yet" />;
  if (error)
    return (
      <div role="alert">
        <StartRow icon={CircleAlert} title="Branches unavailable">
          <button type="button" onClick={() => void refresh()}>
            Retry
          </button>
        </StartRow>
      </div>
    );
  if (loading || !hasFullList)
    return <output className={styles.startLoading}>Checking branches…</output>;
  const target =
    branches.includes(preferredBase) && branchHeads[preferredBase]
      ? preferredBase
      : branches.find((name) => branchHeads[name]);
  if (
    target &&
    branches.some((name) => branchHeads[name] && branchHeads[name] !== branchHeads[target])
  ) {
    return (
      <StartRow icon={GitPullRequest} title="Compare changes between branches">
        <button type="button" data-primary aria-label="Create PR" onClick={() => onCompare(target)}>
          <Plus size={15} aria-hidden="true" /> New pull request
        </button>
      </StartRow>
    );
  }
  const source = branches.find((name) => name !== target);
  const branch = source ?? target;
  if (!branch)
    return (
      <StartRow icon={GitBranch} title="No branches available">
        <button type="button" onClick={() => void refresh()}>
          Refresh
        </button>
      </StartRow>
    );
  return (
    <StartRow
      icon={target ? GitBranch : GitCommitHorizontal}
      title={
        !target ? 'No commits yet' : source ? 'No changes to compare' : 'Create a second branch'
      }
      detail={
        !target
          ? `Commit to ${branch} before comparing branches.`
          : source
            ? `Commit changes on ${branch}.`
            : 'Open tools → Branches'
      }
    >
      <Link href={workspaceShellLocation(base, branch)} data-primary prefetch={false}>
        Open Workspace
      </Link>
    </StartRow>
  );
}
