import { ArrowRight, GitBranch, ListChecks, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useId, useMemo } from 'react';
import { ChangesCard } from '@/components/changes/ChangesCard';
import { ChangeTally } from '@/components/changes/ChangeTally';
import { ChangeValue } from '@/components/changes/ChangeValue';
import { CheckBlocks, Fact, Facts } from '@/components/page/Facts';
import { StatusLabel } from '@/components/page/PageLayout';
import { shortHash } from '@/domain/format/formatters';
import type { ItemStatus } from '@/domain/format/itemStatus';
import { changePlaces } from '@/domain/format/valueText';
import { passedCheckCount } from '@/domain/project/checks';
import { type PullRequestChange, pullRequestChanges } from '@/domain/project/pullRequestChanges';
import type { PullRequestCheck } from './PullRequestChecksPanel';
import type { MergeReviewLoadState } from './PullRequestMergeReviewPanel';
import styles from './PullRequestOverview.module.css';

/** Enough to understand a small change without opening it. */
const shown = 5;

function checksStatus(checks: readonly PullRequestCheck[], outdated: boolean) {
  const has = (...statuses: PullRequestCheck['status'][]) =>
    checks.some(({ status }) => statuses.includes(status));
  if (outdated || has('failed', 'blocked')) return 'Blocked' satisfies ItemStatus;
  return has('warning') ? ('Needs decision' satisfies ItemStatus) : undefined;
}

function checksValue(checks: readonly PullRequestCheck[]) {
  if (!checks.length) return 'Not run yet';
  const unverified = checks.filter(({ status }) => status === 'not_verified').length;
  return [passedCheckCount(checks), unverified && `${unverified} not verified`]
    .filter(Boolean)
    .join(', ');
}

const pathOf = ({ path, field }: PullRequestChange) =>
  path.replaceAll('/', '.') + (field === undefined ? '' : `.${field}`);

export function PullRequestOverview({
  pullRequest,
  authorLabel,
  reviewState,
  outdated,
  resultHref,
  onOpenChange,
  onOpenTab,
}: {
  pullRequest: {
    status: string;
    description: string;
    author: string;
    sourceBranch: string;
    targetBranch: string;
    mergeCommitId?: string;
    checks?: PullRequestCheck[];
  };
  authorLabel: string;
  reviewState: MergeReviewLoadState;
  /** A branch moved after these checks ran. */
  outdated: boolean;
  resultHref?: string;
  onOpenChange: (path: string, field?: string) => void;
  onOpenTab: (tab: 'structured-diff' | 'checks' | 'activity') => void;
}) {
  const { review, choices, loading } = reviewState;
  const rows = useMemo(
    () => (review ? pullRequestChanges(review, choices) : []),
    [review, choices]
  );
  const id = useId();
  const terminal = pullRequest.status === 'merged' || pullRequest.status === 'closed';
  const checks = pullRequest.checks ?? [];
  const schema = review?.schema_merge?.changes.length ?? 0;
  const undecided = rows.filter((row) => row.undecided).length;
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
      {pullRequest.description && <p className={styles.description}>{pullRequest.description}</p>}
      <ChangesCard
        label="Changes in this pull request"
        title={title}
        onOpen={review || !terminal ? openChanges : undefined}
      >
        {(rows.length > 0 || schema > 0) && (
          <div className={styles.tally}>
            <ChangeTally rows={rows}>
              {undecided > 0 && (
                <span className={styles.conflicts}>
                  {undecided} {undecided === 1 ? 'conflict' : 'conflicts'}
                </span>
              )}
              {schema > 0 && (
                <span className={styles.schema}>
                  {schema} schema {schema === 1 ? 'change' : 'changes'}
                </span>
              )}
            </ChangeTally>
          </div>
        )}
        {rows.length > 0 && (
          <ul className={styles.rows}>
            {rows.slice(0, shown).map((row, index) => (
              <li key={row.key}>
                <div className={styles.place}>
                  <button
                    type="button"
                    aria-label={`Review ${pathOf(row)}`}
                    aria-describedby={`${id}-${index}`}
                    onClick={() => onOpenChange(row.path, row.field)}
                  >
                    {row.crumbs.slice(-2).join(' › ')}
                  </button>
                  {row.undecided && !terminal && <StatusLabel status="Needs decision" />}
                </div>
                <ChangeValue
                  id={`${id}-${index}`}
                  kind={row.kind}
                  before={row.before}
                  after={row.after}
                />
              </li>
            ))}
          </ul>
        )}
        {rows.length > shown && (
          <button type="button" className={styles.more} onClick={openChanges}>
            Show all {rows.length} changes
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
    </div>
  );
}
