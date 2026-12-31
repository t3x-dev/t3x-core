import type { PageDesignView } from '@t3x-dev/api-client';
import { ArrowRight, PanelsTopLeft } from 'lucide-react';
import Link from 'next/link';
import { shortHash } from '@/domain/format/formatters';
import { pageCheckResult } from '@/domain/project/pageCheck';
import { RunStatus } from './RunStatus';
import styles from './SchemaCheckSummary.module.css';

function outcome({ page, check }: PageDesignView): [status: string, label: string, detail: string] {
  if (check?.different.length)
    return [
      'failed',
      'Differs',
      `${pageCheckResult(check)}. The default page is shared instead of this one.`,
    ];
  if (!page)
    return [
      'warning',
      'Does not fit',
      'This version no longer fits the design. The default page is shared instead.',
    ];
  if (!check) return ['not_verified', 'Not checked', 'The values could not be compared this time.'];
  return ['passed', 'Matches', `${pageCheckResult(check)} the committed version.`];
}

/** Whether the page people share says what the newest version says. */
export function PageCheckSummary({
  branch,
  head,
  design,
  href,
}: {
  branch: string;
  head: string;
  design: PageDesignView;
  href: string;
}) {
  const [status, label, detail] = outcome(design);
  return (
    <section className={styles.summary} aria-label="Page check" data-result={status}>
      <div className={styles.head}>
        <PanelsTopLeft size={17} aria-hidden="true" />
        <h2>Page check</h2>
        <RunStatus status={status} label={label} />
        <span className={styles.version}>
          Newest version of {branch} <code title={head}>{shortHash(head)}</code>
        </span>
        <Link className={styles.open} href={href} prefetch={false}>
          View page <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </div>
      <p className={styles.detail}>{detail}</p>
    </section>
  );
}
