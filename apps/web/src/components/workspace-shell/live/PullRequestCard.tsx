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
  /** Only the latest reply can create. Earlier cards show what happened. */
  active: boolean;
}) {
  const pathname = usePathname();
  const { created, creating, error, ready, create, check } = usePreparedPullRequest(
    projectId,
    block
  );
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
      notice={error && <p role="alert">{error}</p>}
      proof={`${block.changes} ${block.changes === 1 ? 'change' : 'changes'} from ${block.sourceBranch} into ${block.targetBranch}`}
      action={
        created ? (
          <Link
            className={styles.primary}
            href={pullRequestsHref(projectId, pathname, created.number)}
          >
            Open pull request
            <ExternalLink aria-hidden="true" size={14} />
          </Link>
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
