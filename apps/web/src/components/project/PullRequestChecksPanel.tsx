'use client';

import { ArrowRight, CircleDashed, RefreshCw, ShieldCheck, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { shortHash } from '@/domain/format/formatters';
import { checksHref, orderedPrChecks, passedCheckCount } from '@/domain/project/checks';
import { pullRequestsHref } from '@/domain/project/repoPath';
import type {
  ApiProjectPullRequestCheck,
  ApiProjectPullRequestDetail,
} from '@/hooks/projects/useProjectPullRequestsApi';
import { cn } from '@/utils/cn';
import detailStyles from './ProjectReviewsDetail.module.css';
import styles from './PullRequestChecksPanel.module.css';

export interface PullRequestCheck {
  kind?: ApiProjectPullRequestCheck['kind'];
  id: string;
  label: string;
  completedAt?: string | null;
  status: ApiProjectPullRequestCheck['status'] | 'not_verified';
  detail: string;
}

export const CHECK_STATUS_LABELS: Record<PullRequestCheck['status'], string> = {
  passed: 'Passed',
  not_verified: 'Not verified',
  failed: 'Failed',
  blocked: 'Blocked',
  warning: 'Warning',
  pending: 'Pending',
  running: 'Running',
};

export function CheckIcon({ status }: { status: PullRequestCheck['status'] }) {
  if (status === 'passed') {
    return (
      <ShieldCheck aria-hidden="true" className="mt-0.5 h-5 w-5 text-[var(--status-success)]" />
    );
  }

  if (status === 'blocked') {
    return <XCircle aria-hidden="true" className="mt-0.5 h-5 w-5 text-[var(--status-warning)]" />;
  }

  if (status === 'failed') {
    return <XCircle aria-hidden="true" className="mt-0.5 h-5 w-5 text-[var(--status-error)]" />;
  }

  if (status === 'not_verified') {
    return <CircleDashed aria-hidden="true" className="h-4 w-4 text-[var(--text-secondary)]" />;
  }

  if (status === 'warning') {
    return <RefreshCw aria-hidden="true" className="mt-0.5 h-5 w-5 text-[var(--status-warning)]" />;
  }

  return (
    <RefreshCw
      aria-hidden="true"
      className={cn(
        'mt-0.5 h-5 w-5 text-[var(--accent-commit)]',
        status === 'running' && 'animate-spin'
      )}
    />
  );
}

interface CheckedPullRequest {
  number: number;
  status: string;
  checks?: PullRequestCheck[];
  sourceBranch: string;
  targetBranch: string;
  sourceCommitId: string;
  targetBaseCommitId: string;
  readinessCurrent?: boolean;
  currentHeads?: ApiProjectPullRequestDetail['current_heads'];
}

function Version({
  label,
  branch,
  recorded,
  current,
  outdated,
}: {
  label: string;
  branch: string;
  recorded: string;
  current?: string | null;
  outdated: boolean;
}) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        <div>
          <strong>{branch}</strong>
          <code title={recorded}>{shortHash(recorded)}</code>
        </div>
        {outdated && (
          <p data-changed={Boolean(current && current !== recorded) || undefined}>
            {!current ? (
              'Current head unavailable'
            ) : current === recorded ? (
              'Unchanged'
            ) : (
              <>
                Now <code title={current}>{shortHash(current)}</code>
              </>
            )}
          </p>
        )}
      </dd>
    </div>
  );
}

export function PullRequestChecksPanel({
  initialCheckId,
  pr,
  projectId,
  repositoryPath,
  reportHref,
  outdated,
  canRecheck,
  rerunning,
  requiresRecheck,
  onConflict,
}: {
  pr: CheckedPullRequest;
  initialCheckId?: string;
  projectId?: string;
  repositoryPath?: string;
  reportHref?: string;
  outdated: boolean;
  canRecheck: boolean;
  rerunning: boolean;
  requiresRecheck: boolean;
  onConflict?: () => void;
}) {
  const checks = orderedPrChecks(pr.checks ?? [], (check) => check.label);
  const terminal = pr.status === 'merged' || pr.status === 'closed';
  const current =
    initialCheckId && checks.some((check) => check.id === initialCheckId)
      ? initialCheckId
      : undefined;
  const target = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (!current || !target.current) return;
    target.current.focus({ preventScroll: true });
    target.current.scrollIntoView?.({ block: 'nearest' });
  }, [current]);
  function inRun(projectId: string, checkId?: string) {
    return checksHref(projectId, {
      repositoryPath,
      recordId: `pr-${pr.number}`,
      checkId,
      returnTo: pullRequestsHref(
        projectId,
        repositoryPath ?? `/project/${encodeURIComponent(projectId)}`,
        pr.number,
        'checks',
        checkId
      ),
    });
  }
  const summaryHref = reportHref ?? (projectId && checks.length ? inRun(projectId) : undefined);
  const checkedAt = checks.reduce((latest, check) => {
    const date = Date.parse(check.completedAt ?? '');
    return Number.isFinite(date) && date > latest ? date : latest;
  }, 0);
  const conflict = checks.find(
    (check) => check.kind === 'conflict_resolution' && ['blocked', 'failed'].includes(check.status)
  );
  const guidance = rerunning
    ? 'Checking the current branch heads. The list shows the last saved results.'
    : requiresRecheck
      ? 'Save and recheck the edited values in Changes before merging.'
      : outdated
        ? 'The branch heads no longer match this comparison. Rerun checks before merging.'
        : terminal
          ? checks.length
            ? pr.status === 'merged'
              ? 'These results describe the recorded comparison before merge.'
              : 'These results describe the comparison before this PR was closed without merging.'
            : null
          : pr.status === 'draft'
            ? 'Run checks when this draft is ready. This also changes its status.'
            : canRecheck && !checks.length
              ? 'Run checks against the current branch heads.'
              : !checks.length
                ? null
                : pr.readinessCurrent === true
                  ? 'Both branch heads matched this comparison when loaded.'
                  : 'The current branch heads have not been confirmed.';
  return (
    <div className={detailStyles.overviewGrid}>
      <section className={detailStyles.overviewMain} aria-label="Readiness checks">
        <header className={styles.heading}>
          <h2>
            {outdated ? 'Previous checks' : terminal ? 'Recorded checks' : 'Readiness checks'}
          </h2>
          {checks.length > 0 && <span>{passedCheckCount(checks)}</span>}
          {outdated && <strong>Outdated</strong>}
        </header>
        {initialCheckId && !current && (
          <output className={styles.empty}>
            The linked result is no longer in this PR summary.{' '}
            {checks.length > 0 && 'Select a current check below.'}
          </output>
        )}
        {checks.length === 0 && (
          <p className={styles.empty}>No readiness checks have been recorded for this PR.</p>
        )}
        <div data-previous={outdated || undefined} className={styles.rows}>
          {checks.map((check) => (
            <article
              className={styles.row}
              key={check.id}
              aria-current={current === check.id ? 'location' : undefined}
            >
              <CheckIcon status={check.status} />
              <div className={detailStyles.checkContent}>
                <h3>
                  {projectId && check.id ? (
                    <Link
                      prefetch={false}
                      ref={current === check.id ? target : undefined}
                      href={inRun(projectId, check.id)}
                      aria-label={`Inspect ${check.label} in Run`}
                    >
                      {check.label} <ArrowRight size={13} aria-hidden="true" />
                    </Link>
                  ) : (
                    check.label
                  )}
                </h3>
                {check.detail.length > 180 ? (
                  <>
                    <p>{check.detail.slice(0, 180)}…</p>
                    <details className={detailStyles.checkEvidence}>
                      <summary>View full evidence</summary>
                      <p>{check.detail}</p>
                    </details>
                  </>
                ) : (
                  <p>{check.detail || 'No additional evidence recorded.'}</p>
                )}
                {onConflict && check === conflict && (
                  <button type="button" className={detailStyles.textButton} onClick={onConflict}>
                    Review conflicts <ArrowRight aria-hidden="true" size={13} />
                  </button>
                )}
              </div>
              <span
                className={detailStyles.checkStatus}
                data-status={outdated ? undefined : check.status}
              >
                {CHECK_STATUS_LABELS[check.status]}
              </span>
            </article>
          ))}
        </div>
      </section>
      <aside className={detailStyles.overviewAside} aria-label="Check context">
        <section className={detailStyles.overviewSection}>
          <h2>{checks.length ? 'Checked versions' : 'PR versions'}</h2>
          <dl className={styles.versions}>
            <Version
              label="Source"
              branch={pr.sourceBranch}
              recorded={pr.sourceCommitId}
              current={pr.currentHeads?.source_commit_id}
              outdated={outdated}
            />
            <Version
              label="Target"
              branch={pr.targetBranch}
              recorded={pr.targetBaseCommitId}
              current={pr.currentHeads?.target_commit_id}
              outdated={outdated}
            />
          </dl>
          {guidance && (
            <p className={styles.guidance} data-outdated={outdated || undefined}>
              {guidance}
            </p>
          )}
          {onConflict && !conflict && (
            <button type="button" className={detailStyles.textButton} onClick={onConflict}>
              Review conflicts <ArrowRight aria-hidden="true" size={13} />
            </button>
          )}
        </section>
        {summaryHref && (
          <section className={detailStyles.overviewSection}>
            <h2>Run</h2>
            {checkedAt > 0 && (
              <p className={styles.timestamp}>
                Last result{' '}
                <time dateTime={new Date(checkedAt).toISOString()}>
                  {new Date(checkedAt).toLocaleString()}
                </time>
              </p>
            )}
            {checks.length > 0 && (
              <p className={styles.guidance}>
                Only the latest PR summary is kept. {terminal ? null : 'Rerunning replaces it. '}No
                execution log is linked.
              </p>
            )}
            <Link className={styles.run} prefetch={false} href={summaryHref}>
              {reportHref ? 'Back to Run' : 'View details in Run'}{' '}
              <ArrowRight aria-hidden="true" size={14} />
            </Link>
          </section>
        )}
      </aside>
    </div>
  );
}
