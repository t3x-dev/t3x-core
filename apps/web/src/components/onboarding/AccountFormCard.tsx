import type { ReactNode } from 'react';
import { ProjectCover } from '@/components/catalog/ProjectCover';
import styles from './AccountFormCard.module.css';

/** One form beside one picture. The picture is drawn from the project the person came from. */
export function AccountFormCard({
  title,
  description,
  coverSeed = 't3x',
  children,
}: {
  title: string;
  description?: string;
  coverSeed?: string;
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
        <ProjectCover seed={coverSeed} fields={46} width={700} height={700} />
      </div>
    </section>
  );
}
