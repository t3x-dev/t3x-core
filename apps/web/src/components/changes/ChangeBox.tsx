import type { ReactNode } from 'react';
import styles from './ChangeBox.module.css';

/** How many changes a list has, then the parts that a person must know. */
export function Counts({
  total,
  parts,
  noun = 'change',
}: {
  total: number;
  parts: string[];
  noun?: string;
}) {
  return (
    <p className={styles.counts}>
      <strong>
        {total} {total === 1 ? noun : `${noun}s`}
      </strong>
      {parts.map((part) => (
        <span key={part}>{part}</span>
      ))}
    </p>
  );
}

/** The box around a list of changes: the counts, one action for the whole list, then the rows. */
export function ChangeBox({
  label,
  counts,
  action,
  children,
}: {
  label?: string;
  counts: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={styles.box} aria-label={label}>
      <div className={styles.heading}>
        {counts}
        {action}
      </div>
      {children}
    </section>
  );
}
