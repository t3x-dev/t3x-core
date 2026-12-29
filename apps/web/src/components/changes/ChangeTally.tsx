import type { ReactNode } from 'react';
import {
  type ChangeKind,
  changeKinds,
  changeWords,
  type NamedChange,
} from '@/domain/changes/changePresentation';
import styles from './ChangeTally.module.css';
import { Ribbon } from './Ribbon';

const signs: Record<ChangeKind, string> = {
  added: '+',
  edited: '~',
  moved: '~',
  renamed: '~',
  removed: '−',
};

/** How much changed and in which way, readable before any value is. */
export function ChangeTally({
  rows,
  children,
}: {
  rows: readonly NamedChange[];
  children?: ReactNode;
}) {
  const parts = changeKinds
    .map((kind) => ({ kind, count: rows.filter((row) => row.kind === kind).length }))
    .filter(({ count }) => count);
  return (
    <div className={styles.tally}>
      {parts.length > 1 && (
        <Ribbon
          parts={parts.map(({ kind, count }) => ({
            tone: kind === 'added' || kind === 'removed' ? kind : 'edited',
            count,
          }))}
        />
      )}
      <p>
        {parts.map(({ kind, count }) => (
          <span key={kind} className={styles.count} data-kind={kind}>
            <span aria-hidden="true">{signs[kind]}</span>
            {count} {changeWords[kind]}
          </span>
        ))}
        {children}
      </p>
    </div>
  );
}
