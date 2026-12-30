'use client';

import { GitMerge } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { shortHash } from '@/domain/format/formatters';
import styles from './ProjectReviewsDetail.module.css';

type Action = 'merge' | 'close';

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
  closing: boolean;
  merging: boolean;
  localOnly: boolean;
  error: string | null;
  onRefresh: () => void;
  onVerifyError: (message: string) => void;
  verify?: () => Promise<void>;
  onClose: () => void;
  onMerge: () => void;
  recheck?: ReactNode;
  /** Opens the first conflict. It takes the place of a merge that is not possible yet. */
  onConflict?: () => void;
  /** Another button is the next step, so the merge is not the main one. */
  quiet: boolean;
  children: ReactNode;
};

/** Confirmation occupies the existing action area. A repeated click cancels. */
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
  closing,
  merging,
  localOnly,
  error,
  onRefresh,
  onVerifyError,
  verify,
  onClose,
  onMerge,
  recheck,
  onConflict,
  quiet,
  children,
}: Props) {
  const [pending, setPending] = useState<Action | null>(null);
  const [verifying, setVerifying] = useState(false);

  const attempt = useRef(0);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const problem = error;
  useEffect(
    () => () => {
      attempt.current++;
    },
    []
  );
  // Editing a choice or starting a check invalidates the open confirmation.
  useEffect(() => {
    if (!pending || (!busy && (pending !== 'merge' || mergeAllowed))) return;
    attempt.current++;
    setVerifying(false);
    setPending(null);
  }, [busy, mergeAllowed, pending]);
  const cancel = () => {
    attempt.current++;
    setVerifying(false);
    setPending(null);
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  };
  const begin = async (action: Action, button: HTMLButtonElement) => {
    if (busy || pending) return;
    const token = ++attempt.current;
    trigger.current = button;
    setPending(action);
    requestAnimationFrame(() => cancelButton.current?.focus({ preventScroll: true }));
    if (action !== 'merge' || !verify) return;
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
  const confirmation = (action: Action) =>
    pending === action ? (
      <fieldset
        className={styles.confirmation}
        data-action={action}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !busy) {
            event.preventDefault();
            cancel();
          }
        }}
        aria-label={action === 'merge' ? 'Confirm merge' : 'Confirm close'}
      >
        <button
          type="button"
          ref={cancelButton}
          className={styles.secondaryAction}
          disabled={busy}
          onClick={cancel}
        >
          Cancel
        </button>
        <button
          type="button"
          className={action === 'merge' ? styles.mergeButton : styles.closeButton}
          disabled={busy || verifying || (action === 'merge' && !mergeAllowed)}
          onClick={() => {
            if (action === 'merge') onMerge();
            else onClose();
            setPending(null);
          }}
        >
          {action === 'merge' ? 'Confirm merge' : 'Confirm close'}
        </button>
      </fieldset>
    ) : null;
  return (
    <>
      <div className={styles.footerSummary} aria-live="polite">
        {pending === 'merge' ? (
          <>
            <strong>
              Merge #{number} into {target}?
            </strong>{' '}
            {unreviewed > 0 && (
              <span>
                Includes {unreviewed} {unreviewed === 1 ? 'change' : 'changes'} not reviewed yet.
              </span>
            )}
            <span className={styles.versionPair}>
              {source} <code title={sourceId}>{shortHash(sourceId)}</code> → {target}{' '}
              <code title={targetId}>{shortHash(targetId)}</code>
            </span>
            <small>
              {verifying ? 'Checking both branch heads and the latest results…' : checkSummary}
            </small>
          </>
        ) : pending === 'close' ? (
          <>
            <strong>Close without merging?</strong> PR #{number} will move to Closed. This will not
            change <b>{target}</b>.
            {localOnly && <small>Unsaved choices on this page will be lost.</small>}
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
      <div className={styles.footerActions} data-confirming={pending !== null}>
        <div className={styles.actionSlot}>
          <button
            className={styles.quietAction}
            type="button"
            aria-hidden={pending ? true : undefined}
            disabled={busy || !!pending}
            onClick={(event) => void begin('close', event.currentTarget)}
          >
            {closing ? 'Closing…' : 'Close PR'}
          </button>
          {confirmation('close')}
        </div>
        {recheck && (
          <div aria-hidden={pending ? true : undefined} className={styles.recheckSlot}>
            {recheck}
          </div>
        )}
        {onConflict ? (
          <button
            type="button"
            className={styles.mergeButton}
            disabled={busy || !!pending}
            onClick={onConflict}
          >
            Resolve conflicts
          </button>
        ) : (
          <div className={styles.actionSlot}>
            <button
              aria-hidden={pending ? true : undefined}
              aria-label="Merge PR"
              type="button"
              className={quiet ? styles.secondaryAction : styles.mergeButton}
              disabled={busy || !mergeAllowed || Boolean(pending || problem)}
              onClick={(event) => void begin('merge', event.currentTarget)}
            >
              <GitMerge aria-hidden="true" />
              {merging ? 'Merging…' : <span>Merge into {target}</span>}
            </button>
            {confirmation('merge')}
          </div>
        )}
      </div>
    </>
  );
}
