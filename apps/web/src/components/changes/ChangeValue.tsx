import type { TransitionProtocolValue } from '@t3x-dev/api-client';
import type { ReactNode } from 'react';
import { StateValueReader } from '@/components/project/StateValueReader';
import { type ChangeKind, listChanges } from '@/domain/changes/changePresentation';
import { type ReviewSegment, reviewHighlight } from '@/domain/diff/reviewHighlight';
import { previewDraftValue } from '@/domain/workspaces/draftStructure';
import styles from './ChangeRow.module.css';

const signs = {
  added: ['+', 'Added'],
  edited: ['~', 'Edited'],
  removed: ['−', 'Removed'],
} as const;
const limit = 3;
const context = 72;

function Line({ kind, children }: { kind: ChangeKind; children: ReactNode }) {
  const [sign, name] = signs[kind];
  return (
    <div className={styles.line} data-kind={kind}>
      <span className={styles.sign} role="img" aria-label={name}>
        {sign}
      </span>
      <div>{children}</div>
    </div>
  );
}

/** Text that could be mistaken for a number, null or a boolean keeps its quotes. */
function plain(value: unknown) {
  if (typeof value !== 'string') return JSON.stringify(value);
  return !value.trim() || /^(null|false|true|-?\d+(\.\d+)?([eE][+-]?\d+)?)$/.test(value)
    ? JSON.stringify(value)
    : value;
}

const isObject = (value: unknown): value is object => !!value && typeof value === 'object';

function Value({ value, expanded }: { value: unknown; expanded: boolean }) {
  if (!isObject(value)) return <span className={styles.text}>{plain(value)}</span>;
  if (expanded) return <StateValueReader compact value={value as TransitionProtocolValue} />;
  const entries = Object.entries(value);
  if (!entries.length) return <span className={styles.text}>{plain(value)}</span>;
  const list = Array.isArray(value);
  return (
    <ul className={styles.items} data-list={list || undefined}>
      {entries.slice(0, limit).map(([key, item]) => (
        <li key={key}>
          {!list && <strong>{key}</strong>}
          <span>{isObject(item) ? previewDraftValue(item) : plain(item)}</span>
        </li>
      ))}
      {entries.length > limit && <li className={styles.quiet}>+ {entries.length - limit} more</li>}
    </ul>
  );
}

/** Keep the words around an edit. The rest of a long passage opens with the row. */
function around(text: string, first: boolean, last: boolean) {
  const keep = (first ? 0 : context) + (last ? 0 : context);
  if (text.length <= keep + 24) return text;
  const start = first ? '' : text.slice(0, context).replace(/\S*$/, '');
  const end = last ? '' : text.slice(-context).replace(/^\S*/, '');
  return start + '…' + end;
}

function Segments({ segments, expanded }: { segments: ReviewSegment[]; expanded: boolean }) {
  let offset = 0;
  return (
    <span className={styles.text} data-full>
      {segments.map(({ type, text }, index) => {
        offset += text.length;
        if (type === 'removed') return <del key={offset}>{text}</del>;
        if (type === 'added') return <ins key={offset}>{text}</ins>;
        return expanded ? text : around(text, index === 0, index === segments.length - 1);
      })}
    </span>
  );
}

function Edited({ before, after, expanded }: { before: string; after: string; expanded: boolean }) {
  const segments = reviewHighlight(before, after);
  const shared = segments?.reduce(
    (total, { type, text }) => total + (type === 'unchanged' ? text.trim().length : 0),
    0
  );
  // Marks help while most of the text is the same. A rewrite reads better whole.
  if (segments && shared && shared >= Math.min(before.length, after.length) * 0.6)
    return (
      <Line kind="edited">
        <Segments segments={segments} expanded={expanded} />
      </Line>
    );
  return <Replaced before={before} after={after} expanded={expanded} />;
}

function Replaced({
  before,
  after,
  expanded,
}: {
  before: unknown;
  after: unknown;
  expanded: boolean;
}) {
  const short = [before, after].every(
    (value) => !isObject(value) && plain(value).length <= 24 && !plain(value).includes('\n')
  );
  if (short)
    return (
      <Line kind="edited">
        <span className={styles.text} data-full>
          <del>{plain(before)}</del>
          <span> → </span>
          <ins>{plain(after)}</ins>
        </span>
      </Line>
    );
  return (
    <>
      <Line kind="removed">
        <Value value={before} expanded={expanded} />
      </Line>
      <Line kind="added">
        <Value value={after} expanded={expanded} />
      </Line>
    </>
  );
}

function EditedList({
  before,
  after,
  expanded,
}: {
  before: unknown[];
  after: unknown[];
  expanded: boolean;
}) {
  const { changes, unchanged, reordered } = listChanges(before, after);
  const shown = expanded ? changes : changes.slice(0, limit);
  const note = [
    changes.length > shown.length && `${changes.length - shown.length} more changed`,
    reordered && 'Order changed',
    changes.length > 0 &&
      unchanged > 0 &&
      `${unchanged} other ${unchanged === 1 ? 'item' : 'items'} unchanged`,
  ].filter(Boolean);
  return (
    <>
      {shown.map((change, index) =>
        change.kind === 'edited' ? (
          <Edited key="edited" before={change.before} after={change.after} expanded={expanded} />
        ) : (
          <Line
            // biome-ignore lint/suspicious/noArrayIndexKey: equal items have no other identity
            key={index}
            kind={change.kind}
          >
            <Value value={change.value} expanded={expanded} />
          </Line>
        )
      )}
      {!changes.length && (
        <Line kind="edited">
          <Value value={after} expanded={expanded} />
        </Line>
      )}
      {note.length > 0 && <p className={styles.note}>{note.join(' · ')}</p>}
    </>
  );
}

/** Undefined means absent. Every other value, including null and empty text, is shown. */
export function ChangeValue({
  kind,
  before,
  after,
  expanded = false,
  id,
}: {
  kind: ChangeKind;
  before?: unknown;
  after?: unknown;
  expanded?: boolean;
  id?: string;
}) {
  return (
    <div id={id} className={styles.value} data-expanded={expanded || undefined}>
      {kind !== 'edited' ? (
        <Line kind={kind}>
          <Value value={kind === 'added' ? after : before} expanded={expanded} />
        </Line>
      ) : Array.isArray(before) && Array.isArray(after) ? (
        <EditedList before={before} after={after} expanded={expanded} />
      ) : typeof before === 'string' &&
        typeof after === 'string' &&
        plain(before) === before &&
        plain(after) === after ? (
        <Edited before={before} after={after} expanded={expanded} />
      ) : (
        <Replaced before={before} after={after} expanded={expanded} />
      )}
    </div>
  );
}
