'use client';

import { FolderInput, Plus, Trash2, Undo2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { ChangeValue } from '@/components/changes/ChangeValue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  addField,
  deleteFile,
  isFileOrFolder,
  moveFile,
  readConfigFile,
  restoreFile,
} from '@/domain/workspaces/draftFiles';
import { indexDraft } from '@/domain/workspaces/draftNodes';
import type { DraftYOp, DraftYValue } from '@/domain/workspaces/draftStructure';
import { contentThatDoesNotFit } from '@/domain/workspaces/fileFit';
import styles from './EditValue.module.css';
import { OpenDraft, type OpenDraftProps, type OpenedDraft } from './OpenDraft';
import type { Unsaved } from './StateEditBar';
import inspection from './StateInspection.module.css';

export type PlaceAction = 'add' | 'move' | 'delete' | 'restore';

interface PlaceFileProps {
  action: PlaceAction;
  /** Where the draft keeps it. */
  address: string;
  name: string;
  /** Where the committed version keeps it, to put it back. */
  committed: { keys: string[]; value: unknown } | undefined;
  onDone: () => void;
  onUnsaved: (unsaved: Unsaved) => void;
}

const titles = { add: 'Add to', move: 'Move or rename', delete: 'Delete', restore: 'Put back' };

const buttons = {
  add: [Plus, 'Add field'],
  move: [FolderInput, 'Move or rename'],
  delete: [Trash2, 'Delete'],
  restore: [Undo2, 'Put it back'],
} as const;

export function PlaceButtons({
  places,
  disabled,
  onPlace,
}: {
  places: readonly PlaceAction[];
  disabled?: boolean;
  onPlace: (action: PlaceAction) => void;
}) {
  if (!places.length) return null;
  return (
    <div className={inspection.placeActions}>
      {places.map((action) => {
        const [Icon, label] = buttons[action];
        return (
          <button
            key={action}
            type="button"
            className={inspection.copyValue}
            disabled={disabled}
            onClick={() => onPlace(action)}
          >
            <Icon aria-hidden="true" /> {label}
          </button>
        );
      })}
    </div>
  );
}

/** Adds, moves, deletes or puts back one file, folder or field, in this person's draft. */
export function PlaceFile({ draft, ...props }: PlaceFileProps & { draft: OpenDraftProps }) {
  const { action, name, onUnsaved } = props;
  // Nothing is decided yet, so it cannot be part of a save.
  useEffect(() => {
    onUnsaved('open');
    return () => onUnsaved(null);
  }, [onUnsaved]);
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
  const [text, setText] = useState('');
  const read = useMemo(() => {
    if (!text.trim()) return { value: '' };
    const result = readConfigFile({ path: 'value.yaml', text });
    return 'reason' in result
      ? { reason: 'Put quotes around this text, or write it as YAML.' }
      : result;
  }, [text]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const target = typed ?? (action === 'add' ? '' : from);
  const unmoved = action === 'add' ? !target.trim() : action === 'move' && target.trim() === from;
  const plan = useMemo(() => {
    if (action === 'restore')
      return committed
        ? restoreFile(files.document, committed.keys, committed.value as DraftYValue)
        : null;
    if (action === 'add') {
      // The name that holds the whole project has no address of its own.
      if (!node && address.includes('/')) return null;
      return 'reason' in read
        ? read
        : addField(files.document, node?.keys ?? [], target, read.value);
    }
    if (!node) return null;
    return action === 'delete' ? deleteFile(files, node.keys) : moveFile(files, node.keys, target);
  }, [action, address, committed, files, node, target, read]);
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
        if ('operations' in plan && !unmoved && !saving && draft.settled)
          void save(plan.operations);
      }}
    >
      {action === 'add' ? (
        <>
          <Input
            aria-label="Name"
            aria-invalid={reason && !('reason' in read) ? true : undefined}
            autoFocus
            autoComplete="off"
            placeholder="Name"
            spellCheck={false}
            value={target}
            onChange={(event) => setTyped(event.target.value)}
          />
          <Input
            aria-label="Value"
            aria-invalid={'reason' in read ? true : undefined}
            autoComplete="off"
            placeholder="Value"
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </>
      ) : action === 'move' ? (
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
        <p role="alert">{reason || `Not in your draft yet. ${error}`}</p>
      ) : misfit ? (
        <p>This cannot be saved yet. {misfit}</p>
      ) : action === 'add' ? (
        <p>A / in the name makes a group.</p>
      ) : action === 'move' ? (
        <p>A / makes a {node && !isFileOrFolder(node.keys, node.value) ? 'group' : 'folder'}.</p>
      ) : null}
      <div className={styles.actions}>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={saving || !draft.settled || unmoved || !!reason}>
          {saving
            ? 'One moment…'
            : action === 'move'
              ? 'Move'
              : action === 'add'
                ? 'Add'
                : titles[action]}
        </Button>
      </div>
    </form>
  );
}
