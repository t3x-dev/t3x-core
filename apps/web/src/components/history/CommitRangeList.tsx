'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { commitByline } from '@/domain/format/formatters';
import {
  commitActorIds,
  type HistoryRow,
  historyRows,
  participantName,
  revisionLabel,
} from '@/domain/history/historySearch';
import { historyCommitHref } from '@/domain/project/objectLocation';
import { getProjectIdHistoryPath } from '@/domain/project/repoPath';
import { useActorName } from '@/hooks/accounts/useActorLabel';
import { useCommitRange } from '@/hooks/commits/useCommitRange';
import type { ApiCommit } from '@/types/api';
import styles from './HistoryList.module.css';

export function CommitRangeList({
  base,
  target,
  loaded,
  repositoryPath,
  returnTo,
}: {
  base: ApiCommit;
  target: ApiCommit;
  loaded?: HistoryRow[];
  repositoryPath?: string;
  returnTo: string;
}) {
  const [requested, setRequested] = useState(false);
  const { range, known, loading, error, loadMore, retry } = useCommitRange(base, target, loaded);
  const titles = useMemo(() => {
    if (!range?.revisions.length) return new Map<string, string>();
    const rows = loaded && loaded.length === known.size ? loaded : historyRows([...known.values()]);
    return new Map(rows.map((row) => [row.commit.hash, row.title]));
  }, [known, loaded, range]);
  const actorName = useActorName(range?.revisions.flatMap(commitActorIds), target.project_id);
  const contributors = loaded
    ? [...new Set(range?.revisions.map((commit) => participantName(commit, actorName)))]
    : [];
  const href = getProjectIdHistoryPath(target.project_id, { repositoryPath, returnTo });
  const title = loaded ? 'Commits introduced by this merge' : 'First-parent commits';
  if (error || range?.missing || loading)
    return (
      <div className={styles.rangeStatus}>
        {error && <span role="alert">{error}</span>}
        <button
          type="button"
          className={styles.textAction}
          disabled={loading}
          onClick={() => {
            setRequested(true);
            if (error) retry();
            else loadMore();
          }}
        >
          {loading
            ? 'Checking history…'
            : error
              ? 'Retry history'
              : known.size > Math.max(2, loaded?.length ?? 0)
                ? 'Check earlier commits'
                : 'Show ' + title.toLowerCase()}
        </button>
      </div>
    );
  if (!range) return null;
  if (range.direction === 'separate')
    return (
      <p className={styles.scopeNote}>
        These versions are on different first-parent paths. Only the net difference is shown.
      </p>
    );
  return (
    <details
      className={styles.rangeList}
      data-change-id="commit-range"
      data-open-requested={requested || undefined}
      open={requested}
    >
      <summary>
        {title} · {range.revisions.length}
        {contributors.length > 0 && (
          <span>
            {' '}
            ·{' '}
            {contributors.length > 2
              ? contributors.length + ' contributors'
              : contributors.join(', ')}
          </span>
        )}
        {range.direction === 'reverse' ? ' · Newer to older' : ''}
      </summary>
      <ol>
        {range.revisions.map((commit) => (
          <li key={commit.hash}>
            <Link prefetch={false} href={historyCommitHref(href, commit)}>
              {revisionLabel(commit)} · {titles.get(commit.hash)}
            </Link>
            <span title={commitByline(commit)}>
              {participantName(commit, actorName)}
              {!commit.branchUnavailable && commit.branch ? ' · ' + commit.branch : ''}
            </span>
          </li>
        ))}
      </ol>
    </details>
  );
}
