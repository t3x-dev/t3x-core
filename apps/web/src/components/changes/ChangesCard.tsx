import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import styles from './ChangesCard.module.css';

/** The main card on a page about one change: the places it touches, then its real values. */
export function ChangesCard({
  label,
  title,
  onOpen,
  children,
}: {
  label: string;
  title: string;
  /** Opens every change. Leave it out when there is nothing to open. */
  onOpen?: () => void;
  children?: ReactNode;
}) {
  const heading = (
    <>
      <span className={styles.name}>Changes</span> <strong>{title}</strong>
    </>
  );
  return (
    <section className={styles.card} aria-label={label}>
      {onOpen ? (
        <button type="button" className={styles.headline} onClick={onOpen}>
          {heading}
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      ) : (
        <p className={styles.headline}>{heading}</p>
      )}
      {children}
    </section>
  );
}
