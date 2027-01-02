'use client';

import { CheckCircle2, CircleAlert, CircleDashed, Loader2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { SegmentedControl } from '@/components/ui/segmented-control';
import type { ChangeCheckRow } from '@/domain/workspaces/changeDecision';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import styles from './WorkspaceReviewWorkbench.module.css';

const statusLabel: Record<ChangeCheckRow['status'], string> = {
  missing: 'Not recorded',
  inconclusive: 'Inconclusive',
  not_applicable: 'Not applicable',
  passed: 'Passed',
  failed: 'Failed',
};

/** Displays recorded check projections; never determines permission to commit. */
export function WorkspaceReviewValidation({
  checks,
  running = false,
  prepared = false,
  actions,
}: {
  checks: readonly ChangeCheckRow[];
  running?: boolean;
  prepared?: boolean;
  actions?: ReactNode;
}) {
  const { value: failedOnly, select: setFailedOnly } = useViewPreference({
    key: 't3x.workspace.failed-only',
    options: [false, true],
    defaultValue: false,
  });
  const failed = checks.filter((check) => check.status === 'failed').length;
  const completed = checks.filter(
    (check) => check.status === 'passed' || check.status === 'failed'
  ).length;
  const applicable = checks.filter((check) => check.status !== 'not_applicable').length;
  const status = running
    ? 'Preparing…'
    : !checks.length
      ? prepared
        ? 'Recorded in fixed review'
        : 'Not prepared'
      : failed
        ? `${failed} of ${applicable} failed`
        : completed < applicable
          ? checks.some((check) => check.status === 'inconclusive')
            ? 'Inconclusive checks'
            : 'Checks not recorded'
          : applicable
            ? `${completed} of ${applicable} passed`
            : 'Not applicable';
  const warnings = checks.flatMap((check) => check.warnings ?? []).length;
  const Icon = running
    ? Loader2
    : failed
      ? CircleAlert
      : checks.length && completed === applicable && applicable
        ? CheckCircle2
        : CircleDashed;
  return (
    <details className={styles.validation} open={failed > 0 || warnings > 0 || undefined}>
      <summary>
        <strong>Checks</strong>
        <Icon size={15} aria-hidden="true" className={running ? 'animate-spin' : undefined} />
        <span
          data-status={
            failed
              ? 'failed'
              : !running && applicable > 0 && completed === applicable
                ? 'passed'
                : 'pending'
          }
        >
          {status}
        </span>
        {warnings > 0 && (
          <span data-status="warning">
            {warnings} {warnings === 1 ? 'warning' : 'warnings'}
          </span>
        )}
      </summary>
      <div className={styles.validationBody}>
        <div className={styles.validationTools}>
          <SegmentedControl
            ariaLabel="Filter checks"
            itemClassName="min-w-0 px-3"
            items={[
              { value: 'all', label: 'All', count: checks.length },
              { value: 'failed', label: 'Failed', count: failed },
            ]}
            onValueChange={(value) => setFailedOnly(value === 'failed')}
            value={failedOnly ? 'failed' : 'all'}
          />
          {actions}
        </div>
        {!checks.length ? (
          <p>
            {prepared
              ? 'Open the fixed review to read its checks.'
              : 'Review changes to run checks for this saved revision.'}
          </p>
        ) : (
          <ul className={styles.validationList}>
            {checks
              .filter((check) => !failedOnly || check.status === 'failed')
              .map((check) => (
                <li key={check.id} aria-label={`${check.label}: ${statusLabel[check.status]}`}>
                  <div>
                    <strong>{check.label}</strong>
                    <span data-status={check.status}>
                      {check.status === 'passed' ? (
                        <CheckCircle2 aria-hidden="true" size={14} className="inline" />
                      ) : check.status === 'failed' ? (
                        <CircleAlert aria-hidden="true" size={14} className="inline" />
                      ) : null}{' '}
                      {statusLabel[check.status]}
                    </span>
                  </div>
                  <p>{check.summary}</p>
                  {check.findings.length ? (
                    <ul>
                      {check.findings.map((finding) => (
                        <li key={`${finding.code}:${finding.path}:${finding.message}`}>
                          <code>{finding.path ?? finding.code}</code> · {finding.message}
                          {finding.count > 1 ? ` ×${finding.count}` : ''}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {check.warnings?.length ? (
                    <>
                      <p>Warnings:</p>
                      <ul>
                        {check.warnings.map((warning) => (
                          <li key={`${warning.code}:${warning.path}:${warning.message}`}>
                            <code>{warning.path ?? warning.code}</code> · {warning.message}
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : null}
                </li>
              ))}
          </ul>
        )}
        {failedOnly && checks.length > 0 && !failed ? <p>No failed checks recorded.</p> : null}
      </div>
    </details>
  );
}
