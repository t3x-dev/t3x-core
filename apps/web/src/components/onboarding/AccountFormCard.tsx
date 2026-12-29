import type { ReactNode } from 'react';
import { T3XArt } from '@/components/art/T3XArt';
import styles from './AccountFormCard.module.css';

/** One form beside the T3X art, for every step on the way in. */
export function AccountFormCard({
  title,
  description,
  complete,
  children,
}: {
  title: string;
  description?: string | null;
  /** The step succeeded, so the last block moves home. */
  complete?: boolean;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby="account-form-title" className={styles.content}>
      <div className={styles.form}>
        <h1 id="account-form-title" className={styles.title}>
          {title}
        </h1>
        {description && <p className={styles.description}>{description}</p>}
        {children}
      </div>
      <div className={styles.wall}>
        <T3XArt complete={complete} />
      </div>
    </section>
  );
}
