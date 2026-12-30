import type { TransitionProtocolValue } from '@t3x-dev/api-client';
import type { ReactNode } from 'react';
import { StateValueReader } from '@/components/project/StateValueReader';
import { type ChangeKind, listChanges } from '@/domain/changes/changePresentation';
import { type ReviewSegment, reviewHighlight } from '@/domain/diff/reviewHighlight';
import { SIDE_BY_SIDE } from '@/domain/format/valueText';
import { previewDraftValue } from '@/domain/workspaces/draftStructure';
import styles from './ChangeRow.module.css';

const signs = {
  added: ['+', 'Added'],
  edited: ['~', 'Updated'],
  moved: ['~', 'Moved'],
  renamed: ['~', 'Renamed'],
  removed: ['−', 'Removed'],
} as const;
const limit = 3;
const context = 72;

function Line({
  kind,
  inline,
  children,
}: {
  kind: ChangeKind;
  inline?: boolean;
  children: ReactNode;
}) {
  const [sign, name] = signs[kind];
  return (
    <div className={styles.signed} data-kind={kind} data-inline={inline || undefined}>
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

/** The words of one side. Those that differ from the other side are marked. */
function Marked({
  type: own,
  segments,
  expanded,
}: {
  type: 'removed' | 'added';
  segments: ReviewSegment[];
  expanded: boolean;
}) {
  const parts = segments.filter(({ type }) => type === own || type === 'unchanged');
  let offset = 0;
  return (
    <span className={styles.text} data-full>
      {parts.map(({ type, text }, index) => {
        offset += text.length;
        if (type !== 'unchanged') return <mark key={offset}>{text}</mark>;
        // A side without marks has no edit to stay near, so it keeps its start and its end.
        const edited = parts.length > 1;
        return expanded
          ? text
          : around(text, edited && index === 0, edited && index === parts.length - 1);
      })}
    </span>
  );
}

const isShort = (value: unknown) =>
  !isObject(value) && !/[\r\n]/.test(plain(value)) && plain(value).length <= SIDE_BY_SIDE;

/**
 * An update is one change: the wave, the value before, an arrow, the value after.
 * Short values share a line. Longer ones stack, with the arrow in front of the new value.
 */
function Update({
  word,
  inline,
  before,
  after,
}: {
  /** What changed when it is not the value: the place or the name. */
  word?: string;
  inline: boolean;
  before: ReactNode;
  after: ReactNode;
}) {
  const [sign, name] = signs.edited;
  return (
    <div className={styles.update} data-kind="edited" data-inline={inline || undefined}>
      <span
        className={styles.sign}
        role="img"
        aria-label={word ? undefined : name}
        aria-hidden={!!word}
      >
        {sign}
      </span>
      {word && <span className={styles.word}>{word}</span>}
      <div className={styles.side} data-side="before">
        {before}
      </div>
      <div className={styles.now}>
        <span className={styles.sign} role="img" aria-label="to">
          →
        </span>
        <div className={styles.side} data-side="after">
          {after}
        </div>
      </div>
    </div>
  );
}

function Edited({ before, after, expanded }: { before: string; after: string; expanded: boolean }) {
  const segments = reviewHighlight(before, after);
  const shared = segments?.reduce(
    (total, { type, text }) => total + (type === 'unchanged' ? text.trim().length : 0),
    0
  );
  // Marks help while most of the text is the same. A rewrite reads better without them.
  if (segments && shared && shared >= Math.min(before.length, after.length) * 0.6)
    return (
      <Update
        inline={isShort(before) && isShort(after)}
        before={<Marked type="removed" segments={segments} expanded={expanded} />}
        after={<Marked type="added" segments={segments} expanded={expanded} />}
      />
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
  return (
    <Update
      inline={isShort(before) && isShort(after)}
      before={<Value value={before} expanded={expanded} />}
      after={<Value value={after} expanded={expanded} />}
    />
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
            inline={isShort(change.value)}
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
  rule,
  expanded = false,
  id,
  input,
}: {
  kind: ChangeKind;
  before?: unknown;
  after?: unknown;
  /** The two sides are rules of a schema. A rule keeps its outline while it changes. */
  rule?: boolean;
  /** The box a person writes the new value in, on the side of the new value. */
  input?: ReactNode;
  expanded?: boolean;
  id?: string;
}) {
  return (
    <div
      id={id}
      className={styles.value}
      data-expanded={expanded || undefined}
      data-rule={rule || undefined}
    >
      {input ? (
        kind === 'edited' ? (
          <Update
            inline={isShort(before)}
            before={<Value value={before} expanded={expanded} />}
            after={input}
          />
        ) : (
          <Line kind={kind} inline>
            {input}
          </Line>
        )
      ) : kind === 'moved' || kind === 'renamed' ? (
        <Update
          word={signs[kind][1]}
          inline={isShort(before) && isShort(after)}
          before={<span className={styles.text}>{String(before)}</span>}
          after={<span className={styles.text}>{String(after)}</span>}
        />
      ) : kind !== 'edited' ? (
        <Line kind={kind} inline={isShort(kind === 'added' ? after : before)}>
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
