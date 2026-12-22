import type { TransitionProtocolValue, WorkspaceAuthoringCard } from '@t3x-dev/api-client';
import { ArrowRight, ChevronDown, ChevronRight, Minus, PenLine, Plus } from 'lucide-react';
import { memo, useState } from 'react';
import { StateValueReader } from '@/components/project/StateValueReader';
import { type ReviewSegment, reviewHighlight } from '@/domain/diff/reviewHighlight';
import { previewDraftValue } from '@/domain/workspaces/draftStructure';
import {
  type ChangeGroup,
  type ChangeKind,
  type ProposalChange,
  type ProposalChanges,
  proposalChanges,
} from '@/domain/workspaces/proposalChanges';
import styles from './ProposalChanges.module.css';

const marks = { added: Plus, edited: PenLine, removed: Minus };
const kinds = Object.keys(marks) as ChangeKind[];
const pageSize = 8;

function Mark({ kind }: { kind: ChangeKind }) {
  const Icon = marks[kind];
  return (
    <span data-kind={kind} className={styles.mark}>
      <Icon size={13} aria-hidden="true" />
    </span>
  );
}

function Counts({ changes }: { changes: ProposalChanges }) {
  return (
    <div className={styles.counts}>
      <strong>
        {changes.total} {changes.total === 1 ? 'change' : 'changes'}
      </strong>
      {kinds.map(
        (kind) =>
          changes.counts[kind] > 0 && (
            <span key={kind}>
              <Mark kind={kind} />
              {changes.counts[kind]} {kind}
            </span>
          )
      )}
    </div>
  );
}

function brief(value: TransitionProtocolValue) {
  if (typeof value !== 'string') return JSON.stringify(value);
  // A string changing to a number, null or a boolean must not look unchanged.
  return !value.trim() || /^(null|false|true|-?\d+(\.\d+)?([eE][+-]?\d+)?)$/.test(value)
    ? JSON.stringify(value)
    : value;
}

function groupLabel(group: ChangeGroup) {
  const counts = kinds
    .filter((kind) => group.counts[kind])
    .map((kind) => group.counts[kind] + ' ' + kind);
  return [group.title, group.path || (!group.title && 'Document'), ...counts]
    .filter(Boolean)
    .join(' · ');
}

function GroupName({ group }: { group: ChangeGroup }) {
  const { path, title } = group;
  const split = path.lastIndexOf('/') + 1;
  return (
    <>
      <span className={styles.groupName}>
        {title ? (
          <>
            <strong>{title}</strong> {path && <span>{path}</span>}
          </>
        ) : (
          <>
            {split > 0 && <span>{path.slice(0, split)}</span>}
            <strong>{path.slice(split) || 'Document'}</strong>
          </>
        )}
      </span>
      <span className={styles.groupCounts}>
        {kinds.map(
          (kind) =>
            group.counts[kind] > 0 && (
              <span key={kind}>
                <Mark kind={kind} />
                {group.counts[kind]}
              </span>
            )
        )}
      </span>
    </>
  );
}

function ChangeValue({
  value,
  expanded,
  changes,
  side,
}: {
  value: TransitionProtocolValue;
  expanded: boolean;
  changes?: ReviewSegment[];
  side: 'removed' | 'added';
}) {
  if (changes) {
    let offset = 0;
    return (
      <span className={styles.text}>
        {changes.map(({ type, text }) => {
          offset += text.length;
          if (type === 'unchanged') return text;
          return type === side ? <mark key={offset}>{text}</mark> : null;
        })}
      </span>
    );
  }
  if (expanded && value && typeof value === 'object')
    return <StateValueReader compact value={value} />;
  if (value && typeof value === 'object') {
    const items = Object.entries(value);
    if (items.length) {
      const list = Array.isArray(value);
      return (
        <ul className={styles.items} data-list={list}>
          {items.slice(0, 3).map(([key, item]) => (
            <li key={key}>
              {!list && <strong>{key}</strong>}
              <span>
                {item && typeof item === 'object' ? previewDraftValue(item) : brief(item)}
              </span>
            </li>
          ))}
          {items.length > 3 && <li className={styles.more}>+ {items.length - 3} more</li>}
        </ul>
      );
    }
  }
  return <span className={styles.text}>{brief(value)}</span>;
}

function short(value: TransitionProtocolValue) {
  return (
    (value === null || typeof value !== 'object') &&
    brief(value).length <= 16 &&
    !brief(value).includes('\n')
  );
}

function Values({ row, expanded }: { row: ProposalChange; expanded: boolean }) {
  const { before, after } = row;
  const paired = before !== undefined && after !== undefined;
  const inline = paired && short(before) && short(after);
  const changes =
    !inline &&
    typeof before === 'string' &&
    typeof after === 'string' &&
    before === brief(before) &&
    after === brief(after)
      ? reviewHighlight(before, after)
      : undefined;
  return (
    <div
      className={styles.values}
      data-paired={paired}
      data-inline={inline}
      data-expanded={expanded}
    >
      {before !== undefined && (
        <div className={styles.before}>
          <span className="sr-only">Before</span>
          {paired && !inline && <Minus size={14} aria-hidden="true" />}
          <ChangeValue side="removed" changes={changes} value={before} expanded={expanded} />
        </div>
      )}
      {inline && <ArrowRight size={15} aria-label="to" />}
      {after !== undefined && (
        <div className={styles.after}>
          <span className="sr-only">After</span>
          {paired && !inline && <Plus size={14} aria-hidden="true" />}
          <ChangeValue side="added" changes={changes} value={after} expanded={expanded} />
        </div>
      )}
    </div>
  );
}

function RawValues({ row }: { row: ProposalChange }) {
  const [open, setOpen] = useState(false);
  return (
    <details className={styles.exact} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Raw JSON</summary>
      {open && (
        <pre className={styles.raw}>
          {JSON.stringify({ before: row.before, after: row.after }, null, 2)}
        </pre>
      )}
    </details>
  );
}

// The last row may sit immediately above the fixed action bar. Reveal the
// result of an explicit expansion without moving focus or scrolling on mount.
function revealDetails(button: HTMLButtonElement) {
  // Let the reader's ResizeObserver restore its previous anchor first.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      if (button.isConnected && button.getAttribute('aria-expanded') === 'true') {
        button.closest('li, section')?.scrollIntoView?.({ block: 'nearest' });
      }
    })
  );
}

function FieldRow({ row }: { row: ProposalChange }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <li className={styles.row}>
      <button
        type="button"
        className={styles.field}
        aria-expanded={expanded}
        aria-label={row.name + ' · ' + row.kind + ' · Details'}
        onClick={(event) => {
          setExpanded(!expanded);
          if (!expanded) revealDetails(event.currentTarget);
        }}
      >
        <Mark kind={row.kind} />
        <span>{row.name}</span>
        <ChevronDown aria-hidden="true" size={15} />
      </button>
      <Values row={row} expanded={expanded} />
      {expanded && <RawValues row={row} />}
      {expanded && (
        <div className={styles.path}>
          {row.beforePath !== undefined && (
            <>
              <code>{row.beforePath}</code>
              <ArrowRight aria-label="to" size={13} />
            </>
          )}
          <code>{row.path || 'Document'}</code>
        </div>
      )}
    </li>
  );
}

function Fields({ rows }: { rows: ProposalChange[] }) {
  const [shown, setShown] = useState(pageSize);
  const remaining = rows.length - shown;
  return (
    <>
      <ul className={styles.fields}>
        {rows.slice(0, shown).map((row) => (
          <FieldRow row={row} key={row.key} />
        ))}
      </ul>
      {remaining > 0 && (
        <button type="button" className={styles.reveal} onClick={() => setShown(shown + pageSize)}>
          Show {Math.min(pageSize, remaining)} more · {remaining} left
        </button>
      )}
    </>
  );
}

// A large proposal starts with a short reading list. Counts and the save always
// refer to the whole candidate, regardless of how much has been expanded.
export function ProposalList({ changes }: { changes: ProposalChanges }) {
  const { groups, total } = changes;
  const overview = total > pageSize && groups.length > 1;
  const [open, setOpen] = useState(() => new Set(overview ? [] : groups.map((group) => group.key)));
  const allOpen = open.size === groups.length;
  if (!total) return <p className={styles.empty}>No content changes.</p>;
  function toggle(key: string) {
    const next = new Set(open);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setOpen(next);
  }
  return (
    <>
      <div className={styles.overview}>
        <Counts changes={changes} />
        {groups.length > 1 && (
          <button
            type="button"
            onClick={() => setOpen(new Set(allOpen ? [] : groups.map((group) => group.key)))}
          >
            {allOpen ? 'Collapse all' : 'Expand all'}
          </button>
        )}
      </div>
      {groups.map((group) => {
        const expanded = open.has(group.key);
        return (
          <section key={group.key} className={styles.group} data-overview={overview}>
            <h3>
              <button
                type="button"
                className={styles.groupTitle}
                aria-label={groupLabel(group)}
                aria-expanded={expanded}
                onClick={(event) => {
                  toggle(group.key);
                  if (!expanded) revealDetails(event.currentTarget);
                }}
              >
                <ChevronRight size={15} aria-hidden="true" />
                <GroupName group={group} />
              </button>
            </h3>
            {expanded && <Fields rows={group.rows} />}
          </section>
        );
      })}
    </>
  );
}

export const ProposalSummary = memo(function ProposalSummary({
  cards,
}: {
  cards: WorkspaceAuthoringCard[];
}) {
  const changes = proposalChanges(cards);
  if (!changes.total) return <p>No content changes.</p>;
  const { summary: rows, categories } = changes;
  function scope({ key, name, fields, cases }: (typeof categories)[number]) {
    return (
      <li className={styles.category} key={key}>
        <span>
          {name}
          {cases > 0 && (
            <small>
              {' '}
              · {cases} {cases === 1 ? 'case' : 'cases'}
            </small>
          )}
        </span>
        <span>
          {fields} {fields === 1 ? 'field' : 'fields'}
        </span>
      </li>
    );
  }
  return (
    <div className={styles.summary}>
      <Counts changes={changes} />
      <ul>
        {rows.map((row) => (
          <li key={row.key} className={styles.row}>
            <div className={styles.field}>
              <Mark kind={row.kind} />
              <span>{row.label || row.name}</span>
            </div>
            <Values row={row} expanded={false} />
          </li>
        ))}
        {!rows.length && categories.slice(0, 6).map(scope)}
      </ul>
      {categories.length > 6 && (
        <details className={styles.exact}>
          <summary>Show {categories.length - 6} more categories</summary>
          <ul>{categories.slice(6).map(scope)}</ul>
        </details>
      )}
    </div>
  );
});
