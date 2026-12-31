import type { PullRequestComment } from '@t3x-dev/api-client';
import { ArrowRight, GitBranch, ListChecks, UserRound } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useMemo } from 'react';
import { ChangesCard } from '@/components/changes/ChangesCard';
import { NumberedWords } from '@/components/issues/NumberedWords';
import { CheckBlocks, Fact, Facts } from '@/components/page/Facts';
import { shortHash } from '@/domain/format/formatters';
import type { ItemStatus } from '@/domain/format/itemStatus';
import { changePlaces } from '@/domain/format/valueText';
import { passedCheckCount } from '@/domain/project/checks';
import { pullRequestChanges } from '@/domain/project/pullRequestChanges';
import { DecisionTally } from './DecisionTally';
import { PullRequestChangeRows } from './PullRequestChangeRows';
import type { PullRequestCheck } from './PullRequestChecksPanel';
import { type CommentActions, PullRequestComments } from './PullRequestComments';
import type { MergeReviewLoadState } from './PullRequestMergeReviewPanel';
import styles from './PullRequestOverview.module.css';

/** Enough to understand a small change without opening it. Everything to decide is listed. */
const shown = 5;
const mostDecisions = 50;

function checksStatus(checks: readonly PullRequestCheck[], outdated: boolean) {
  const has = (...statuses: PullRequestCheck['status'][]) =>
    checks.some(({ status }) => statuses.includes(status));
  if (outdated || has('failed', 'blocked')) return 'Blocked' satisfies ItemStatus;
  return has('warning') ? ('Needs decision' satisfies ItemStatus) : undefined;
}

function checksValue(checks: readonly PullRequestCheck[]) {
  if (!checks.length) return 'Not run yet';
  return passedCheckCount(checks);
}

export function PullRequestOverview({
  projectId,
  repositoryPath,
  pullRequest,
  authorLabel,
  reviewState,
  outdated,
  canDecide,
  resultHref,
  onOpenChange,
  onOpenTab,
  comments: commentActions,
  children,
}: {
  projectId: string;
  repositoryPath?: string;
  pullRequest: {
    status: string;
    description: string;
    author: string;
    sourceBranch: string;
    targetBranch: string;
    mergeCommitId?: string;
    checks?: PullRequestCheck[];
    comments?: PullRequestComment[];
  };
  authorLabel: string;
  reviewState: MergeReviewLoadState;
  /** A branch moved after these checks ran. */
  outdated: boolean;
  canDecide: boolean;
  resultHref?: string;
  onOpenChange: (path: string, field?: string) => void;
  onOpenTab: (tab: 'structured-diff' | 'checks' | 'activity') => void;
  /** Left out for a person who only reads. */
  comments?: CommentActions;
  /** The end of the page. */
  children?: ReactNode;
}) {
  const { review, choices, loading, decide } = reviewState;
  const items = useMemo(
    () => (review ? pullRequestChanges(review, choices) : []),
    [review, choices]
  );
  // The summary counts what the merge will do.
  const rows = items.filter(({ decision }) => decision !== 'kept');
  const terminal = pullRequest.status === 'merged' || pullRequest.status === 'closed';
  const checks = pullRequest.checks ?? [];
  const schema = review?.schema_merge?.changes.length ?? 0;
  const deciding = canDecide && !terminal;
  const visible = items.slice(0, deciding ? mostDecisions : shown);
  const title = review
    ? rows.length
      ? changePlaces(rows)
      : schema
        ? 'Schema'
        : 'No content changes'
    : loading
      ? 'Loading changes…'
      : terminal
        ? 'No comparison was recorded'
        : 'Not compared yet';
  const openChanges = () => onOpenTab('structured-diff');
  return (
    <div className={styles.overview}>
      {pullRequest.description && (
        <p className={styles.description}>
          <NumberedWords text={pullRequest.description} repositoryPath={repositoryPath} />
        </p>
      )}
      <ChangesCard
        label="Changes in this pull request"
        title={title}
        onOpen={review || !terminal ? openChanges : undefined}
      >
        {(items.length > 0 || schema > 0) && (
          <div className={styles.tally}>
            <DecisionTally changes={items} reviewing={!terminal}>
              {schema > 0 && (
                <span className={styles.schema}>
                  {schema} schema {schema === 1 ? 'change' : 'changes'}
                </span>
              )}
            </DecisionTally>
          </div>
        )}
        {items.length > 0 && (
          <PullRequestChangeRows
            projectId={projectId}
            repositoryPath={repositoryPath}
            pullRequest={pullRequest}
            review={review}
            changes={visible}
            deciding={deciding}
            decide={decide}
            onOpenChange={onOpenChange}
            comments={pullRequest.comments}
            commentActions={commentActions}
          />
        )}
        {items.length > visible.length && (
          <button type="button" className={styles.more} onClick={openChanges}>
            Show all {items.length} changes
          </button>
        )}
      </ChangesCard>
      <Facts label="Pull request">
        <Fact
          name={terminal ? 'Checks then' : 'Checks'}
          value={checksValue(checks)}
          icon={<ListChecks />}
          tone="checks"
          status={terminal ? undefined : checksStatus(checks, outdated)}
          onOpen={() => onOpenTab('checks')}
        >
          {checks.length > 0 && <CheckBlocks checks={checks} />}
        </Fact>
        <Fact
          name="Branches"
          value={`${pullRequest.sourceBranch} into ${pullRequest.targetBranch}`}
          icon={<GitBranch />}
          tone="branch"
        />
        <Fact
          name="Opened by"
          value={authorLabel}
          icon={<UserRound />}
          tone="sources"
          onOpen={() => onOpenTab('activity')}
        />
      </Facts>
      {resultHref && pullRequest.mergeCommitId && (
        <Link className={styles.result} href={resultHref} title={pullRequest.mergeCommitId}>
          Result commit <code>{shortHash(pullRequest.mergeCommitId)}</code>
          <ArrowRight aria-hidden="true" size={14} />
        </Link>
      )}
      <PullRequestComments
        projectId={projectId}
        repositoryPath={repositoryPath}
        comments={pullRequest.comments ?? []}
        actions={commentActions}
      />
      {children}
    </div>
  );
}
