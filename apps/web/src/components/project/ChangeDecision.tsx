import { type RefObject, useEffect, useRef, useState } from 'react';
import type { PullRequestChange } from '@/domain/project/pullRequestChanges';
import {
  formatSlotValue,
  type MergeChoice,
  parseCustomValue,
} from '@/domain/project/pullRequestMergeReview';
import styles from './ChangeDecision.module.css';

/**
 * A pull request goes in as a whole, so a change without a conflict only has a tick for having been
 * looked at. A conflict needs one of the two values, or another one.
 */
export function ChangeDecision({
  change,
  targetBranch,
  disabled,
  onChoose,
}: {
  change: PullRequestChange;
  targetBranch: string;
  disabled?: boolean;
  /** Without a choice, the change is open again. */
  onChoose: (choice?: MergeChoice) => void;
}) {
  const { name, decision, conflict } = change;
  // The text field appears with the new choice, so it takes the focus once it is there.
  const focusOwn = useRef(false);
  const reviewed = decision === 'reviewed';
  const kept = decision === 'kept';
  const writeOwn = () => {
    if (decision === 'own') return;
    focusOwn.current = true;
    onChoose({ value: change.after ?? change.before ?? '' } as Exclude<MergeChoice, string>);
  };
  if (!conflict)
    return (
      <fieldset className={styles.decision} aria-label={`Review ${name}`} disabled={disabled}>
        <label className={styles.reviewed} data-checked={reviewed || undefined}>
          <input
            type="checkbox"
            aria-label={`Reviewed: ${name}`}
            checked={reviewed}
            onChange={({ target }) => onChoose(target.checked ? 'source' : undefined)}
          />
          Reviewed
        </label>
      </fieldset>
    );
  return (
    <fieldset className={styles.decision} aria-label={`Resolve ${name}`} disabled={disabled}>
      <button
        type="button"
        data-side="source"
        aria-label={`Use change: ${name}`}
        aria-pressed={reviewed}
        onClick={() => reviewed || onChoose('source')}
      >
        Use change
      </button>
      <button
        type="button"
        aria-label={`Keep ${targetBranch}: ${name}`}
        aria-pressed={kept}
        onClick={() => kept || onChoose('target')}
      >
        Keep {targetBranch}
      </button>
      {change.field !== undefined && (
        <button
          type="button"
          className={styles.own}
          aria-label={`Write my own value for ${name}`}
          aria-pressed={decision === 'own'}
          onClick={writeOwn}
        >
          Write my own
        </button>
      )}
      {decision === 'own' && <OwnValue change={change} focus={focusOwn} onChoose={onChoose} />}
    </fieldset>
  );
}

function OwnValue({
  change,
  focus,
  onChoose,
}: {
  change: PullRequestChange;
  focus: RefObject<boolean>;
  onChoose: (choice?: MergeChoice) => void;
}) {
  const [text, setText] = useState(() => formatSlotValue(change.after));
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (focus.current) field.current?.focus();
    focus.current = false;
  }, [focus]);
  const read = (typed: string) =>
    parseCustomValue(typed, { base: change.base, target: change.before, source: change.proposed });
  // Loading saved choices can replace the value from outside. Spaces in typed JSON are kept.
  const current = JSON.stringify(read(text)) === JSON.stringify(change.after);
  return (
    <textarea
      ref={field}
      data-own-value=""
      aria-label={`My own value for ${change.name}`}
      rows={2}
      value={current ? text : formatSlotValue(change.after)}
      onChange={({ target }) => {
        setText(target.value);
        onChoose({ value: read(target.value) } as Exclude<MergeChoice, string>);
      }}
    />
  );
}
