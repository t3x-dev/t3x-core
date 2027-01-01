import type { PageDesignView } from '@t3x-dev/api-client';
import { ArrowRight, PanelsTopLeft } from 'lucide-react';
import Link from 'next/link';
import { shortHash } from '@/domain/format/formatters';
import { RunStatus } from './RunStatus';
import styles from './SchemaCheckSummary.module.css';

function outcome({ page, check }: PageDesignView): [status: string, label: string, detail: string] {
  if (check?.different.length)
    return [
      'failed',
      'Differs',
      `Values: ${check.matched} of ${check.total} · Shared page: default`,
    ];
  if (!page) return ['warning', 'Does not fit', 'Shared page: default'];
  if (!check) return ['not_verified', 'Not checked', ''];
  return ['passed', 'Matches', `Values: ${check.matched} of ${check.total}`];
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
          {branch} <code title={head}>{shortHash(head)}</code>
        </span>
        <Link className={styles.open} href={href} prefetch={false}>
          View page <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </div>
      {detail && <p className={styles.detail}>{detail}</p>}
    </section>
  );
}
