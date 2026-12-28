import { type ReactNode, useContext } from 'react';
import { PanelChrome, ToolCard } from '@/components/workspace-shell/ToolCard';
import styles from './WorkspaceToolFrame.module.css';

/** Beside the chat this uses the panel's own header. Classic keeps its separate frame. */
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
  const panel = useContext(PanelChrome);
  if (panel)
    return (
      <section aria-label={title} className={styles.panel} hidden={hidden}>
        <ToolCard
          title={name}
          status={status}
          action={primary}
          note={
            (identity || headerActions) && (
              <div className={styles.note}>
                <div>{identity}</div>
                {headerActions && <div className={styles.tools}>{headerActions}</div>}
              </div>
            )
          }
          footer={
            (feedback || secondary) && (
              <>
                {feedback && <div className={styles.feedback}>{feedback}</div>}
                {secondary}
              </>
            )
          }
        >
          {children}
        </ToolCard>
      </section>
    );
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
