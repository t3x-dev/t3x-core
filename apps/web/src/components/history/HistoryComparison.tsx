'use client';

import { ArrowLeftRight } from 'lucide-react';
import Link from 'next/link';
import { commitTitle, historyTime, shortHash } from '@/domain/format/formatters';
import type { ApiCommit } from '@/types/api';
import styles from './HistoryList.module.css';

export function HistoryComparison({
  commits,
  base,
  target,
  update,
  href,
}: {
  commits: ApiCommit[];
  base: string;
  target: string;
  update: (values: Record<string, string | null>) => void;
  href: string;
}) {
  const valid = !!base && !!target && base !== target;
  function endpoint(label: 'Base' | 'Target', value: string) {
    const key = label === 'Base' ? 'compareFrom' : 'compareTo';
    return (
      <label className={styles.endpoint}>
        {label}
        <select value={value} title={value} onChange={(e) => update({ [key]: e.target.value })}>
          <option disabled value="">
            Choose a commit
          </option>
          {value && !commits.some((c) => c.hash === value) && (
            <option value={value}>{shortHash(value)} · Outside the current list</option>
          )}
          {commits.map((c) => (
            <option key={c.hash} value={c.hash}>
              {c.address_number ? '#' + c.address_number + ' · ' : ''}
              {shortHash(c.hash)} · {historyTime(c.committed_at)} ·{' '}
              {commitTitle(c.message, c.operation_count)}
            </option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <div className={styles.comparison}>
      <section aria-label="Choose comparison versions" className={styles.range}>
        {endpoint('Base', base)}
        <button
          className={styles.backButton}
          type="button"
          aria-label="Swap versions"
          title="Swap versions"
          onClick={() => update({ compareFrom: target, compareTo: base })}
        >
          <ArrowLeftRight size={15} aria-hidden="true" />
        </button>
        {endpoint('Target', target)}
        {valid ? (
          <Link prefetch={false} className={styles.compareAction} href={href}>
            Compare
          </Link>
        ) : (
          <button type="button" className={styles.compareAction} disabled>
            Compare
          </button>
        )}
        <p>
          {base && base === target
            ? 'Choose two different commits.'
            : 'Base → Target · Filter the list or load older commits to find more versions.'}
        </p>
      </section>
    </div>
  );
}
