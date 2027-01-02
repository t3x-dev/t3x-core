import type { PullRequestComment } from '@t3x-dev/api-client';
import { GitBranch, ListChecks } from 'lucide-react';
import { type ReactNode, useMemo } from 'react';
import { ChangeBox } from '@/components/changes/ChangeBox';
import { FixedIssues } from '@/components/issues/FixedIssues';
import { NumberedWords } from '@/components/issues/NumberedWords';
import { CheckBlocks, Fact, Facts } from '@/components/page/Facts';
import type { ItemStatus } from '@/domain/format/itemStatus';
import { changePlaces } from '@/domain/format/valueText';
import { checksRan, contentChecks, passedCheckCount } from '@/domain/project/checks';
import type { PullRequestActivity } from '@/domain/project/pullRequestActivity';
import { brokenRules, pullRequestChanges } from '@/domain/project/pullRequestChanges';
import { BrokenRules } from './BrokenRules';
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

function checksValue(checks: readonly PullRequestCheck[], ran: boolean) {
  if (!ran) return 'Not run yet';
  if (!checks.length) return 'Schema not set';
  return passedCheckCount(checks);
}

export function PullRequestOverview({
  projectId,
  repositoryPath,
  pullRequest,
  reviewState,
  outdated,
  recheck,
  canDecide,
  onOpenChange,
  onOpenTab,
  comments: commentActions,
  children,
}: {
  projectId: string;
  repositoryPath?: string;
  pullRequest: {
    number: number;
    status: string;
    title: string;
    description: string;
    linkedWork?: string;
    author: string;
    sourceBranch: string;
    targetBranch: string;
    mergeCommitId?: string;
    checks?: PullRequestCheck[];
    comments?: PullRequestComment[];
    activity?: PullRequestActivity[];
  };
  reviewState: MergeReviewLoadState;
  /** A branch moved after these checks ran. */
  outdated: boolean;
  /** The answers changed after the result was checked. */
  recheck?: boolean;
  canDecide: boolean;
  onOpenChange: (path: string, field?: string) => void;
  onOpenTab: (tab: 'structured-diff' | 'checks') => void;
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
  const checks = contentChecks(pullRequest.checks ?? []);
  const schema = review?.schema_merge?.changes.length ?? 0;
  const deciding = canDecide && !terminal;
  const broken = review && !terminal && !recheck ? brokenRules(review, choices) : [];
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
        ? 'No comparison'
        : 'Not compared yet';
  const openChanges = () => onOpenTab('structured-diff');
  return (
    <div className={styles.overview}>
      {pullRequest.description && (
        <p className={styles.description}>
          <NumberedWords text={pullRequest.description} repositoryPath={repositoryPath} />
        </p>
      )}
      {repositoryPath && pullRequest.targetBranch === 'main' && (
        <FixedIssues
          // The merge closes the issues, so their status is read again.
          key={pullRequest.status}
          projectId={projectId}
          repositoryPath={repositoryPath}
          text={[pullRequest.title, pullRequest.description, pullRequest.linkedWork].join('\n')}
        />
      )}
      <ChangeBox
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
        {broken.length > 0 && (
          <BrokenRules
            rules={broken}
            projectId={projectId}
            repositoryPath={repositoryPath}
            sourceBranch={pullRequest.sourceBranch}
            targetBranch={pullRequest.targetBranch}
          />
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
      </ChangeBox>
      <Facts label="Pull request">
        <Fact
          name={terminal ? 'Checks then' : 'Checks'}
          value={checksValue(checks, checksRan(pullRequest.checks ?? []))}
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
      </Facts>
      <PullRequestComments
        projectId={projectId}
        repositoryPath={repositoryPath}
        comments={pullRequest.comments ?? []}
        activity={pullRequest.activity}
        number={pullRequest.number}
        actions={commentActions}
      />
      {children}
    </div>
  );
}
