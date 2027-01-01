import { ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ChangeCard } from '@/components/changes/ChangeCard';
import { pullRequestsHref } from '@/domain/project/repoPath';
import {
  type PullRequestBlock,
  type PullRequestStatus,
  usePreparedPullRequest,
} from '@/hooks/projects/usePreparedPullRequest';
import styles from './RichMessage.module.css';

const stateLabels: Record<PullRequestStatus, string> = {
  draft: 'Draft',
  open: 'Open',
  checking: 'Checking',
  ready: 'Ready to merge',
  blocked: 'Blocked',
  merged: 'Merged',
  closed: 'Closed',
};

export function PullRequestCard({
  projectId,
  block,
  active,
}: {
  projectId: string;
  block: PullRequestBlock;
  /** Only the latest reply can create or merge. Earlier cards show what happened. */
  active: boolean;
}) {
  const pathname = usePathname();
  const { created, creating, error, ready, create, check, merge, merging, confirmMerge } =
    usePreparedPullRequest(projectId, block, active);
  const canMerge = active && !!merge?.review;
  // A commit that came later belongs to the pull request too, so count again.
  const changes =
    merge?.review?.changes.filter(({ from }) => from !== 'target').length ?? block.changes;
  return (
    <ChangeCard
      label="Pull request"
      stage={created ? 'draft' : active ? 'proposed' : 'earlier'}
      stageLabel={
        created
          ? `Pull request ${created.number} · ${stateLabels[created.status]}`
          : 'Pull request · Not created'
      }
      title={created?.title ?? block.title}
      notice={
        error ? <p role="alert">{error}</p> : active && merge?.waiting && <p>{merge.waiting}</p>
      }
      proof={`${changes} ${changes === 1 ? 'change' : 'changes'} from ${block.sourceBranch} into ${block.targetBranch}`}
      action={
        created ? (
          <>
            <Link
              className={canMerge ? styles.link : styles.primary}
              href={pullRequestsHref(projectId, pathname, created.number)}
            >
              Open pull request
              <ExternalLink aria-hidden="true" size={14} />
            </Link>
            {canMerge && (
              <button
                type="button"
                className={styles.primary}
                disabled={merging}
                onClick={() => void confirmMerge()}
              >
                {merging ? 'Merging…' : `Merge into ${block.targetBranch}`}
              </button>
            )}
          </>
        ) : created === undefined && error ? (
          <button type="button" className={styles.primary} onClick={check}>
            Check again
          </button>
        ) : (
          active && (
            <button
              type="button"
              className={styles.primary}
              disabled={creating || !ready}
              onClick={create}
            >
              {creating ? 'Creating…' : 'Create pull request'}
            </button>
          )
        )
      }
    >
      {block.description && <p className={styles.description}>{block.description}</p>}
    </ChangeCard>
  );
}
