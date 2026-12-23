'use client';

import { ArrowRight, ChevronRight, Folder } from 'lucide-react';
import { useMemo } from 'react';
import { formatDate } from '@/domain/format/formatters';
import { isOverviewFolder } from '@/domain/project/stateFieldTable';
import type { StatePointRow } from '@/domain/project/stateViewModel';
import styles from './StateOverviewView.module.css';

const folderDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });

// Structure supplies pre-order rows. Keep the full path only for navigation;
// keys can contain separators, so use depth to group the preview labels.
function directoryEntries(rows: StatePointRow[]) {
  const entries: { row: StatePointRow; keys: string[] }[] = [];
  let current: string[] | undefined;
  for (const row of rows) {
    if (row.depth <= 1) {
      current = undefined;
      if (isOverviewFolder(row)) {
        current = [];
        entries.push({ row, keys: current });
      }
    } else if (row.depth === 2 && current && current.length < 4) {
      current.push(row.key || '(empty key)');
    }
  }
  return entries;
}

export function StateStructureSummary({
  rows,
  onInspect,
  modifiedTimes,
}: {
  rows: StatePointRow[] | null;
  onInspect?: (path?: string) => void;
  modifiedTimes?: ReadonlyMap<string, string>;
}) {
  const entries = useMemo(() => (rows ? directoryEntries(rows) : []), [rows]);
  if (!entries.length) {
    return (
      <div className={styles.directoryEmpty}>
        <span>{rows ? 'No top-level folders' : 'Directory unavailable'}</span>
        {onInspect && (
          <button type="button" className={styles.sidebarLink} onClick={() => onInspect()}>
            View in Structure <ArrowRight aria-hidden="true" />
          </button>
        )}
      </div>
    );
  }
  return (
    <div className={styles.directory}>
      {entries.map(({ row, keys }) => {
        const name = row.key || '(empty key)';
        const modified = modifiedTimes?.get(row.path);
        const preview =
          row.type === 'array'
            ? 'Array'
            : keys.slice(0, 3).join(', ') + (keys.length > 3 ? '…' : '');
        const content = (
          <>
            <span className={styles.entryName}>
              <Folder aria-hidden="true" />
              {name}
            </span>
            <span className={styles.entryPreview} title={preview}>
              {preview}
            </span>
            <span className={styles.entryCount}>{row.value}</span>
            <span className={styles.entryDate}>
              {modified && (
                <time dateTime={modified} title={`Last modified ${formatDate(modified)}`}>
                  {folderDate.format(new Date(modified))}
                </time>
              )}
            </span>
            {onInspect && <ChevronRight aria-hidden="true" />}
          </>
        );
        return onInspect ? (
          <button
            key={row.id}
            type="button"
            className={styles.structureRow}
            aria-label={`Open ${name} in Structure`}
            onClick={() => onInspect(row.path)}
          >
            {content}
          </button>
        ) : (
          <div key={row.id} className={styles.structureRow}>
            {content}
          </div>
        );
      })}
    </div>
  );
}
