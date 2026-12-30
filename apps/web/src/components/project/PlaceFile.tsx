'use client';

import { useMemo, useState } from 'react';
import { ChangeValue } from '@/components/changes/ChangeValue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { deleteFile, moveFile, restoreFile } from '@/domain/workspaces/draftFiles';
import { indexDraft } from '@/domain/workspaces/draftNodes';
import type { DraftYOp, DraftYValue } from '@/domain/workspaces/draftStructure';
import { contentThatDoesNotFit } from '@/domain/workspaces/fileFit';
import styles from './EditValue.module.css';
import { OpenDraft, type OpenDraftProps, type OpenedDraft } from './OpenDraft';

export type PlaceAction = 'move' | 'delete' | 'restore';

interface PlaceFileProps {
  action: PlaceAction;
  /** Where the draft keeps it. */
  address: string;
  name: string;
  /** Where the committed version keeps it, to put it back. */
  committed: { keys: string[]; value: unknown } | undefined;
  onDone: () => void;
}

const titles = { move: 'Move or rename', delete: 'Delete', restore: 'Put back' };

/** Moves, deletes or puts back one file or folder, in this person's draft. */
export function PlaceFile({ draft, ...props }: PlaceFileProps & { draft: OpenDraftProps }) {
  const { action, name } = props;
  return (
    <section aria-label={`${titles[action]} ${name}`} className={styles.edit}>
      <h3>
        {titles[action]} {name}
      </h3>
      <OpenDraft {...draft}>{(opened) => <Place {...props} draft={opened} />}</OpenDraft>
    </section>
  );
}

function Place({
  action,
  address,
  name,
  committed,
  onDone,
  draft,
}: PlaceFileProps & { draft: OpenedDraft }) {
  const { files, schema } = draft;
  const node = useMemo(() => indexDraft(files).get(address), [files, address]);
  // Every path starts at the name that holds the project, so it is not part of the question.
  const inside = (keys: readonly string[]) =>
    (keys[0] === files.rootKey ? keys.slice(1) : keys).join('/');
  const from = inside(node?.keys ?? []);
  const [typed, setTyped] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const target = typed ?? from;
  const unmoved = action === 'move' && target.trim() === from;
  const plan = useMemo(() => {
    if (action === 'restore')
      return committed
        ? restoreFile(files.document, committed.keys, committed.value as DraftYValue)
        : null;
    if (!node) return null;
    return action === 'delete' ? deleteFile(files, node.keys) : moveFile(files, node.keys, target);
  }, [action, committed, files, node, target]);
  const next = plan && 'next' in plan ? plan.next : undefined;
  const misfit = useMemo(
    () => (next === undefined ? undefined : contentThatDoesNotFit(next, files, schema)),
    [next, files, schema]
  );
  if (!plan)
    return (
      <>
        <p>This is no longer in your draft.</p>
        <div className={styles.actions}>
          <Button size="sm" onClick={onDone}>
            Done
          </Button>
        </div>
      </>
    );
  const reason = !unmoved && 'reason' in plan ? plan.reason : '';
  const save = async (operations: readonly DraftYOp[]) => {
    setSaving(true);
    setError('');
    try {
      await draft.change(operations, `${titles[action]} ${name}`);
      onDone();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Try again.');
      setSaving(false);
    }
  };
  return (
    <form
      className={styles.place}
      onSubmit={(event) => {
        event.preventDefault();
        if ('operations' in plan && !unmoved && !saving) void save(plan.operations);
      }}
    >
      {action === 'move' ? (
        <Input
          aria-label={`New path of ${name}`}
          aria-invalid={reason ? true : undefined}
          autoFocus
          autoComplete="off"
          spellCheck={false}
          value={target}
          onChange={(event) => setTyped(event.target.value)}
        />
      ) : (
        <ChangeValue
          kind={action === 'delete' ? 'removed' : 'added'}
          {...(action === 'delete' ? { before: from } : { after: inside(committed?.keys ?? []) })}
        />
      )}
      {reason || error ? (
        <p role="alert">{reason || `Not saved yet. ${error}`}</p>
      ) : misfit ? (
        <p>This will stop the review. {misfit}</p>
      ) : action === 'move' ? (
        <p>
          A / makes a folder.
          {files.moves ? '' : ' In this project, the history starts again at the new path.'}
        </p>
      ) : null}
      <div className={styles.actions}>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={saving || unmoved || !!reason}>
          {saving ? 'Saving…' : action === 'move' ? 'Move' : titles[action]}
        </Button>
      </div>
    </form>
  );
}
