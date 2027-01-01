import type { ReactNode } from 'react';
import styles from './ChangeCard.module.css';
import { type ChangeStage, ChangeStatus } from './ChangeStatus';

/**
 * One change, from proposal to commit. The change stays the same on every surface;
 * only the stage and the next action differ.
 */
export function ChangeCard({
  label,
  stage,
  stageLabel,
  meta,
  title,
  children,
  notice,
  proof,
  secondary,
  action,
  open,
  onOpen,
}: {
  /** The accessible name of this region. */
  label: string;
  stage: ChangeStage;
  stageLabel?: ReactNode;
  meta?: ReactNode;
  /** Left out where the card's own form shows it. */
  title?: ReactNode;
  children?: ReactNode;
  /** Warnings, limits and recovery. These always stay above the action. */
  notice?: ReactNode;
  proof?: ReactNode;
  secondary?: ReactNode;
  action?: ReactNode;
  /** The full change is showing beside this card. */
  open?: boolean;
  /** Pressing the card shows the full change beside the chat. */
  onOpen?: (source: HTMLButtonElement) => void;
}) {
  return (
    <section aria-label={label} className={styles.card} data-open={open || undefined}>
      <header>
        <p className={styles.stage}>
          <ChangeStatus stage={stage}>{stageLabel}</ChangeStatus>
          {meta && <span className={styles.meta}>{meta}</span>}
        </p>
        {title && (
          <h3>
            {onOpen ? (
              <button
                type="button"
                className={styles.open}
                aria-current={open || undefined}
                onClick={(event) => onOpen(event.currentTarget)}
              >
                {title}
              </button>
            ) : (
              title
            )}
          </h3>
        )}
      </header>
      {children}
      {notice && <div className={styles.notice}>{notice}</div>}
      {(proof || secondary || action) && (
        <footer>
          {proof && <div className={styles.proof}>{proof}</div>}
          <div className={styles.actions}>
            {secondary}
            {action}
          </div>
        </footer>
      )}
    </section>
  );
}
