import {
  Check,
  CircleDot,
  Clock3,
  GitCommitHorizontal,
  type LucideIcon,
  PenLine,
} from 'lucide-react';
import type { ReactNode } from 'react';
import styles from './ChangeCard.module.css';

export type ChangeStage = 'proposed' | 'earlier' | 'draft' | 'review' | 'committed';

const stages: Record<ChangeStage, { icon: LucideIcon; label: string }> = {
  proposed: { icon: PenLine, label: 'Proposed' },
  earlier: { icon: Clock3, label: 'Earlier proposal' },
  draft: { icon: CircleDot, label: 'Saved to draft' },
  review: { icon: Check, label: 'Ready to approve' },
  committed: { icon: GitCommitHorizontal, label: 'Committed' },
};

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
}: {
  /** The accessible name of this region. */
  label: string;
  stage: ChangeStage;
  stageLabel?: ReactNode;
  meta?: ReactNode;
  title: ReactNode;
  children?: ReactNode;
  /** Warnings, limits and recovery. These always stay above the action. */
  notice?: ReactNode;
  proof?: ReactNode;
  secondary?: ReactNode;
  action?: ReactNode;
}) {
  const { icon: Icon, label: name } = stages[stage];
  return (
    <section aria-label={label} className={styles.card}>
      <header>
        <p className={styles.stage} data-stage={stage}>
          <Icon size={16} aria-hidden="true" />
          {stageLabel ?? name}
          {meta && <span>{meta}</span>}
        </p>
        <h3>{title}</h3>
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
