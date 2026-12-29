import type { ChangeDecision } from '@/domain/project/pullRequestChanges';
import styles from './ChangeDecisionButtons.module.css';

/** The same two answers for every change in a pull request. */
export function ChangeDecisionButtons({
  name,
  refuse,
  decision,
  disabled,
  onDecide,
}: {
  /** The change these buttons decide, read out with each of them. */
  name: string;
  refuse: string;
  decision?: ChangeDecision;
  disabled?: boolean;
  onDecide: (side: 'source' | 'target') => void;
}) {
  return (
    <fieldset className={styles.buttons} aria-label={`Decide ${name}`} disabled={disabled}>
      <button
        type="button"
        aria-label={`Approve ${name}`}
        aria-pressed={decision === 'approved'}
        onClick={() => onDecide('source')}
      >
        Approve
      </button>
      <button
        type="button"
        aria-label={`${refuse}: ${name}`}
        aria-pressed={decision === 'kept'}
        onClick={() => onDecide('target')}
      >
        {refuse}
      </button>
    </fieldset>
  );
}
