'use client';

import { dump } from 'js-yaml';
import { useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Textarea } from '@/components/ui/textarea';
import { displayName } from '@/domain/changes/changePresentation';
import { composeValuesEqual } from '@/domain/workspaces/composeObjectChanges';
import { fileEdits, fileValue, findFile, readConfigFile } from '@/domain/workspaces/draftFiles';
import type { DraftYValue } from '@/domain/workspaces/draftStructure';
import { fileFields, typedValue, withField } from '@/domain/workspaces/fileFields';
import { filesThatDoNotFit } from '@/domain/workspaces/fileFit';
import styles from './AddFiles.module.css';
import { OpenDraft, type OpenDraftProps, type OpenedDraft } from './OpenDraft';

const IDLE = 800;
/** A longer file opens as text. */
const FIELD_LIMIT = 100;
const same = (left: unknown, right: unknown) => composeValuesEqual(left as never, right as never);
const asText = (path: string, value: DraftYValue) =>
  /\.json$/i.test(path)
    ? `${JSON.stringify(value, null, 2)}\n`
    : dump(value, { lineWidth: -1, noRefs: true });

/** One file, open to type in. Every change goes into this person's draft by itself. */
export function EditFile({
  path,
  onClose,
  onChanged,
  ...draft
}: OpenDraftProps & {
  path: string;
  onClose: () => void;
  /** The list of drafts is out of date after this. */
  onChanged?: () => void;
}) {
  const [leaving, setLeaving] = useState(false);
  const [open, setOpen] = useState(false);
  return (
    <Dialog open onOpenChange={(next) => !next && (open ? setLeaving(true) : onClose())}>
      <DialogContent className={`${styles.dialog} sm:max-w-[640px]`}>
        <DialogHeader>
          <DialogTitle className={styles.path}>{path}</DialogTitle>
          <DialogDescription>
            What you type is saved in your draft. Everyone else sees it after you commit.
          </DialogDescription>
        </DialogHeader>
        <OpenDraft {...draft}>
          {(opened) => {
            const keys = findFile(opened.files.document, path, opened.files.rootKey);
            const value = keys && fileValue(opened.files.document, keys);
            return keys && value !== undefined ? (
              <Editor
                draft={opened}
                keys={keys}
                saved={value}
                leaving={leaving}
                onOpen={setOpen}
                onStay={() => setLeaving(false)}
                onChanged={onChanged}
                onClose={onClose}
              />
            ) : (
              <p className={styles.message}>This file is deleted or moved in your draft.</p>
            );
          }}
        </OpenDraft>
      </DialogContent>
    </Dialog>
  );
}

function Editor({
  draft,
  keys: found,
  saved,
  leaving,
  onOpen,
  onStay,
  onChanged,
  onClose,
}: {
  draft: OpenedDraft;
  keys: string[];
  /** What the draft holds now. */
  saved: DraftYValue;
  leaving: boolean;
  onOpen: (open: boolean) => void;
  onStay: () => void;
  onChanged?: () => void;
  onClose: () => void;
}) {
  const [keys] = useState(found);
  const path = keys.join('/');
  const [value, setValue] = useState(saved);
  const [text, setText] = useState(() => asText(path, saved));
  const [reason, setReason] = useState('');
  /** What the draft held when this person's last change was made. */
  const [base, setBase] = useState({ value: saved, revision: draft.revision });
  const [saving, setSaving] = useState(false);
  const [kept, setKept] = useState(false);
  const [error, setError] = useState('');
  const [copy, setCopy] = useState(0);
  const [mode, setMode] = useState<'fields' | 'text'>(() =>
    fileFields(saved).length > FIELD_LIMIT ? 'text' : 'fields'
  );
  const id = useId();
  const dirty = !same(value, base.value);
  const settled = !saving && draft.revision >= base.revision;
  const elsewhere = settled && !same(saved, base.value);

  const conflict = elsewhere && (dirty || !!reason);

  useEffect(() => {
    onOpen(true);
    return () => onOpen(false);
  }, [onOpen]);

  const take = () => {
    setValue(saved);
    setText(asText(path, saved));
    setBase({ value: saved, revision: draft.revision });
    setReason('');
    setError('');
    setCopy((current) => current + 1);
  };

  // Another person or an agent changed the same file. Without own edits, just show it.
  useEffect(() => {
    if (elsewhere && !dirty && !reason) take();
  });

  const save = async () => {
    setSaving(true);
    try {
      const revision = await draft.change(
        fileEdits(keys, base.value, value),
        `Edit ${keys.at(-1)}`
      );
      setBase({ value, revision });
      setKept(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Try again.');
      onStay();
    } finally {
      setSaving(false);
    }
  };

  const blocked = elsewhere || !!error || !!reason;
  // biome-ignore lint/correctness/useExhaustiveDependencies: every edit starts the wait again
  useEffect(() => {
    if (!dirty || !settled || blocked) return;
    const timer = setTimeout(() => void save(), leaving ? 0 : IDLE);
    return () => clearTimeout(timer);
  }, [value, dirty, settled, blocked, leaving]);
  useEffect(() => {
    if (!leaving || saving) return;
    if (reason || conflict || error) onStay();
    else if (!dirty) {
      if (kept) onChanged?.();
      onClose();
    }
  }, [leaving, saving, dirty, reason, conflict, error, kept, onStay, onChanged, onClose]);

  const edit = (next: DraftYValue) => {
    setValue(next);
    setText(asText(path, next));
    setReason('');
    setError('');
  };
  const write = (next: string) => {
    setText(next);
    setError('');
    const read = readConfigFile({ path, text: next });
    if ('reason' in read) return setReason(read.reason);
    setReason('');
    setValue(read.value);
  };
  const misfit = filesThatDoNotFit([{ path, value }], draft.files, draft.schema, true).get(path);
  const problem = conflict
    ? 'This file changed in your draft from somewhere else while you were typing.'
    : error
      ? `Your last change is not saved yet. ${error}`
      : reason && `Not saved yet. ${reason}`;
  const group = value !== null && typeof value === 'object' && !Array.isArray(value);

  return (
    <div className={styles.editor}>
      <SegmentedControl
        ariaLabel="Show as"
        value={mode}
        onValueChange={(next) => {
          if (!reason) setMode(next);
        }}
        items={[
          { value: 'fields', label: 'Fields' },
          { value: 'text', label: 'Text' },
        ]}
      />
      {mode === 'text' ? (
        <Textarea
          aria-label="Text of the file"
          className={styles.text}
          spellCheck={false}
          value={text}
          onChange={(event) => write(event.target.value)}
        />
      ) : (
        <div className={styles.fields} key={copy}>
          {fileFields(value).map((field) => (
            <Field
              key={field.keys.join('\n')}
              id={`${id}-${field.keys.join('-')}`}
              {...field}
              onChange={(next) => edit(withField(value, field.keys, next))}
            />
          ))}
          {group ? (
            <div>
              <label htmlFor={`${id}-new`}>Add a field</label>
              <Input
                id={`${id}-new`}
                autoComplete="off"
                placeholder="Name, then press Enter"
                onKeyDown={(event) => {
                  const name = event.currentTarget.value.trim();
                  if (event.key !== 'Enter' || !name || Object.hasOwn(value, name)) return;
                  event.preventDefault();
                  event.currentTarget.value = '';
                  edit(withField(value, [name], ''));
                }}
              />
            </div>
          ) : null}
        </div>
      )}
      <div className={styles.kept}>
        {problem ? (
          <p role="alert" className={styles.message}>
            {problem}
          </p>
        ) : (
          <output className={styles.message}>
            {saving || dirty ? 'Saving…' : kept ? 'Saved in your draft' : null}
            {misfit ? <span>This will stop the review. {misfit}</span> : null}
          </output>
        )}
        {problem ? (
          <Button size="sm" variant="outline" onClick={take}>
            {conflict ? 'Show the latest' : 'Undo it'}
          </Button>
        ) : null}
        {error && !conflict ? (
          <Button size="sm" onClick={() => setError('')}>
            Try again
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function Field({
  id,
  keys,
  value,
  onChange,
}: {
  id: string;
  keys: string[];
  value: DraftYValue;
  onChange: (value: DraftYValue) => void;
}) {
  // The kind of value that was there first, also while a person is halfway through a number.
  const [first] = useState(value);
  const empty = value !== null && typeof value === 'object';
  const name = keys
    .map((key) => (/^\d+$/.test(key) ? `${Number(key) + 1}` : displayName(key)))
    .join(' / ');
  return (
    <div>
      <label htmlFor={id}>{name || 'Value'}</label>
      <Input
        id={id}
        autoComplete="off"
        disabled={empty}
        defaultValue={empty ? 'Empty' : value === null ? '' : String(value)}
        onChange={(event) => onChange(typedValue(first, event.target.value))}
      />
    </div>
  );
}
