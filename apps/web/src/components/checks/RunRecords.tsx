import {
  Braces,
  ChevronRight,
  ClipboardCheck,
  GitCommitHorizontal,
  GitPullRequest,
  Workflow,
} from 'lucide-react';
import Link from 'next/link';
import { shortHash } from '@/domain/format/formatters';
import {
  CHECK_KIND_LABELS,
  type CheckRecord,
  checkRecordView,
  checksHref,
} from '@/domain/project/checks';
import {
  isStaleRun,
  recordedDecision,
  recordGroups,
  recordLabel,
  resultLabel,
  runSubject,
  runTitle,
} from '@/domain/project/runRecords';
import styles from './RunRecords.module.css';
import { RunStatus } from './RunStatus';

const icons = {
  review: ClipboardCheck,
  validation: Workflow,
  schema: Braces,
  'pull-request': GitPullRequest,
};

function RecordTime({ date }: { date: string }) {
  const value = new Date(date);
  if (!Number.isFinite(value.getTime())) return <span>Time not recorded</span>;
  return (
    <time
      dateTime={date}
      title={value.toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'long' })}
    >
      {value.toLocaleDateString('en-GB', {
        month: 'short',
        day: 'numeric',
        year: value.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
      })}
      <span>{value.toLocaleTimeString('en-GB', { hourCycle: 'h23' })}</span>
    </time>
  );
}

export function RunRecords({
  records,
  projectId,
  repositoryPath,
  returnTo,
  onNavigate,
  matchedCommit,
  filtered,
}: {
  records: CheckRecord[];
  matchedCommit?: { id: string; number: string };
  filtered: boolean;
  projectId: string;
  repositoryPath?: string;
  returnTo: string;
  onNavigate: (href: string) => void;
}) {
  const rows = recordGroups(records, filtered);
  const decisions = records.some((record) => record.kind === 'review');
  const hasPr = records.some((record) => record.kind === 'pull-request');
  function link(record: CheckRecord) {
    const href = checksHref(projectId, {
      repositoryPath,
      recordId: record.address ?? record.id,
      returnTo,
    });
    return { href, onNavigate: () => onNavigate(href) };
  }
  return (
    <section className={styles.list} aria-label="Run records">
      <table className={styles.table} aria-label="Check results">
        <thead>
          <tr>
            <th scope="col" className={styles.result}>
              Result
            </th>
            <th scope="col">Record</th>
            <th scope="col" className={styles.subject}>
              Subject
            </th>
            {decisions ? (
              <th scope="col" className={styles.decision}>
                Decision / commit
              </th>
            ) : null}
            <th scope="col" className={styles.date}>
              {hasPr ? 'Recorded or updated' : 'Recorded'}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ record, earlier }) => {
            const view = checkRecordView(record);
            const subject = runSubject(record, view);
            const decision = recordedDecision(record);
            const commitNumber =
              matchedCommit && view.commit === matchedCommit.id ? matchedCommit.number : undefined;
            const failed = view.items
              .filter((item) => item.status === 'failed')
              .map((item) => item.title);
            const Icon = icons[record.kind];
            const review = record.kind === 'review';
            const title = runTitle(record);
            const label = recordLabel(record);
            const earlierLabel = earlier && recordLabel(earlier);
            const showLabel = record.kind !== 'pull-request' && label !== title;
            return (
              <tr key={record.id}>
                <td className={styles.result}>
                  <RunStatus status={view.status} />
                  {isStaleRun(record) && view.status !== 'stale' ? (
                    <span className={styles.reason}>
                      <RunStatus status="stale" />
                    </span>
                  ) : null}
                  {review && failed.length ? (
                    <span className={styles.reason}>{failed.join(' · ')}</span>
                  ) : null}
                </td>
                <td className={styles.record}>
                  <div>
                    <Icon size={16} aria-hidden="true" />
                    <Link
                      {...link(record)}
                      className={styles.primary}
                      aria-label={[title, showLabel && label, subject, resultLabel(view.status)]
                        .filter(Boolean)
                        .join(' · ')}
                      title={CHECK_KIND_LABELS[record.kind]}
                    >
                      {title}
                    </Link>
                    {showLabel || earlier ? (
                      <span className={styles.references}>
                        {showLabel ? label : null}
                        {earlier && earlierLabel ? (
                          <>
                            {showLabel ? <span aria-hidden="true">·</span> : null}
                            <Link
                              {...link(earlier)}
                              className={styles.earlier}
                              title={new Date(earlier.created_at).toLocaleString()}
                              aria-label={`Earlier ${earlierLabel}`}
                            >
                              Earlier {earlierLabel.replace(/^Review #/, '#')}
                            </Link>
                          </>
                        ) : null}
                      </span>
                    ) : null}
                  </div>
                </td>
                <td className={styles.subject} title={view.target}>
                  {subject}
                </td>
                {decisions ? (
                  <td className={styles.decision}>
                    {review ? (
                      <>
                        {decision ? (
                          <span>{resultLabel(decision)}</span>
                        ) : !view.commit ? (
                          'No decision recorded'
                        ) : null}
                        {view.commit ? (
                          <span className={styles.commit} title={view.commit}>
                            <GitCommitHorizontal size={15} aria-hidden="true" />
                            {commitNumber ? (
                              `Commit #${commitNumber}`
                            ) : (
                              <span className="sr-only">Committed</span>
                            )}
                            <code>{shortHash(view.commit)}</code>
                          </span>
                        ) : null}
                      </>
                    ) : (
                      <span aria-hidden="true">—</span>
                    )}
                  </td>
                ) : null}
                <td className={styles.date}>
                  <RecordTime date={record.created_at} />
                  <ChevronRight size={15} aria-hidden="true" />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
