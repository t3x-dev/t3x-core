import { FolderGit2, KeyRound, UserRoundPlus } from 'lucide-react';
import type { ReactNode } from 'react';
import styles from './AccountFormCard.module.css';

const icons = { login: KeyRound, register: UserRoundPlus, namespace: FolderGit2 };

export function AccountFormCard({
  kind,
  title,
  description,
  children,
}: {
  kind: keyof typeof icons;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  const Icon = icons[kind];

  return (
    <section aria-labelledby="account-form-title" className={styles.content}>
      <div className={styles.card} data-kind={kind}>
        <span aria-hidden="true" className={styles.emblem}>
          <Icon size={20} />
        </span>
        <h1 id="account-form-title" className={styles.title}>
          {title}
        </h1>
        {description && <p className={styles.description}>{description}</p>}
        {children}
      </div>
    </section>
  );
}
