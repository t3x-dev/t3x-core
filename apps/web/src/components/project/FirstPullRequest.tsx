'use client';

import { CircleAlert, GitBranch, GitCommitHorizontal, GitPullRequest, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { getBranchNameError, normalizeBranchName } from '@/domain/project/branchName';
import { repositoryBranchHref, workspaceShellLocation } from '@/domain/project/repoPath';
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
  const { branches, branchHeads, loading, error, refresh, hasFullList, create } = useBranches(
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
  if (target && !source)
    return (
      <SecondBranch
        from={target}
        branches={branches}
        create={(name) => create(name, target)}
        hrefOf={(name) => repositoryBranchHref(base, '', name)}
      />
    );
  return (
    <StartRow
      icon={target ? GitBranch : GitCommitHorizontal}
      title={target ? 'No changes to compare' : 'No commits yet'}
      detail={
        target ? `Commit changes on ${branch}.` : `Commit to ${branch} before comparing branches.`
      }
    >
      <Link href={workspaceShellLocation(base, branch)} data-primary prefetch={false}>
        Open Workspace
      </Link>
    </StartRow>
  );
}

/** A pull request needs a second branch, so the first one starts here. */
function SecondBranch({
  from,
  branches,
  create,
  hrefOf,
}: {
  from: string;
  branches: string[];
  create: (name: string) => Promise<unknown>;
  hrefOf: (name: string) => string;
}) {
  const router = useRouter();
  const [text, setText] = useState('');
  const [creating, setCreating] = useState(false);
  const [failed, setFailed] = useState<string>();
  const name = normalizeBranchName(text);
  const invalid = name ? getBranchNameError(name, branches) : null;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!name || invalid || creating) return;
    setCreating(true);
    setFailed(undefined);
    try {
      await create(name);
      router.push(hrefOf(name));
    } catch (cause) {
      setFailed(cause instanceof Error ? cause.message : 'The branch was not created.');
      setCreating(false);
    }
  };
  const problem = invalid ?? failed;
  return (
    <form className={styles.firstBranch} onSubmit={submit}>
      <h2>Start with a branch</h2>
      <p>
        A pull request brings the changes of a branch into {from}. This project only has {from}.
      </p>
      <div>
        <Input
          aria-label="Name of the new branch"
          aria-describedby={problem ? 'first-branch-problem' : undefined}
          aria-invalid={!!problem}
          autoComplete="off"
          placeholder="new-prices"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setFailed(undefined);
          }}
        />
        <Button type="submit" disabled={!name || !!invalid || creating}>
          {creating ? 'Creating…' : 'Create branch'}
        </Button>
      </div>
      {problem ? (
        <p id="first-branch-problem" role="alert">
          {problem}
        </p>
      ) : null}
    </form>
  );
}
