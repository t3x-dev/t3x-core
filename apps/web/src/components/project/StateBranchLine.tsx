'use client';

import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { useBranchProposal } from '@/hooks/projects/useBranchProposal';
import styles from './StateLine.module.css';

const BASE = 'main';

/** Leads from the changes of a branch to the pull request that brings them into main. */
export function StateBranchLine({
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
  const proposal = useBranchProposal(projectId, branch === BASE ? undefined : branch, BASE, head);
  if (!proposal) return null;
  const { ahead, number } = proposal;
  const pulls = `${repositoryPath}/pull-requests`;
  return (
    <section aria-label="Changes of this branch" className={styles.line}>
      <p>
        <strong>{`${ahead} ${ahead === 1 ? 'commit' : 'commits'}`}</strong> on {branch}{' '}
        {ahead === 1 ? 'is' : 'are'} not in {BASE} yet.
      </p>
      <Button asChild size="sm" variant="canvas-outline">
        {number ? (
          <Link href={`${pulls}?pr=${number}`}>Open pull request #{number}</Link>
        ) : (
          <Link href={`${pulls}?${new URLSearchParams({ new: '1', from: branch })}`}>
            New pull request
          </Link>
        )}
      </Button>
    </section>
  );
}
