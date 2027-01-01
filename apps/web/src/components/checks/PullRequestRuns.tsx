import { usePathname } from 'next/navigation';
import { ItemList, ItemRow } from '@/components/page/PageLayout';
import {
  type CheckRecord,
  contentChecks,
  passedCheckCount,
  pullRequestRuns,
} from '@/domain/project/checks';
import { useActorLabel } from '@/hooks/accounts/useActorLabel';
import styles from './RunDetails.module.css';

/** Every run of the checks, newest first, as GitHub Actions keeps them. */
export function PullRequestRuns({
  record,
  projectId,
  params,
}: {
  record: CheckRecord;
  projectId: string;
  params: URLSearchParams;
}) {
  const pathname = usePathname();
  const runs = pullRequestRuns(record);
  const label = useActorLabel(
    runs.map(({ actor }) => actor),
    projectId
  );
  if (runs.length < 2) return null;
  const shown = Number(record.payload.run_number ?? runs[0]?.number);
  const href = (number: number) => {
    const next = new URLSearchParams(params);
    for (const key of ['check', 'finding', 'panel', 'log', 'line', 'step', 'severity', 'run'])
      next.delete(key);
    if (number !== runs[0]?.number) next.set('run', String(number));
    return next.size ? `${pathname}?${next}` : pathname;
  };
  return (
    <section className={styles.runs}>
      <h2>Runs</h2>
      <ItemList label="Runs">
        {runs.map(({ number, checks, actor, time }) => {
          const content = contentChecks(
            checks.map(({ kind, status }) => ({ kind: String(kind), status: String(status) }))
          );
          const failed = content.some(({ status }) => status === 'failed' || status === 'blocked');
          return (
            <ItemRow
              key={number}
              name={`Run ${number}`}
              value={content.length ? passedCheckCount(content) : 'No checks'}
              quiet={!content.length}
              who={label(actor)}
              status={content.length ? (failed ? 'Blocked' : 'Done') : undefined}
              time={time}
              href={href(number)}
              current={number === shown}
            />
          );
        })}
      </ItemList>
    </section>
  );
}
