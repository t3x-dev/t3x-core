import { CheckCircle2, Pencil } from 'lucide-react';
import { markInteraction } from '@/utils/interactionTiming';
import styles from './WorkspaceStageHeader.module.css';

export function WorkspaceStageNavigation({
  mode,
  onModeChange,
  label = 'Workspace stage',
  reviewLabel = 'Review',
  reviewDisabled = false,
  hidden = false,
}: {
  mode?: 'compose' | 'review';
  onModeChange: (mode: 'compose' | 'review') => void;
  label?: string;
  reviewLabel?: string;
  reviewDisabled?: boolean;
  hidden?: boolean;
}) {
  if (hidden) return null;

  return (
    <div aria-label={label} className={styles.navigation} role="tablist">
      <button
        aria-selected={mode === 'compose'}
        onClick={() => onModeChange('compose')}
        role="tab"
        type="button"
      >
        <Pencil aria-hidden="true" /> Compose
      </button>
      <button
        aria-selected={mode === 'review'}
        disabled={reviewDisabled}
        onClick={() => {
          if (mode !== 'review') markInteraction('review', 'click');
          onModeChange('review');
        }}
        role="tab"
        type="button"
      >
        <CheckCircle2 aria-hidden="true" /> {reviewLabel}
      </button>
    </div>
  );
}
