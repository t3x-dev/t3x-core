import Link from 'next/link';
import type { ReactNode } from 'react';
import { StatusLabel } from '@/components/page/PageLayout';
import type { ItemStatus } from '@/domain/format/itemStatus';
import styles from './CatalogCard.module.css';

export const fieldsLabel = (count: number) => `${count} field${count === 1 ? '' : 's'}`;

/** One card for everything that can be opened, wherever it is shown. The whole card is the link. */
export function CatalogCard({
  href,
  mark,
  title,
  facts,
  description,
  status,
  focusKey,
  onOpen,
}: {
  href: string;
  /** The item's own icon. The T3X art never stands for somebody's work. */
  mark: ReactNode;
  title: string;
  /** Short facts after the title, such as who owns it and how much it holds. */
  facts: (string | null | undefined | false)[];
  description?: string | null;
  /** Only on a person's own projects. */
  status?: ItemStatus;
  focusKey?: string;
  onOpen?: () => void;
}) {
  return (
    <li className={styles.item}>
      <Link
        href={href}
        draggable={false}
        prefetch={false}
        className={styles.card}
        data-browse-focus={focusKey}
        onNavigate={onOpen}
      >
        {mark}
        <span className={styles.name}>
          <strong>{title}</strong>
          {status && <StatusLabel status={status} />}
        </span>{' '}
        <span className={styles.facts}>{facts.filter(Boolean).join(' · ')}</span>{' '}
        {description?.trim() && <span className={styles.description}>{description}</span>}
      </Link>
    </li>
  );
}
