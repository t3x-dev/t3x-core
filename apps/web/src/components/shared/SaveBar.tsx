'use client';

import { GitBranch } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatUserFacingError } from '@/domain/format/errors';
import { getBranchNameError, normalizeBranchName } from '@/domain/project/branchName';
import styles from './SaveBar.module.css';

/** The end of Edit mode, the same on every page: everything changed so far becomes one commit. */
export function SaveBar({
  branch,
  branches = [],
  onNewBranch,
  requestHref,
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
  /** Where the commit will go. */
  branch: string;
  branches?: string[];
  /** Makes a branch and goes on editing there. Only offered before the first change. */
  onNewBranch?: (name: string) => Promise<void>;
  /**
   * Set where this branch takes changes only through a pull request: where to open one. Editing then
   * starts with a new branch.
   */
  requestHref?: string;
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
  const [naming, setNaming] = useState(false);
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
  const branchFirst = requestHref !== undefined;
  if ((naming || branchFirst) && !changes && onNewBranch)
    return (
      <NewBranch
        from={branch}
        first={branchFirst}
        branches={branches}
        onCreate={onNewBranch}
        onCreated={() => setNaming(false)}
        onBack={branchFirst ? onLeave : () => setNaming(false)}
      />
    );
  return (
    <form
      aria-label="Save changes"
      className={styles.bar}
      onSubmit={(event) => {
        event.preventDefault();
        if (changes && !saving && !blocked && !branchFirst) onSave();
      }}
    >
      <div className={styles.state}>
        <strong>
          {changes ? count : 'Editing'} on {branch}
        </strong>
        {children ?? (
          <span>
            {branchFirst
              ? `${branch} takes changes through a pull request.`
              : changes
                ? `Only you see ${changes === 1 ? 'it' : 'them'} until you save.`
                : 'Pick anything to change it.'}
          </span>
        )}
      </div>
      {changes && !branchFirst ? (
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
        {!changes && onNewBranch ? (
          <Button type="button" variant="outline" disabled={saving} onClick={() => setNaming(true)}>
            <GitBranch size={16} aria-hidden="true" />
            New branch
          </Button>
        ) : null}
        <Button type="button" variant="ghost" disabled={saving} onClick={onLeave}>
          {changes ? 'Save later' : 'Close'}
        </Button>
        {changes && branchFirst && !blocked ? (
          <Button asChild>
            <Link href={requestHref}>Open a pull request</Link>
          </Button>
        ) : changes ? (
          <Button type="submit" disabled={saving || blocked}>
            {branchFirst ? 'Open a pull request' : saving ? 'Saving…' : 'Save'}
          </Button>
        ) : null}
      </div>
    </form>
  );
}

/** The first free name, as GitHub fills it in. */
function freeName(branches: readonly string[]) {
  let next = 1;
  while (branches.includes(`patch-${next}`)) next += 1;
  return `patch-${next}`;
}

function NewBranch({
  from,
  first,
  branches,
  onCreate,
  onCreated,
  onBack,
}: {
  from: string;
  /** Nothing can be committed to the branch itself, so a name is already there. */
  first: boolean;
  branches: string[];
  onCreate: (name: string) => Promise<void>;
  onCreated: () => void;
  onBack: () => void;
}) {
  const [typed, setTyped] = useState(() => (first ? freeName(branches) : ''));
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string>();
  const name = normalizeBranchName(typed);
  const problem = getBranchNameError(name, branches) ?? error;
  return (
    <form
      aria-label="New branch"
      className={styles.bar}
      onSubmit={(event) => {
        event.preventDefault();
        if (!name || problem || creating) return;
        setCreating(true);
        onCreate(name)
          .then(onCreated)
          .catch((cause) => setError(formatUserFacingError(cause, 'The branch was not created.')))
          .finally(() => setCreating(false));
      }}
    >
      <div className={styles.state}>
        <strong>New branch from {from}</strong>
        {problem ? (
          <p role="alert">{problem}</p>
        ) : (
          <span>
            {first
              ? `${from} takes changes through a pull request. Edit on a branch, then open one.`
              : `Your changes go there. ${from} stays as it is.`}
          </span>
        )}
      </div>
      <Input
        aria-label="Name of the new branch"
        autoFocus
        autoCapitalize="none"
        autoComplete="off"
        spellCheck={false}
        className={styles.title}
        disabled={creating}
        maxLength={120}
        placeholder="new-prices"
        value={typed}
        onChange={(event) => {
          setTyped(event.target.value);
          setError(undefined);
        }}
      />
      <div className={styles.actions}>
        <Button type="button" variant="ghost" disabled={creating} onClick={onBack}>
          Back
        </Button>
        <Button type="submit" disabled={creating || !name || !!problem}>
          {creating ? 'Creating…' : 'Create branch'}
        </Button>
      </div>
    </form>
  );
}
