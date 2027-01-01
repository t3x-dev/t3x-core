'use client';

import Link from 'next/link';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { ChangeValue } from '@/components/changes/ChangeValue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Textarea } from '@/components/ui/textarea';
import { moveChange } from '@/domain/changes/moves';
import { composeValuesEqual } from '@/domain/workspaces/composeObjectChanges';
import { valueEdits } from '@/domain/workspaces/draftFiles';
import { type DraftNode, indexDraft } from '@/domain/workspaces/draftNodes';
import type { DraftYValue } from '@/domain/workspaces/draftStructure';
import { valueThatDoesNotFit } from '@/domain/workspaces/fileFit';
import {
  changedFields,
  editsAsText,
  readValue,
  singleFields,
  typedValue,
  valueAsText,
} from '@/domain/workspaces/valueEditing';
import styles from './EditValue.module.css';
import { OpenDraft, type OpenDraftProps, type OpenedDraft } from './OpenDraft';
import type { Unsaved } from './StateEditBar';

const IDLE = 800;
const same = (left: unknown, right: unknown) => composeValuesEqual(left as never, right as never);

interface EditValueProps {
  /** The address of the row in State. */
  address: string;
  name: string;
  committed: unknown;
  /** Where it goes, when the draft also moves it. */
  moved?: { from: string; to: string };
  /** The person went on to something else. The last change is saved first. */
  leaving: boolean;
  /** The last change could not be saved, so the person has to see it. */
  onStay: () => void;
  /** The value is left and everything typed is in the draft. */
  onDone: () => void;
  onUnsaved: (unsaved: Unsaved) => void;
  /** What else can be done here. Blocked while something typed is not in the draft. */
  tools?: (blocked: boolean) => ReactNode;
}

/** Edits one value of State where it is shown. Every change goes into this person's draft. */
export function EditValue({ draft, ...props }: EditValueProps & { draft: OpenDraftProps }) {
  const { name, address, leaving, onDone } = props;
  const [open, setOpen] = useState(false);
  // Before a value is open there is nothing to save.
  useEffect(() => {
    if (leaving && !open) onDone();
  }, [leaving, open, onDone]);
  return (
    <section aria-label={`Edit ${name}`} className={styles.edit} hidden={leaving}>
      <h3>{name}</h3>
      <OpenDraft {...draft}>
        {(opened) => {
          const node = indexDraft(opened.files).get(address);
          return node ? (
            <Editor {...props} draft={opened} node={node} onOpen={setOpen} />
          ) : (
            <p>This was removed or moved in your draft.</p>
          );
        }}
      </OpenDraft>
    </section>
  );
}

function Editor({
  name,
  committed,
  moved,
  leaving,
  onStay,
  onDone,
  onUnsaved,
  tools,
  draft,
  node,
  onOpen,
}: EditValueProps & {
  draft: OpenedDraft;
  node: DraftNode;
  onOpen: (open: boolean) => void;
}) {
  useEffect(() => {
    onOpen(true);
    return () => onOpen(false);
  }, [onOpen]);
  const saved = node.value;
  const [first, setFirst] = useState(saved);
  const [value, setValue] = useState(saved);
  const [text, setText] = useState(() => valueAsText(name, saved));
  const [asText, setAsText] = useState(false);
  const [reason, setReason] = useState('');
  /** What the draft held when this person's last change was made. */
  const [base, setBase] = useState({ value: saved, revision: draft.revision });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const dirty = !same(value, base.value);
  const settled = !saving && draft.settled && draft.revision >= base.revision;
  const elsewhere = settled && !same(saved, base.value);
  const conflict = elsewhere && (dirty || !!reason);
  const ready = dirty && settled && !elsewhere && !error && !reason;

  const take = () => {
    setFirst(saved);
    setValue(saved);
    setText(valueAsText(name, saved));
    setBase({ value: saved, revision: draft.revision });
    setReason('');
    setError('');
  };
  // It changed somewhere else. Without own edits, just show it.
  useEffect(() => {
    if (elsewhere && !conflict) take();
  });

  const save = async () => {
    setSaving(true);
    try {
      const revision = await draft.change(valueEdits(node.path, base.value, value), `Edit ${name}`);
      setBase({ value, revision });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Try again.');
    } finally {
      setSaving(false);
    }
  };
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => void save(), leaving ? 0 : IDLE);
    return () => clearTimeout(timer);
  }, [value, ready, leaving]);
  useEffect(() => {
    if (!leaving || saving) return;
    if (reason || conflict || error) onStay();
    else if (!dirty) onDone();
  }, [leaving, saving, dirty, reason, conflict, error, onStay, onDone]);

  // A section shows its fields. A file, and what holds no single value, stay text.
  const fields = asText ? [] : singleFields(name, first);
  const writeField = (key: string, next: string) => {
    setError('');
    setValue((current) => {
      const group = { ...(current as Record<string, DraftYValue>) };
      group[key] = typedValue((first as Record<string, DraftYValue>)[key]!, next);
      return group;
    });
  };
  const write = (next: string) => {
    setText(next);
    setError('');
    const read = readValue(name, first, next);
    if ('reason' in read) return setReason(read.reason);
    setReason('');
    setValue(read.value);
  };
  const misfit = useMemo(
    () => valueThatDoesNotFit(node.keys, value, draft.files, draft.schema),
    [node.keys, value, draft.files, draft.schema]
  );
  const problem = conflict
    ? 'This changed in your draft from somewhere else while you were typing.'
    : error
      ? `Your last change is not in your draft yet. ${error}`
      : reason && `Not in your draft yet. ${reason}`;
  const unsaved: Unsaved = problem ? 'open' : dirty || saving ? 'saving' : null;
  useEffect(() => {
    onUnsaved(unsaved);
    return () => onUnsaved(null);
  }, [unsaved, onUnsaved]);
  const box = {
    'aria-label': `New value of ${name}`,
    'aria-invalid': problem || misfit.stops ? true : undefined,
    value: text,
    onChange: (event: { target: { value: string } }) => write(event.target.value),
    // The save starts before the next click can take the card away.
    onBlur: () => {
      if (ready) void save();
    },
  };
  const shown = fields.length
    ? changedFields(committed, value)
    : { before: committed, after: value };
  const whole = editsAsText(first);
  const long = typeof first === 'string' && (first.length > 60 || first.includes('\n'));

  return (
    <>
      {fields.length ? (
        fields.map((key, index) => (
          <Field
            key={key}
            name={key}
            first={(first as Record<string, DraftYValue>)[key]!}
            value={(value as Record<string, DraftYValue>)[key]!}
            focus={index === 0}
            onChange={(next) => writeField(key, next)}
            onBlur={box.onBlur}
          />
        ))
      ) : typeof first === 'boolean' ? (
        <SegmentedControl
          ariaLabel={`New value of ${name}`}
          items={[
            { value: 'true', label: 'true' },
            { value: 'false', label: 'false' },
          ]}
          value={text}
          onValueChange={write}
        />
      ) : whole || long ? (
        <Textarea
          {...box}
          autoFocus
          className={whole ? styles.text : undefined}
          rows={whole ? 14 : 5}
          spellCheck={!whole}
        />
      ) : (
        <Input {...box} autoFocus autoComplete="off" />
      )}
      {problem ? (
        <p role="alert">{problem}</p>
      ) : (
        <output>
          {dirty || saving
            ? 'Adding to your draft…'
            : same(value, committed) && !moved
              ? 'Not changed'
              : null}
        </output>
      )}
      {misfit.stops && !problem ? <p>This cannot be saved yet. {misfit.stops}</p> : null}
      {misfit.warns && !misfit.stops && !problem ? (
        <p>Warning: {misfit.warns} You can still save it.</p>
      ) : null}
      {!reason && (moved || !same(value, committed)) ? (
        <DraftChange
          before={shown.before}
          after={shown.after}
          moved={moved}
          added={committed === undefined}
        />
      ) : null}
      <div className={styles.actions}>
        {fields.length && !dirty && !problem ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setText(valueAsText(name, value));
              setFirst(value);
              setAsText(true);
            }}
          >
            Edit as text
          </Button>
        ) : null}
        {error && !conflict ? (
          <Button size="sm" variant="outline" onClick={() => setError('')}>
            Try again
          </Button>
        ) : null}
        {problem ? (
          <Button size="sm" variant="outline" onClick={take}>
            {conflict ? 'Show the latest' : 'Undo it'}
          </Button>
        ) : dirty || saving || same(value, committed) || committed === undefined ? null : (
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              fields.length
                ? setValue(committed as DraftYValue)
                : write(valueAsText(name, committed as DraftYValue))
            }
          >
            Put the committed value back
          </Button>
        )}
      </div>
      {tools?.(unsaved !== null)}
    </>
  );
}

/** One value of a section, in the same boxes as a value on its own. */
function Field({
  name,
  first,
  value,
  focus,
  onChange,
  onBlur,
}: {
  name: string;
  first: DraftYValue;
  value: DraftYValue;
  focus: boolean;
  onChange: (text: string) => void;
  onBlur: () => void;
}) {
  // A number keeps what is typed, such as the point in 6.1, until it is a number again.
  const [typed, setTyped] = useState<{ text: string; value: DraftYValue }>();
  const text = typed && same(typed.value, value) ? typed.text : value === null ? '' : String(value);
  const box = {
    autoFocus: focus,
    value: text,
    onBlur,
    onChange: (event: { target: { value: string } }) => {
      setTyped({ text: event.target.value, value: typedValue(first, event.target.value) });
      onChange(event.target.value);
    },
  };
  const long = typeof first === 'string' && (first.length > 40 || first.includes('\n'));
  return typeof first === 'boolean' ? (
    <div className={styles.field}>
      <span>{name}</span>
      <SegmentedControl
        ariaLabel={name}
        items={[
          { value: 'true', label: 'true' },
          { value: 'false', label: 'false' },
        ]}
        value={text}
        onValueChange={onChange}
      />
    </div>
  ) : (
    <label className={styles.field}>
      <span>{name}</span>
      {long ? <Textarea {...box} rows={3} /> : <Input {...box} autoComplete="off" />}
    </label>
  );
}

/** What waits in the draft at one place, next to what everyone sees. */
export function DraftChange({
  before,
  after,
  moved,
  added,
  reviewHref,
}: {
  before: unknown;
  after?: unknown;
  moved?: { from: string; to: string };
  added?: boolean;
  reviewHref?: string;
}) {
  return (
    <section aria-label="In your draft" className={styles.change}>
      <header>
        <h4>In your draft</h4>
        {reviewHref ? <Link href={reviewHref}>Review</Link> : null}
      </header>
      {moved ? <ChangeValue {...moveChange(moved)} /> : null}
      {moved && composeValuesEqual(before as never, after as never) ? null : (
        <ChangeValue
          kind={added ? 'added' : after === undefined ? 'removed' : 'edited'}
          {...(added ? {} : { before })}
          after={after}
        />
      )}
    </section>
  );
}
