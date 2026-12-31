'use client';

import { type ReactNode, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import styles from './SaveBar.module.css';

/** The end of Edit mode, the same on every page: everything changed so far becomes one commit. */
export function SaveBar({
  changes,
  title,
  suggestedTitle,
  onTitleChange,
  onSave,
  onLeave,
  onDiscard,
  discardAsks,
  saving,
  blocked,
  children,
}: {
  /** How many changes wait. Nothing can be saved without one. */
  changes: number;
  title: string;
  /** The title that is used when the person writes none. */
  suggestedTitle: string;
  onTitleChange: (title: string) => void;
  onSave: () => void;
  /** Leaves Edit mode. The changes stay in the person's draft. */
  onLeave: () => void;
  /** Takes the changes back for good, after one more question. */
  onDiscard?: () => void;
  /** The page asks that question itself. */
  discardAsks?: boolean;
  saving: boolean;
  /** Something has to be finished before anything can be saved. */
  blocked?: boolean;
  /** What stops the save, in place of who can see the changes. */
  children?: ReactNode;
}) {
  const [asking, setAsking] = useState(false);
  const count = `${changes} ${changes === 1 ? 'change' : 'changes'}`;
  if (asking && changes && onDiscard)
    return (
      <section aria-label="Discard changes" className={styles.bar}>
        <div className={styles.state}>
          <strong>Discard {count}?</strong>
          <span>This cannot be undone.</span>
        </div>
        <div className={styles.actions}>
          <Button type="button" variant="ghost" autoFocus onClick={() => setAsking(false)}>
            Keep editing
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={() => {
              setAsking(false);
              onDiscard();
            }}
          >
            Discard
          </Button>
        </div>
      </section>
    );
  return (
    <form
      aria-label="Save changes"
      className={styles.bar}
      onSubmit={(event) => {
        event.preventDefault();
        if (changes && !saving && !blocked) onSave();
      }}
    >
      <div className={styles.state}>
        <strong>{changes ? count : 'Editing'}</strong>
        {children ?? (
          <span>
            {changes
              ? `Only you see ${changes === 1 ? 'it' : 'them'} until you save.`
              : 'Pick anything to change it.'}
          </span>
        )}
      </div>
      {changes ? (
        <Input
          aria-label="Title of this save"
          autoComplete="off"
          className={styles.title}
          disabled={saving}
          maxLength={120}
          placeholder={suggestedTitle}
          value={title}
          onChange={(event) => onTitleChange(event.target.value)}
        />
      ) : null}
      <div className={styles.actions}>
        {changes && onDiscard ? (
          <Button
            type="button"
            variant="ghost"
            disabled={saving}
            onClick={discardAsks ? onDiscard : () => setAsking(true)}
          >
            Discard
          </Button>
        ) : null}
        <Button type="button" variant="ghost" disabled={saving} onClick={onLeave}>
          {changes ? 'Save later' : 'Close'}
        </Button>
        {changes ? (
          <Button type="submit" disabled={saving || blocked}>
            {saving ? 'Saving…' : 'Save'}
          </Button>
        ) : null}
      </div>
    </form>
  );
}
