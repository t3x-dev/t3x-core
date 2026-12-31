'use client';

import { GitMerge } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { shortHash } from '@/domain/format/formatters';
import { MergeDirection } from './MergeDirection';
import styles from './ProjectReviewsDetail.module.css';

type Props = {
  number: number;
  source: string;
  target: string;
  sourceId: string;
  targetId: string;
  checkSummary: string;
  /** Changes that go in without an answer from anyone. */
  unreviewed: number;
  mergeAllowed: boolean;
  busy: boolean;
  merging: boolean;
  localOnly: boolean;
  error: string | null;
  onRefresh: () => void;
  onVerifyError: (message: string) => void;
  verify?: () => Promise<void>;
  onMerge: () => void;
  /** What comes before the merge. It takes the place of a merge that is not possible yet. */
  before?: {
    label: string;
    name?: string;
    icon?: ReactNode;
    disabled?: boolean;
    onPress: () => void;
  };
  /** Says at a glance if the next step waits for a person, is ready or cannot go on. */
  tone: 'wait' | 'ready' | 'stop' | 'busy';
  children: ReactNode;
};

/**
 * Which branch goes into which, where that stands, and one button that moves it on.
 * The question before a merge takes the same place. A repeated click cancels.
 */
export function PullRequestFinishActions({
  number,
  source,
  target,
  sourceId,
  targetId,
  checkSummary,
  unreviewed,
  mergeAllowed,
  busy,
  merging,
  localOnly,
  error,
  onRefresh,
  onVerifyError,
  verify,
  onMerge,
  before,
  tone,
  children,
}: Props) {
  const [pending, setPending] = useState(false);
  const [width, setWidth] = useState<number>();
  const [verifying, setVerifying] = useState(false);

  const attempt = useRef(0);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const problem = error;
  useEffect(
    () => () => {
      attempt.current++;
    },
    []
  );
  // Editing a choice or starting a check invalidates the open confirmation.
  useEffect(() => {
    if (!pending || (!busy && mergeAllowed)) return;
    attempt.current++;
    setVerifying(false);
    setPending(false);
  }, [busy, mergeAllowed, pending]);
  const cancel = () => {
    attempt.current++;
    setVerifying(false);
    setPending(false);
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  };
  const begin = async () => {
    if (busy || pending) return;
    const token = ++attempt.current;
    setWidth(trigger.current?.getBoundingClientRect().width);
    setPending(true);
    requestAnimationFrame(() => cancelButton.current?.focus({ preventScroll: true }));
    if (!verify) return;
    setVerifying(true);
    try {
      await verify();
    } catch (error) {
      if (attempt.current !== token) return;
      onVerifyError(
        error instanceof Error
          ? error.message
          : 'Could not confirm the current versions. Refresh this PR.'
      );
      cancel();
    } finally {
      if (attempt.current === token) setVerifying(false);
    }
  };
  return (
    <section aria-label="Next step" className={styles.nextStep} data-tone={tone}>
      <MergeDirection source={source} target={target} />
      <div className={styles.footerSummary} aria-live="polite">
        {pending ? (
          <>
            <strong>
              Merge #{number} into {target}?
            </strong>{' '}
            <span>
              Only {target} changes. {source} stays as it is.
            </span>
            {unreviewed > 0 && (
              <span>
                Includes {unreviewed} {unreviewed === 1 ? 'change' : 'changes'} not reviewed yet.
              </span>
            )}
            <small>
              <span>
                <code title={sourceId}>{shortHash(sourceId)}</code> →{' '}
                <code title={targetId}>{shortHash(targetId)}</code>
              </span>
              {verifying ? 'Checking both branch heads and the latest results…' : checkSummary}
            </small>
          </>
        ) : problem ? (
          <>
            <span role="alert" className={styles.commandError}>
              {problem}
            </span>
            {!localOnly && (
              <button
                type="button"
                disabled={busy}
                className={styles.textButton}
                onClick={onRefresh}
              >
                Refresh PR
              </button>
            )}
          </>
        ) : (
          children
        )}
      </div>
      <div className={styles.footerActions}>
        {pending ? (
          <fieldset
            className={styles.confirmation}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && !busy) {
                event.preventDefault();
                cancel();
              }
            }}
            aria-label="Confirm merge"
          >
            <button
              type="button"
              className={styles.mergeButton}
              disabled={busy || verifying || !mergeAllowed}
              onClick={() => {
                onMerge();
                setPending(false);
              }}
            >
              Confirm merge
            </button>
            {/* Cancel takes the place of the first button, and all of it, so a double press never merges. */}
            <button
              type="button"
              ref={cancelButton}
              className={styles.secondaryAction}
              style={{ minWidth: width }}
              disabled={busy}
              onClick={cancel}
            >
              Cancel
            </button>
          </fieldset>
        ) : before ? (
          <button
            type="button"
            aria-label={before.name}
            className={styles.mergeButton}
            disabled={busy || before.disabled}
            onClick={before.onPress}
          >
            {before.icon}
            {before.label}
          </button>
        ) : (
          <button
            ref={trigger}
            aria-label="Merge PR"
            type="button"
            className={styles.mergeButton}
            disabled={busy || !mergeAllowed || Boolean(problem)}
            onClick={() => void begin()}
          >
            <GitMerge aria-hidden="true" />
            {merging ? 'Merging…' : 'Merge'}
          </button>
        )}
      </div>
    </section>
  );
}
