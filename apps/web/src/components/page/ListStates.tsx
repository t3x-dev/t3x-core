import Link from 'next/link';
import styles from './ListStates.module.css';

/** What is still open and what is done, above any list of work. Each one is a link. */
export function ListStates<T extends string>({
  label,
  items,
  current,
  href,
}: {
  label: string;
  /** The count stays out until it is known. */
  items: readonly { id: T; label: string; count?: number }[];
  current: T;
  href: (id: T) => string;
}) {
  return (
    <nav aria-label={label} className={styles.states}>
      {items.map(({ id, label: name, count }) => (
        <Link key={id} href={href(id)} aria-current={current === id ? 'page' : undefined}>
          {name} {count === undefined ? null : <span>{count}</span>}
        </Link>
      ))}
    </nav>
  );
}
