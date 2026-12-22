'use client';

/**
 * CommitHistoryRow — a single row in the commit history timeline.
 *
 * Displays: commit hash, message, author, relative time, diff stats, branch badge.
 * Clickable → opens the shared State structure and audit view inside History.
 */

import { GitBranch } from 'lucide-react';
import { commitTitle, historyTime, shortHash } from '@/domain/format/formatters';
import { cn } from '@/utils/cn';
import styles from './HistoryList.module.css';

// ============================================================================
// Types
// ============================================================================

export interface CommitHistoryRowProps {
  hash: string;
  addressNumber?: string;
  message: string | null;
  byline: string;
  operationCount?: number;
  committedAt: string;
  branch: string | null;
  /** Number of parents (0 = root, 1 = normal, 2+ = merge) */
  parentCount: number;
  /** Diff stats vs parent (if available) */
  diffStats?: {
    addedCount: number;
    modifiedCount: number;
    removedCount: number;
  } | null;
  /** Number of trees in this commit */
  nodeCount?: number;
  /** Whether this is the first row (no top connector line) */
  isFirst: boolean;
  /** Whether this is the last row (no bottom connector line) */
  isLast: boolean;
  /** Whether this row is keyboard-active */
  isActive?: boolean;
  isSelected?: boolean;
  /** Opens this commit in the History diff review. */
  onOpen: (hash: string) => void;
}

// ============================================================================
// Component
// ============================================================================

export function CommitHistoryRow({
  hash,
  addressNumber,
  message,
  byline,
  operationCount,
  committedAt,
  branch,
  parentCount,
  diffStats,
  nodeCount,
  isLast,
  isActive,
  isSelected,
  onOpen,
}: CommitHistoryRowProps) {
  const date = new Date(committedAt);
  const known = Number.isFinite(date.getTime());

  return (
    <button
      type="button"
      onClick={() => onOpen(hash)}
      aria-current={isSelected || undefined}
      data-commit-hash={hash}
      data-history-last={isLast || undefined}
      className={cn(styles.row, isActive && styles.rowActive)}
    >
      <span className={styles.date} title={known ? committedAt : undefined}>
        {known ? <time dateTime={committedAt}>{historyTime(committedAt)}</time> : 'Time unknown'}
      </span>

      <span className={styles.commit}>
        <span className={styles.message}>
          {addressNumber && <span className={styles.number}>#{addressNumber}</span>}
          <span>{commitTitle(message, operationCount)}</span>
        </span>
        <span className={styles.meta}>
          <span className={styles.hash} title={hash}>
            {shortHash(hash)}
          </span>
          <span className={styles.author}>
            <span>{byline}</span>
          </span>
          {branch && (
            <span className={styles.branch}>
              <GitBranch size={13} strokeWidth={2} />
              <span>{branch}</span>
            </span>
          )}
          {parentCount === 0 && <span className={styles.rootBadge}>Root commit</span>}
          {parentCount >= 2 && <span className={styles.rootBadge}>Merge commit</span>}
          {nodeCount == null ? null : <span className="sr-only">{nodeCount} trees</span>}
        </span>
      </span>

      <span
        className={styles.stats}
        title="Structure changes from the first parent, or an empty base for an initial commit"
      >
        {diffStats && diffStats.addedCount > 0 && (
          <span className={`${styles.stat} ${styles.added}`}>
            <strong>+{diffStats.addedCount}</strong>
            <span className="sr-only">{diffStats.addedCount} added</span>
          </span>
        )}
        {diffStats && diffStats.modifiedCount > 0 && (
          <span className={`${styles.stat} ${styles.modified}`}>
            <strong>~{diffStats.modifiedCount}</strong>
            <span className="sr-only">{diffStats.modifiedCount} modified</span>
          </span>
        )}
        {diffStats && diffStats.removedCount > 0 && (
          <span className={`${styles.stat} ${styles.removed}`}>
            <strong>−{diffStats.removedCount}</strong>
            <span className="sr-only">{diffStats.removedCount} removed</span>
          </span>
        )}
      </span>
    </button>
  );
}
