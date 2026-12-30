import { ArrowRight, ChevronDown, GitBranch, ListChecks, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useId, useMemo, useState } from 'react';
import { ChangesCard } from '@/components/changes/ChangesCard';
import { ChangeValue } from '@/components/changes/ChangeValue';
import { CheckBlocks, Fact, Facts } from '@/components/page/Facts';
import { StatusLabel } from '@/components/page/PageLayout';
import { shortHash } from '@/domain/format/formatters';
import type { ItemStatus } from '@/domain/format/itemStatus';
import { changePlaces } from '@/domain/format/valueText';
import { passedCheckCount } from '@/domain/project/checks';
import { pullRequestChanges, refusal } from '@/domain/project/pullRequestChanges';
import { ChangeDecision } from './ChangeDecision';
import { ChangeStory } from './ChangeStory';
import { DecisionTally } from './DecisionTally';
import type { PullRequestCheck } from './PullRequestChecksPanel';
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
  const unverified = checks.filter(({ status }) => status === 'not_verified').length;
  return [passedCheckCount(checks), unverified && `${unverified} not verified`]
    .filter(Boolean)
    .join(', ');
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
  };
  authorLabel: string;
  reviewState: MergeReviewLoadState;
  /** A branch moved after these checks ran. */
  outdated: boolean;
  canDecide: boolean;
  resultHref?: string;
  onOpenChange: (path: string, field?: string) => void;
  onOpenTab: (tab: 'structured-diff' | 'checks' | 'activity') => void;
}) {
  const { review, choices, loading, decide } = reviewState;
  const items = useMemo(
    () => (review ? pullRequestChanges(review, choices) : []),
    [review, choices]
  );
  // The summary counts what the merge will do.
  const rows = items.filter(({ decision }) => decision !== 'kept');
  const id = useId();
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
  // A change that waits shows its story at once. A person opens the others.
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const waiting = deciding ? items.find(({ decision }) => decision === 'open')?.id : undefined;
  const [first, setFirst] = useState(waiting);
  if (!first && waiting) setFirst(waiting);
  const isOpen = (rowId: string) => toggled[rowId] ?? rowId === first;
  const openChanges = () => onOpenTab('structured-diff');
  return (
    <div className={styles.overview}>
      {pullRequest.description && <p className={styles.description}>{pullRequest.description}</p>}
      <ChangesCard
        label="Changes in this pull request"
        title={title}
        onOpen={review || !terminal ? openChanges : undefined}
      >
        {(items.length > 0 || schema > 0) && (
          <div className={styles.tally}>
            <DecisionTally changes={items}>
              {schema > 0 && (
                <span className={styles.schema}>
                  {schema} schema {schema === 1 ? 'change' : 'changes'}
                </span>
              )}
            </DecisionTally>
          </div>
        )}
        {items.length > 0 && (
          <>
            <div className={styles.columns} aria-hidden="true">
              <span>Name</span>
              <span>Change</span>
              <span>{deciding ? 'Decision' : ''}</span>
            </div>
            <ul className={styles.rows}>
              {visible.map((row, index) => (
                <li
                  key={row.id}
                  data-decision={row.decision}
                  data-refused={row.decision === 'kept' || undefined}
                >
                  <div className={styles.row}>
                    <div className={styles.place}>
                      {review ? (
                        <button
                          type="button"
                          aria-label={`Where ${row.name} comes from`}
                          aria-describedby={`${id}-${index}`}
                          aria-expanded={isOpen(row.id)}
                          onClick={() => setToggled({ ...toggled, [row.id]: !isOpen(row.id) })}
                        >
                          {row.crumbs.slice(-2).join(' › ')}
                        </button>
                      ) : (
                        <span>{row.crumbs.slice(-2).join(' › ')}</span>
                      )}
                      {row.decision === 'open' && !terminal && (
                        <StatusLabel status="Needs decision" />
                      )}
                      {terminal && row.decision === 'kept' && (
                        <span className={styles.note}>
                          {refusal(row, pullRequest.targetBranch) === 'Leave out'
                            ? 'Left out'
                            : `Kept ${pullRequest.targetBranch}`}
                        </span>
                      )}
                    </div>
                    <div className={styles.change}>
                      <ChangeValue
                        id={`${id}-${index}`}
                        kind={row.kind}
                        before={row.before}
                        after={row.after}
                      />
                    </div>
                    {deciding && (
                      <div className={styles.decide}>
                        <ChangeDecision
                          change={row}
                          targetBranch={pullRequest.targetBranch}
                          disabled={!decide}
                          onChoose={(choice) => decide?.(row.id, choice)}
                        />
                      </div>
                    )}
                    {review && <ChevronDown aria-hidden="true" size={16} />}
                  </div>
                  {review && isOpen(row.id) && (
                    <div className={styles.details}>
                      <ChangeStory
                        flush
                        projectId={projectId}
                        repositoryPath={repositoryPath}
                        review={review}
                        change={row}
                        branches={pullRequest}
                      >
                        <button
                          type="button"
                          aria-label={`Review ${row.name}`}
                          onClick={() => onOpenChange(row.path, row.field)}
                        >
                          See in Changes
                        </button>
                      </ChangeStory>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </>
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
    </div>
  );
}
