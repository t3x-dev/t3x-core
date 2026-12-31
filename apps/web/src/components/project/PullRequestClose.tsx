import { GitPullRequestArrow, GitPullRequestClosed } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import styles from './PullRequestClose.module.css';

/** The way out without a merge. It stands at the very end and always asks once more. */
export function PullRequestClose({
  source,
  target,
  busy,
  closing,
  unsaved,
  onClose,
}: {
  source: string;
  target: string;
  busy: boolean;
  closing: boolean;
  /** Answers on this page that are not stored yet. */
  unsaved: boolean;
  onClose: () => void;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking || closing)
    return (
      <section aria-label="Close without merging" className={styles.close}>
        <p>Not going ahead with these changes?</p>
        <Button
          type="button"
          variant="outline"
          className={styles.spot}
          disabled={busy || closing}
          onClick={() => setAsking(true)}
        >
          <GitPullRequestClosed aria-hidden="true" size={16} />
          {closing ? 'Closing…' : 'Close pull request'}
        </Button>
      </section>
    );
  return (
    <fieldset
      aria-label="Confirm close"
      className={styles.close}
      data-asking
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        setAsking(false);
      }}
    >
      <p>
        <strong>Close without merging?</strong>
        <span>
          {target} stays as it is, and the changes stay on {source}. You can reopen it later.
        </span>
        {unsaved && <span>Unsaved choices on this page will be lost.</span>}
      </p>
      <Button
        type="button"
        variant="destructive"
        disabled={busy}
        onClick={() => {
          setAsking(false);
          onClose();
        }}
      >
        Close pull request
      </Button>
      {/* It takes the place of the first button, so a double press never closes. */}
      <Button
        type="button"
        variant="outline"
        className={styles.spot}
        autoFocus
        onClick={() => setAsking(false)}
      >
        Cancel
      </Button>
    </fieldset>
  );
}

/** The way back, in the same place. */
export function PullRequestReopen({
  source,
  reopening,
  error,
  onReopen,
}: {
  source: string;
  reopening: boolean;
  error?: string;
  onReopen: () => void;
}) {
  return (
    <section aria-label="Reopen" className={styles.close}>
      {error ? <p role="alert">{error}</p> : <p>The changes are still on {source}.</p>}
      <Button
        type="button"
        variant="outline"
        className={styles.spot}
        disabled={reopening}
        onClick={onReopen}
      >
        <GitPullRequestArrow aria-hidden="true" size={16} />
        {reopening ? 'Reopening…' : 'Reopen pull request'}
      </Button>
    </section>
  );
}
