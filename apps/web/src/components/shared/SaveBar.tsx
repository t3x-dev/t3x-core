'use client';

import type { ReactNode } from 'react';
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
  saving: boolean;
  /** Something has to be finished before anything can be saved. */
  blocked?: boolean;
  /** What stops the save, in place of who can see the changes. */
  children?: ReactNode;
}) {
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
        <strong>
          {changes ? `${changes} ${changes === 1 ? 'change' : 'changes'}` : 'Editing'}
        </strong>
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
