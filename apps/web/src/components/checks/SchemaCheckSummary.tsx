import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { SchemaMark } from '@/components/icons/SchemaMark';
import { When } from '@/components/shared/When';
import { shortHash } from '@/domain/format/formatters';
import { checksHref } from '@/domain/project/checks';
import {
  SCHEMA_CHECK_LABELS,
  type SchemaCheck,
  schemaCheckDetail,
} from '@/domain/project/schemaCheck';
import { RunStatus } from './RunStatus';
import styles from './SchemaCheckSummary.module.css';

const SHOWN_PROBLEMS = 3;

/** One plain answer for the newest version: does the content follow its schema? */
export function SchemaCheckSummary({
  projectId,
  repositoryPath,
  branch,
  head,
  check,
  failed,
}: {
  projectId: string;
  repositoryPath?: string;
  branch: string;
  head: string | null;
  check: SchemaCheck | null;
  failed: boolean;
}) {
  if (!head && !failed) return null;
  const record = check?.record;
  const checkedAt = record?.created_at ?? check?.checkedAt;
  const problems = check?.status === 'failed' ? check.problems : [];
  const more = problems.length - SHOWN_PROBLEMS;
  return (
    <section
      className={styles.summary}
      aria-label="Schema check"
      aria-busy={!check && !failed}
      data-result={check?.status}
    >
      <div className={styles.head}>
        <SchemaMark size={17} aria-hidden="true" />
        <h2>Schema check</h2>
        {check ? (
          <RunStatus status={check.status} label={SCHEMA_CHECK_LABELS[check.status]} />
        ) : null}
        <span className={styles.version}>
          Newest version of {branch}
          {head ? (
            <>
              {' '}
              <code title={head}>{shortHash(head)}</code>
            </>
          ) : null}
        </span>
        {record ? (
          <Link
            className={styles.open}
            href={checksHref(projectId, {
              repositoryPath,
              recordId: record.address ?? record.id,
              checkId: check?.checkId,
            })}
          >
            View result <ArrowRight size={14} aria-hidden="true" />
          </Link>
        ) : null}
      </div>
      <p className={styles.detail}>
        {failed
          ? 'The schema check could not be loaded. Refresh to try again.'
          : check
            ? schemaCheckDetail(check)
            : 'Loading the schema check…'}
        {checkedAt ? (
          <>
            {' '}
            Checked <When at={checkedAt} />.
          </>
        ) : null}
      </p>
      {problems.length ? (
        <ul>
          {problems.slice(0, SHOWN_PROBLEMS).map((problem, index) => (
            <li key={`${index}:${problem.path}`}>
              {problem.path && !problem.message.includes(problem.path) ? (
                <code>{problem.path}</code>
              ) : null}{' '}
              {problem.message}
            </li>
          ))}
          {more > 0 ? <li>{more} more in the full result</li> : null}
        </ul>
      ) : null}
    </section>
  );
}
