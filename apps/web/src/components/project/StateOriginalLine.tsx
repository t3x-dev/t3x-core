'use client';

import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { pullRequestsHref } from '@/domain/project/repoPath';
import { useProjectOriginal } from '@/hooks/projects/useProjectOriginal';
import { StateBranchLine } from './StateBranchLine';
import styles from './StateLine.module.css';

/**
 * Leads from the changes of a copy to a pull request in the project it came from. A branch with
 * nothing for the original can still go into main of the copy.
 */
export function StateOriginalLine({
  projectId,
  branch,
  head,
  repositoryPath,
}: {
  projectId: string;
  branch: string;
  head: string;
  repositoryPath: string;
}) {
  const { data, isLoading } = useProjectOriginal(projectId, { branch, head });
  if (isLoading) return null;
  if (!data?.changes) return <StateBranchLine {...{ projectId, branch, head, repositoryPath }} />;
  const { name, changes, pull_request: number, up_to_date: sent } = data;
  return (
    <section aria-label="Changes for the original" className={styles.line}>
      <p>
        <strong>{`${changes} ${changes === 1 ? 'change' : 'changes'}`}</strong>{' '}
        {sent
          ? `${changes === 1 ? 'waits' : 'wait'} in pull request #${number} of ${name}.`
          : number
            ? `for ${name}. Pull request #${number} does not have everything yet.`
            : `${changes === 1 ? 'is' : 'are'} not in ${name} yet.`}
      </p>
      <Button asChild size="sm" variant="canvas-outline">
        {sent && number ? (
          <Link href={pullRequestsHref('', `/${name}`, number)}>Open pull request #{number}</Link>
        ) : (
          <Link
            href={`${repositoryPath}/pull-requests?${new URLSearchParams({ new: '1', into: 'original', from: branch })}`}
          >
            {number ? `Add to pull request #${number}` : 'New pull request'}
          </Link>
        )}
      </Button>
    </section>
  );
}
