import page from './PageLayout.module.css';
import styles from './PageSkeleton.module.css';

/** The widths of the bars in each row, so the list reads as names and values. */
const ROWS = [
  [30, 24, 60],
  [62, 70, 80],
  [44, 52, 56],
  [70, 38, 72],
  [52, 58, 64],
] as const;

/** Bars the size of the rows of a list, for a page that already shows its title. */
export function RowsSkeleton() {
  return (
    <div aria-hidden="true" className={`${styles.bars} ${styles.list}`}>
      {ROWS.map((widths) => (
        <div key={widths.join()} className={styles.row}>
          {widths.map((width) => (
            <span key={width} className={styles.bar} style={{ width: `${width}%` }} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** A page of a project before its content arrives: its title, then bars the size of its rows. */
export function PageSkeleton({ title }: { title?: string }) {
  return (
    <div
      className="mx-auto w-full max-w-[var(--repo-page-max-width)] px-[var(--project-page-gutter)]"
      data-repository-view-pending=""
    >
      <output className="sr-only">Loading view…</output>
      <header className={page.title}>
        {title ? (
          <h1>{title}</h1>
        ) : (
          <span className={`${styles.bars} ${styles.bar} ${styles.title}`} />
        )}
      </header>
      <RowsSkeleton />
    </div>
  );
}
