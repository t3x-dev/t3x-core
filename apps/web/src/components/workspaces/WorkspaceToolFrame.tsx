import type { ReactNode } from 'react';
import styles from './WorkspaceToolFrame.module.css';

/** The Draft tab strip owns expand and close. Tool content owns its object and actions. */
export function WorkspaceToolFrame({
  title,
  name = title,
  status,
  identity,
  headerActions,
  children,
  feedback,
  secondary,
  primary,
  hidden = false,
}: {
  title: string;
  /** What this tool shows, when that says more than the tool's own title. */
  name?: string;
  status?: ReactNode;
  identity?: ReactNode;
  headerActions?: ReactNode;
  children: ReactNode;
  feedback?: ReactNode;
  secondary?: ReactNode;
  primary?: ReactNode;
  hidden?: boolean;
}) {
  return (
    <section aria-label={title} className={styles.frame} hidden={hidden}>
      <header>
        {headerActions || status ? (
          <div className={styles.title}>
            <h2>{name}</h2>
            {status}
            {headerActions && <div className={styles.tools}>{headerActions}</div>}
          </div>
        ) : (
          <h2>{name}</h2>
        )}
        {identity && <div className={styles.identity}>{identity}</div>}
      </header>
      <div className={styles.body}>{children}</div>
      {feedback || secondary || primary ? (
        <footer>
          {feedback && <div className={styles.feedback}>{feedback}</div>}
          {secondary}
          {primary && <div className={styles.primary}>{primary}</div>}
        </footer>
      ) : null}
    </section>
  );
}
