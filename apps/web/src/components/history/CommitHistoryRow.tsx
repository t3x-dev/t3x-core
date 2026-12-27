'use client';

import { GitMerge } from 'lucide-react';
import { commitByline, historyTime } from '@/domain/format/formatters';
import { COMPACT_GRAPH_ROW_HEIGHT, type CommitRail } from '@/domain/history/compactCommitGraph';
import { type HistoryRow, participantName, revisionLabel } from '@/domain/history/historySearch';
import { cn } from '@/utils/cn';
import styles from './HistoryList.module.css';

const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const time = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function Rail({
  rail,
  width,
  divider = false,
  selected,
}: {
  rail: CommitRail;
  width: number;
  divider?: boolean;
  selected?: boolean;
}) {
  const paths = divider ? rail.continuations : rail.segments;
  return (
    <span className={styles.rail} style={{ width }} aria-hidden="true">
      <svg
        aria-hidden="true"
        width={width}
        height="100%"
        preserveAspectRatio="none"
        viewBox={`0 0 ${width} ${COMPACT_GRAPH_ROW_HEIGHT}`}
        fill="none"
      >
        {paths.map(({ d, color }) => (
          <path key={d} d={d} stroke={color} strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
      {!divider && (
        <span
          className={styles.dot}
          style={{ left: rail.x, color: rail.color }}
          data-side={rail.branchIndex > 0 || undefined}
          data-selected={selected || undefined}
        />
      )}
    </span>
  );
}

export function CommitHistoryRow({
  item,
  rail,
  width,
  showDay,
  showBranch,
  isActive,
  isSelected,
  actorName,
  onOpen,
}: {
  item: HistoryRow;
  rail: CommitRail;
  width: number;
  showDay: boolean;
  showBranch: boolean;
  isActive?: boolean;
  isSelected?: boolean;
  actorName?: (id: string) => string | undefined;
  onOpen: (hash: string) => void;
}) {
  const { commit, title, diffStats } = item;
  const when = new Date(commit.committed_at);
  const known = Number.isFinite(when.getTime());
  const merge = commit.parents.length > 1;
  const stats =
    diffStats &&
    `${diffStats.addedCount} added, ${diffStats.modifiedCount} modified, ${diffStats.removedCount} removed`;
  return (
    <>
      {showDay && (
        <div className={styles.day}>
          <Rail rail={rail} width={width} divider />
          {known ? date.format(when) : 'Date unknown'}
        </div>
      )}
      <button
        type="button"
        onClick={() => onOpen(commit.hash)}
        aria-current={isSelected || undefined}
        data-commit-hash={commit.hash}
        className={cn(styles.row, isActive && styles.rowActive)}
      >
        <Rail rail={rail} width={width} selected={isSelected} />
        <span className={styles.commit}>
          <span className={styles.message} title={[title, stats].filter(Boolean).join('\n')}>
            {merge && <GitMerge aria-label="Merge commit" size={14} />}
            <span>{title}</span>
          </span>
          <span className={styles.meta}>
            <span className={styles.number} title={commit.hash}>
              {revisionLabel(commit)}
            </span>
            <span className={styles.author} title={commitByline(commit)}>
              {participantName(commit, actorName)}
            </span>
            {showBranch && commit.branch && !commit.branchUnavailable && (
              <span className={styles.branch} style={{ color: rail.color }} title={commit.branch}>
                {commit.branch}
              </span>
            )}
            <time
              dateTime={known ? commit.committed_at : undefined}
              title={historyTime(commit.committed_at)}
            >
              {known ? time.format(when) : 'Time unknown'}
            </time>
          </span>
        </span>
      </button>
    </>
  );
}
