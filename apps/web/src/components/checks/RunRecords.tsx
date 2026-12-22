import {
  Braces,
  CheckCircle2,
  ChevronRight,
  CircleDashed,
  ClipboardCheck,
  GitCommitHorizontal,
  GitPullRequest,
  Workflow,
  XCircle,
} from 'lucide-react';
import Link from 'next/link';
import { shortHash } from '@/domain/format/formatters';
import {
  CHECK_KIND_LABELS,
  type CheckRecord,
  checkRecordView,
  checksHref,
  textValue,
} from '@/domain/project/checks';
import {
  recordedDecision,
  recordGroups,
  recordLabel,
  resultLabel,
} from '@/domain/project/runRecords';
import styles from './RunRecords.module.css';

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
      {value.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
      <span>{value.toLocaleTimeString(undefined, { hour12: false })}</span>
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
  const groups = recordGroups(records);
  return (
    <section className={styles.list} aria-label="Run records">
      <div className={styles.table}>
        <div className={styles.labels}>
          <span>Record</span>
          <span>Check result</span>
          <span>Decision / commit</span>
          <span>Recorded or updated</span>
        </div>
        {Array.from(groups, ([key, group]) => {
          const showTransition =
            new Set(group.records.map((record) => record.payload.transition_id)).size > 1;
          const rows = group.records.map((record) => {
            const view = checkRecordView(record);
            const decision = recordedDecision(record);
            const outcome = decision ? decision[0].toUpperCase() + decision.slice(1) : '';
            const commitNumber =
              matchedCommit && view.commit === matchedCommit.id ? matchedCommit.number : undefined;
            const failedChecks =
              record.kind === 'review'
                ? view.items
                    .filter((item) => item.status === 'failed')
                    .map((item) => item.title)
                    .join(' · ')
                : '';
            const snapshotId = view.snapshot || record.id.replace(/^review:/, '');
            const transition = textValue(record.payload.transition_id);
            const href = checksHref(projectId, {
              repositoryPath,
              recordId: record.address ?? record.id,
              returnTo,
            });
            const Icon = icons[record.kind];
            const review = record.kind === 'review';
            const ResultIcon =
              view.status === 'passed'
                ? CheckCircle2
                : view.status === 'failed'
                  ? XCircle
                  : CircleDashed;
            const target =
              record.kind === 'schema' && view.commit ? shortHash(view.commit) : view.target;
            return (
              <Link
                className={styles.row}
                key={record.id}
                href={href}
                onNavigate={() => onNavigate(href)}
              >
                <div className={styles.identity}>
                  <Icon size={16} aria-hidden="true" />
                  <div className={styles.description}>
                    <strong title={record.id}>
                      {review ? recordLabel(record) : view.title || CHECK_KIND_LABELS[record.kind]}
                    </strong>
                    {review ? (
                      <span title={snapshotId}>
                        Snapshot {snapshotId.replace(/^rvs_/, '').slice(0, 8)}
                      </span>
                    ) : (
                      <>
                        {record.kind !== 'pull-request' ? (
                          <span title={record.id}>{recordLabel(record)}</span>
                        ) : null}
                        {target ? <span title={view.target}>{target}</span> : null}
                      </>
                    )}
                    {review && showTransition && transition ? (
                      <span title={transition}>
                        Transition {transition.replace(/^trn_/, '').slice(0, 8)}
                      </span>
                    ) : null}
                  </div>
                </div>
                <span className={styles.status} data-outcome={view.status}>
                  <ResultIcon size={15} aria-hidden="true" />
                  {resultLabel(view.status)}
                  {failedChecks ? <span className={styles.reason}>{failedChecks}</span> : null}
                </span>
                <span className={styles.decision}>
                  {review ? (
                    view.commit ? (
                      <>
                        <span>
                          {outcome ? `${outcome} · ` : null}
                          {commitNumber ? `Commit #${commitNumber}` : 'Committed'}
                        </span>
                        <code title={view.commit}>
                          <GitCommitHorizontal size={14} aria-hidden="true" />
                          {shortHash(view.commit)}
                        </code>
                      </>
                    ) : decision ? (
                      outcome
                    ) : (
                      'No decision recorded'
                    )
                  ) : (
                    <>
                      <span aria-hidden="true">—</span>
                      <span className="sr-only">No decision in this record</span>
                    </>
                  )}
                </span>
                <RecordTime date={record.created_at} />
                <ChevronRight size={15} aria-hidden="true" />
              </Link>
            );
          });
          return group.heading ? (
            <details key={key} className={styles.group} open>
              <summary>
                <ChevronRight size={14} aria-hidden="true" />
                <strong>{group.heading}</strong>
                <span>
                  {rows.length} {filtered ? 'matching ' : null}
                  {rows.length === 1 ? 'snapshot' : 'snapshots'}
                  <span className="sr-only"> on this page</span>
                </span>
              </summary>
              {rows}
            </details>
          ) : (
            rows
          );
        })}
        <output className={styles.count}>
          {records.length} {records.length === 1 ? 'record' : 'records'} on this page
        </output>
      </div>
    </section>
  );
}
