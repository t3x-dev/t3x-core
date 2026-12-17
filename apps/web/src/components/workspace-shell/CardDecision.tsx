import { ArrowLeft } from 'lucide-react';
import {
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  useId,
  useLayoutEffect,
  useRef,
} from 'react';
import styles from './CardDecision.module.css';

interface Choice {
  label: string;
  run: () => void;
  disabled?: boolean;
}

interface CardDecisionProps {
  title: string;
  description: ReactNode;
  back: Choice;
  confirm?: Choice;
  discard?: Choice;
  focusBack?: boolean;
}

export function preventRepeatedActivation(event: KeyboardEvent) {
  if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault();
}

// The first button occupies the original action's bottom-right hit area.
// Tab moves from the safe return action to the explicitly named decision.
export function CardDecision({
  title,
  description,
  back,
  confirm,
  discard,
  focusBack = true,
}: CardDecisionProps) {
  const summary = useId();
  const cancel = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (focusBack) cancel.current?.focus({ preventScroll: true });
  }, [focusBack]);

  function choice(item: Choice, kind: 'confirm' | 'discard') {
    return (
      <button
        type="button"
        className={styles[kind]}
        disabled={item.disabled}
        aria-describedby={summary}
        onClick={(event) => {
          if (event.detail <= 1 && !item.disabled) item.run();
        }}
      >
        {item.label}
      </button>
    );
  }

  return (
    <fieldset
      className={styles.decision}
      aria-label={title}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          back.run();
        } else preventRepeatedActivation(event);
      }}
    >
      <div id={summary} className={styles.summary}>
        <strong>{title}</strong>
        <span>{description}</span>
      </div>
      <div className={styles.buttons}>
        <button
          type="button"
          className={styles.back}
          ref={cancel}
          aria-describedby={summary}
          onClick={back.run}
        >
          <ArrowLeft size={15} aria-hidden="true" />
          {back.label}
        </button>
        {confirm && choice(confirm, 'confirm')}
        {discard && choice(discard, 'discard')}
      </div>
    </fieldset>
  );
}

export function DecisionStart({
  label,
  onStart,
  ref,
}: {
  label: string;
  onStart: () => void;
  ref?: Ref<HTMLButtonElement>;
}) {
  return (
    <button
      type="button"
      ref={ref}
      className={styles.start}
      onKeyDown={preventRepeatedActivation}
      onClick={onStart}
    >
      {label}
    </button>
  );
}
