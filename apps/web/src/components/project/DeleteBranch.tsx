'use client';

import { GitBranch, Trash2 } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Button } from '@/components/ui/button';
import { type BranchToDelete, useDeleteBranch } from '@/hooks/projects/useDeleteBranch';
import styles from './PullRequestClose.module.css';

/**
 * The way to tidy up a branch, and back. It deletes at once when nothing gets lost by it, and asks
 * when the branch has commits of its own or when the page wants a question first.
 */
export function DeleteBranch({
  projectId,
  branch,
  deleted,
  askFirst = false,
  children,
  onChange,
}: {
  projectId: string;
  /** With the newest commit that this page knows. */
  branch: BranchToDelete;
  deleted: boolean;
  askFirst?: boolean;
  /** Why it can go now. */
  children: ReactNode;
  onChange: (deleted: boolean) => void;
}) {
  const { busy, error, remove, restore } = useDeleteBranch(projectId);
  const [asking, setAsking] = useState<'sure' | 'not_merged' | null>(null);
  const { name } = branch;
  const start = async (unmerged = false) => {
    const outcome = await remove(branch, unmerged);
    setAsking(outcome === 'not_merged' ? 'not_merged' : null);
    if (outcome === 'done') onChange(true);
  };

  if (asking && !deleted)
    return (
      <fieldset
        aria-label="Confirm delete"
        className={styles.close}
        data-asking
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          event.preventDefault();
          setAsking(null);
        }}
      >
        <p>
          <strong>Delete {name}?</strong>
          <span>
            {asking === 'not_merged'
              ? 'It has commits that are on no other branch. You can restore it right after.'
              : 'Its commits stay. You can restore it right after.'}
          </span>
        </p>
        <Button
          type="button"
          variant="destructive"
          disabled={busy}
          onClick={() => void start(asking === 'not_merged')}
        >
          {busy ? 'Deleting…' : 'Delete branch'}
        </Button>
        {/* It takes the place of the first button, so a double press never deletes. */}
        <Button
          type="button"
          variant="outline"
          className={styles.spot}
          autoFocus
          onClick={() => setAsking(null)}
        >
          Cancel
        </Button>
      </fieldset>
    );
  return (
    <section aria-label="Branch" className={styles.close}>
      {error ? (
        <p role="alert">{error}</p>
      ) : (
        <p aria-live="polite">{deleted ? `${name} is deleted.` : children}</p>
      )}
      <Button
        type="button"
        variant="outline"
        className={styles.spot}
        disabled={busy || (deleted && !branch.head)}
        onClick={() => {
          if (deleted)
            void restore(branch).then((outcome) => outcome === 'done' && onChange(false));
          else if (askFirst) setAsking('sure');
          else void start();
        }}
      >
        {deleted ? (
          <GitBranch aria-hidden="true" size={16} />
        ) : (
          <Trash2 aria-hidden="true" size={16} />
        )}
        {busy
          ? deleted
            ? 'Restoring…'
            : 'Deleting…'
          : deleted
            ? 'Restore branch'
            : 'Delete branch'}
      </Button>
    </section>
  );
}
