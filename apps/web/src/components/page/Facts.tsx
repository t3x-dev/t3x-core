import type { ReactNode } from 'react';
import type { ItemStatus } from '@/domain/format/itemStatus';
import styles from './Facts.module.css';
import { StatusLabel } from './PageLayout';

export function Facts({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul className={styles.facts} aria-label={label}>
      {children}
    </ul>
  );
}

/** One fact about the thing on this page. Its colour says which one, and its status whether to act. */
export function Fact({
  name,
  value,
  icon,
  tone,
  status,
  onOpen,
  children,
}: {
  name: string;
  value: string;
  icon: ReactNode;
  tone: 'schema' | 'checks' | 'sources' | 'branch';
  status?: ItemStatus;
  onOpen?: () => void;
  children?: ReactNode;
}) {
  const content = (
    <>
      <span className={styles.icon}>{icon}</span>
      <span className={styles.name}>{name}</span>{' '}
      <span className={styles.value}>
        {value}
        {children}
      </span>{' '}
      {status && (
        <span className={styles.status}>
          <StatusLabel status={status} />
        </span>
      )}
    </>
  );
  return (
    <li data-fact={tone}>
      {onOpen ? (
        <button type="button" className={styles.fact} onClick={onOpen}>
          {content}
        </button>
      ) : (
        <div className={styles.fact}>{content}</div>
      )}
    </li>
  );
}

/** One block for each check. The words beside it carry the same result. */
export function CheckBlocks({ checks }: { checks: readonly { id: string; status: string }[] }) {
  return (
    <span className={styles.bar} aria-hidden="true">
      {checks.map((check) => (
        <span key={check.id} data-check={check.status} />
      ))}
    </span>
  );
}
