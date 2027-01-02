import { ChevronRight } from 'lucide-react';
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

/**
 * The one box around a list of changes. It starts with the places that change, or with the counts
 * and one action for the whole list. Then come the rows.
 */
export function ChangeBox({
  label,
  title,
  onOpen,
  counts,
  action,
  children,
}: {
  label?: string;
  /** The places that change, for the main box of a page. */
  title?: string;
  /** Opens every change, from the title. Leave it out when there is nothing to open. */
  onOpen?: () => void;
  counts?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
}) {
  const name = (
    <>
      <span>Changes</span> <strong>{title}</strong>
    </>
  );
  return (
    <section className={styles.box} aria-label={label} data-main={title ? true : undefined}>
      {title && onOpen ? (
        <button type="button" className={styles.title} onClick={onOpen}>
          {name}
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      ) : title ? (
        <p className={styles.title}>{name}</p>
      ) : null}
      {(counts || action) && (
        <div className={styles.heading}>
          {counts}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
