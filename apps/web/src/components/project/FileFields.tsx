'use client';

import { useState } from 'react';
import { NodeRow, NodeRows } from '@/components/changes/NodeRow';
import { valueText } from '@/domain/format/valueText';
import type { StatePointRow } from '@/domain/project/stateViewModel';
import styles from './StateOverviewView.module.css';

/** The fields of one file, to read in place. For a page that has no Structure view. */
export function FileFields({
  rows,
  values,
}: {
  /** The rows inside the file, in reading order. */
  rows: readonly StatePointRow[];
  values: ReadonlyMap<string, { value: unknown } | null>;
}) {
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [opened, setOpened] = useState<string>();
  const top = rows[0]?.depth ?? 0;
  const visible: StatePointRow[] = [];
  let hiddenBelow: number | undefined;
  for (const row of rows) {
    if (hiddenBelow !== undefined && row.depth > hiddenBelow) continue;
    hiddenBelow = closed.has(row.id) ? row.depth : undefined;
    visible.push(row);
  }
  return (
    <NodeRows value="Value">
      <div role="tree" aria-label="Fields">
        {visible.map((row) => {
          const toggle = () => {
            const next = new Set(closed);
            if (!next.delete(row.id)) next.add(row.id);
            setClosed(next);
          };
          const value = values.get(row.path)?.value;
          const text = row.expandable ? row.value : valueText(value, row.key) || row.value;
          return (
            <NodeRow
              key={row.id}
              name={row.key}
              path={row.path}
              depth={row.depth - top}
              section={row.expandable}
              // Opening a field shows its whole value where the short one was.
              value={
                opened === row.id ? (
                  <p className={styles.fullValue}>{typeof value === 'string' ? value : text}</p>
                ) : (
                  text
                )
              }
              open={opened === row.id}
              expanded={row.expandable ? !closed.has(row.id) : undefined}
              onToggle={toggle}
              onOpen={
                row.expandable ? toggle : () => setOpened(opened === row.id ? undefined : row.id)
              }
            />
          );
        })}
      </div>
    </NodeRows>
  );
}
