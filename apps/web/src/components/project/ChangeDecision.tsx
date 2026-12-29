import { Check, X } from 'lucide-react';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { type PullRequestChange, refusal } from '@/domain/project/pullRequestChanges';
import {
  formatSlotValue,
  type MergeChoice,
  parseCustomValue,
} from '@/domain/project/pullRequestMergeReview';
import styles from './ChangeDecision.module.css';

/** Approve one change, keep what the target branch has, or write another value. */
export function ChangeDecision({
  change,
  targetBranch,
  disabled,
  onChoose,
}: {
  change: PullRequestChange;
  targetBranch: string;
  disabled?: boolean;
  onChoose: (choice: MergeChoice) => void;
}) {
  const { name, decision } = change;
  // The text field appears with the new choice, so it takes the focus once it is there.
  const focusOwn = useRef(false);
  const refuse = refusal(change, targetBranch);
  const answers = [
    { word: 'Approve', label: `Approve ${name}`, side: 'source', active: decision === 'approved' },
    { word: refuse, label: `${refuse}: ${name}`, side: 'target', active: decision === 'kept' },
  ] as const;
  const writeOwn = () => {
    if (decision === 'own') return;
    focusOwn.current = true;
    onChoose({ value: change.after ?? change.before ?? '' } as Exclude<MergeChoice, string>);
  };
  return (
    <fieldset className={styles.decision} aria-label={`Decide ${name}`} disabled={disabled}>
      {answers.map(({ word, label, side, active }) => (
        <button
          key={side}
          type="button"
          data-side={side}
          aria-label={label}
          aria-pressed={active}
          onClick={() => active || onChoose(side)}
        >
          {active &&
            (side === 'source' ? (
              <Check aria-hidden="true" size={14} />
            ) : (
              <X aria-hidden="true" size={14} />
            ))}
          {word}
        </button>
      ))}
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
  onChoose: (choice: MergeChoice) => void;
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
