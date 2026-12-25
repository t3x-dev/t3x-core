'use client';

import { ArrowLeftRight } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useState } from 'react';
import { historyTime, shortHash } from '@/domain/format/formatters';
import { type HistoryRow, revisionLabel } from '@/domain/history/historySearch';
import { useCommitHistoryPages } from '@/hooks/commits/useCommitHistoryPages';
import styles from './HistoryList.module.css';

/** Opened on demand so fixed comparisons do not load the whole timeline. */
export function ChangeVersions({
  projectId,
  address,
  base,
  target,
}: {
  projectId: string;
  address: string;
  base: string;
  target: string;
}) {
  const { commits, loading, hasMore, loadMore, loadingMore, retry, error } = useCommitHistoryPages(
    projectId,
    'all',
    true
  );
  const [choice, setChoice] = useState({ compareFrom: base, compareTo: target });
  const url = new URL(address, 'https://t3x.local');
  url.searchParams.set('base', choice.compareFrom);
  url.searchParams.set('target', choice.compareTo);
  url.searchParams.delete('node');
  return (
    <HistoryComparison
      commits={commits}
      base={choice.compareFrom}
      target={choice.compareTo}
      update={(next) =>
        setChoice((current) => ({
          compareFrom: next.compareFrom ?? current.compareFrom,
          compareTo: next.compareTo ?? current.compareTo,
        }))
      }
      href={url.pathname + url.search}
      unchanged={choice.compareFrom === base && choice.compareTo === target}
      status={
        error ? (
          <>
            <span role="alert">{error}</span>{' '}
            <button type="button" className={styles.textAction} onClick={retry}>
              Retry history
            </button>
          </>
        ) : loading ? (
          'Loading commits…'
        ) : (
          <>
            All branches · {commits.length} commits loaded{' '}
            {hasMore && (
              <button
                type="button"
                className={styles.textAction}
                disabled={loadingMore}
                onClick={loadMore}
              >
                {loadingMore ? 'Loading…' : 'Load older commits'}
              </button>
            )}
          </>
        )
      }
    />
  );
}

export function HistoryComparison({
  commits,
  base,
  target,
  update,
  href,
  status,
  unchanged,
}: {
  commits: HistoryRow[];
  base: string;
  target: string;
  update: (values: Record<string, string | null>) => void;
  href: string;
  status?: ReactNode;
  unchanged?: boolean;
}) {
  const valid = !!base && !!target && base !== target && !unchanged;
  function endpoint(label: 'Base' | 'Target', value: string) {
    const key = label === 'Base' ? 'compareFrom' : 'compareTo';
    return (
      <label className={styles.endpoint}>
        {label}
        <select value={value} title={value} onChange={(e) => update({ [key]: e.target.value })}>
          <option disabled value="">
            Choose a commit
          </option>
          {value && !commits.some(({ commit }) => commit.hash === value) && (
            <option value={value}>{shortHash(value)} · Outside the current list</option>
          )}
          {commits.map(({ commit: c, title }) => (
            <option key={c.hash} value={c.hash}>
              {revisionLabel(c)} · {title}
              {c.branch && !c.branchUnavailable ? ' · ' + c.branch : ''} ·{' '}
              {historyTime(c.committed_at)}
            </option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <div className={styles.comparison} data-inline={!!status || undefined}>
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
            : (status ?? 'Base → Target · Choose from loaded commits or load older versions.')}
        </p>
      </section>
    </div>
  );
}
