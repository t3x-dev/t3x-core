'use client';

import { ChevronRight, FileText, Folder, FolderOpen } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { StatePointRow } from '@/domain/project/stateViewModel';
import type { StateReading } from '@/hooks/commits/useStateReading';
import styles from './StateOverviewView.module.css';

// Count immediate children in the same pre-order traversal as Structure.
// Paths can include user keys, so do not split them to infer ancestry.
function summarizeChildren(rows: StatePointRow[]) {
  const groups = new Map<string, { count: number; keys: string[] }>();
  const ancestors: StatePointRow[] = [];
  for (const row of rows) {
    const parent = ancestors[row.depth - 1];
    if (parent) {
      const summary = groups.get(parent.id) ?? { count: 0, keys: [] };
      summary.count++;
      if (summary.keys.length < 3) summary.keys.push(row.key || '(empty key)');
      groups.set(parent.id, summary);
    }
    ancestors[row.depth] = row;
  }
  return groups;
}

export function StateStructureSummary({
  rows,
  onInspect,
  reading,
}: {
  reading?: StateReading;
  rows: StatePointRow[];
  onInspect?: (path?: string) => void;
}) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>(reading?.state.overview ?? {});
  const children = useMemo(() => summarizeChildren(rows), [rows]);
  const visible: StatePointRow[] = [];
  let hiddenBelow: number | undefined;
  for (const row of rows) {
    if (hiddenBelow !== undefined && row.depth > hiddenBelow) continue;
    hiddenBelow = undefined;
    visible.push(row);
    if (row.expandable && !(expanded[row.id] ?? row.depth === 0)) hiddenBelow = row.depth;
  }
  return (
    <div className={styles.structureTree}>
      {visible.map((row) => {
        const group = children.get(row.id);
        const open = expanded[row.id] ?? row.depth === 0;
        const Icon = group ? (open ? FolderOpen : Folder) : FileText;
        const label = row.type === 'array' ? 'item' : 'field';
        const description = group
          ? row.type === 'array'
            ? 'Array'
            : group.keys.join(', ') + (group.count > group.keys.length ? '…' : '')
          : row.expandable
            ? row.type === 'array'
              ? 'Empty list'
              : 'Empty object'
            : row.value;
        const content = (
          <>
            <span className={styles.entryName}>
              <Icon aria-hidden="true" />
              {row.key || '(empty key)'}
            </span>
            <span className={styles.entryPreview} title={description}>
              {description}
            </span>
            <span className={styles.entryCount}>
              {group ? `${group.count} ${label}${group.count === 1 ? '' : 's'}` : row.type}
            </span>
            {onInspect ? <ChevronRight aria-hidden="true" /> : null}
          </>
        );
        return (
          <div
            key={row.id}
            className={styles.structureRow}
            style={{ paddingInlineStart: 8 + Math.min(row.depth, 5) * 14 }}
          >
            {group ? (
              <button
                type="button"
                className={styles.structureToggle}
                aria-label={`${open ? 'Collapse' : 'Expand'} ${row.path}`}
                aria-expanded={open}
                onClick={() => {
                  const next = { ...expanded, [row.id]: !open };
                  setExpanded(next);
                  if (reading) {
                    reading.state.overview = next;
                    reading.save();
                  }
                }}
              >
                <ChevronRight aria-hidden="true" />
              </button>
            ) : (
              <span className={styles.structureSpacer} />
            )}
            {onInspect ? (
              <button
                type="button"
                className={styles.structureKey}
                title={row.path}
                aria-label={`Inspect ${row.path}`}
                onClick={() => onInspect(row.path)}
              >
                {content}
              </button>
            ) : (
              <div className={styles.structureKey}>{content}</div>
            )}
          </div>
        );
      })}
      {!rows.length ? <p className={styles.feedback}>This State has no nodes.</p> : null}
    </div>
  );
}
