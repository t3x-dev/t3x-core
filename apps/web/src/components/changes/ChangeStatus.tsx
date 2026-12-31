import {
  Check,
  Circle,
  CircleDot,
  ClipboardCheck,
  Clock3,
  GitCommitHorizontal,
  type LucideIcon,
  PenLine,
} from 'lucide-react';
import type { ReactNode } from 'react';
import styles from './ChangeStatus.module.css';

export type ChangeStage =
  | 'input'
  | 'local'
  | 'proposed'
  | 'earlier'
  | 'draft'
  | 'reviewing'
  | 'review'
  | 'committed';

/** The one set of names for where a change is. Lists, cards and Activity all use it. */
const stages: Record<ChangeStage, { icon: LucideIcon; label: string }> = {
  input: { icon: PenLine, label: 'Editing' },
  local: { icon: Circle, label: 'Not saved' },
  proposed: { icon: PenLine, label: 'Proposed' },
  earlier: { icon: Clock3, label: 'Earlier proposal' },
  draft: { icon: CircleDot, label: 'In draft' },
  reviewing: { icon: ClipboardCheck, label: 'In review' },
  review: { icon: Check, label: 'Ready to approve' },
  committed: { icon: GitCommitHorizontal, label: 'Committed' },
};

export const stageLabel = (stage: ChangeStage) => stages[stage].label;

export function StageIcon({ stage }: { stage: ChangeStage }) {
  const { icon: Icon } = stages[stage];
  return <Icon size={16} aria-hidden="true" className={styles.icon} data-stage={stage} />;
}

export function ChangeStatus({ stage, children }: { stage: ChangeStage; children?: ReactNode }) {
  return (
    <span className={styles.status} data-stage={stage}>
      <StageIcon stage={stage} />
      {children ?? stages[stage].label}
    </span>
  );
}
