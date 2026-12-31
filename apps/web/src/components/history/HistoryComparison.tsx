'use client';

import { ArrowLeftRight } from 'lucide-react';
import { useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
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
  return (
    <HistoryComparison
      commits={commits}
      base={base}
      target={target}
      href={(from, to) => {
        const url = new URL(address, 'https://t3x.local');
        url.searchParams.set('base', from);
        url.searchParams.set('target', to);
        url.searchParams.delete('node');
        return url.pathname + url.search;
      }}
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
}: {
  commits: HistoryRow[];
  base: string;
  target: string;
  /** Keeps one chosen version while the other is still open. */
  update?: (values: Record<string, string | null>) => void;
  href: (base: string, target: string) => string;
  status?: ReactNode;
}) {
  const router = useRouter();
  /** Two different versions are all a comparison needs, so it opens at once. */
  function choose(from: string, to: string) {
    if (from && to && from !== to) router.push(href(from, to));
    else update?.({ compareFrom: from, compareTo: to });
  }
  function endpoint(label: 'Base' | 'Target', value: string) {
    return (
      <label className={styles.endpoint}>
        {label}
        <select
          data-long
          value={value}
          title={value}
          onChange={({ target: { value: chosen } }) =>
            label === 'Base' ? choose(chosen, target) : choose(base, chosen)
          }
        >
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
          onClick={() => choose(target, base)}
        >
          <ArrowLeftRight size={15} aria-hidden="true" />
        </button>
        {endpoint('Target', target)}
        <p>
          {base && base === target
            ? 'Choose two different commits.'
            : (status ?? 'Choose the version to compare with. Load older commits to see more.')}
        </p>
      </section>
    </div>
  );
}
