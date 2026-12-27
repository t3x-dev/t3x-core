import type { WorkspaceAuthoringCard } from '@t3x-dev/api-client';
import { ArrowRight, ChevronRight } from 'lucide-react';
import { memo, useState } from 'react';
import { ChangeRow, ChangeRows } from '@/components/changes/ChangeRow';
import { JsonBlock, JsonDetails } from '@/components/shared/JsonView';
import {
  type ChangeGroup,
  type ChangeKind,
  type ProposalChange,
  type ProposalChanges,
  proposalChanges,
} from '@/domain/workspaces/proposalChanges';
import styles from './ProposalChanges.module.css';

const kinds: ChangeKind[] = ['added', 'edited', 'removed'];
const pageSize = 8;
const preview = 3;

function countLabels(counts: ChangeGroup['counts']) {
  return kinds.filter((kind) => counts[kind]).map((kind) => counts[kind] + ' ' + kind);
}

function Counts({ changes }: { changes: ProposalChanges }) {
  return (
    <p className={styles.counts}>
      <strong>
        {changes.total} {changes.total === 1 ? 'change' : 'changes'}
      </strong>
      {countLabels(changes.counts).map((count) => (
        <span key={count}>{count}</span>
      ))}
    </p>
  );
}

function RawValues({ row }: { row: ProposalChange }) {
  return (
    <JsonDetails className={styles.exact} summary="Raw JSON">
      <JsonBlock className={styles.raw} value={{ before: row.before, after: row.after }} />
    </JsonDetails>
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
    <ChangeRow
      crumbs={row.crumbs}
      kind={row.kind}
      before={row.before}
      after={row.after}
      expanded={expanded}
      toggleLabel={row.crumbs.join(' › ') + ' · ' + row.kind + ' · Details'}
      onToggle={(event) => {
        setExpanded(!expanded);
        if (!expanded) revealDetails(event.currentTarget);
      }}
    >
      <p className={styles.path}>
        {row.beforePath !== undefined && (
          <>
            <code>{row.beforePath}</code>
            <ArrowRight aria-label="to" size={12} />
          </>
        )}
        <code>{row.path || 'Document'}</code>
      </p>
      <RawValues row={row} />
    </ChangeRow>
  );
}

function Fields({ rows }: { rows: ProposalChange[] }) {
  const [shown, setShown] = useState(pageSize);
  const remaining = rows.length - shown;
  return (
    <>
      <ChangeRows>
        {rows.slice(0, shown).map((row) => (
          <FieldRow row={row} key={row.key} />
        ))}
      </ChangeRows>
      {remaining > 0 && (
        <button type="button" className={styles.reveal} onClick={() => setShown(shown + pageSize)}>
          Show {Math.min(pageSize, remaining)} more · {remaining} left
        </button>
      )}
    </>
  );
}

function Group({
  group,
  expanded,
  onToggle,
}: {
  group: ChangeGroup;
  expanded: boolean;
  onToggle: () => void;
}) {
  const place = group.rows[0]!.crumbs.slice(0, -1).join(' › ') || 'Document';
  const counts = countLabels(group.counts).join(' · ');
  return (
    <section className={styles.group}>
      <h3>
        <button
          type="button"
          aria-label={place + ' · ' + counts}
          aria-expanded={expanded}
          onClick={(event) => {
            onToggle();
            if (!expanded) revealDetails(event.currentTarget);
          }}
        >
          <ChevronRight size={16} aria-hidden="true" />
          {place}
          <span>{counts}</span>
        </button>
      </h3>
      {expanded && <Fields rows={group.rows} />}
    </section>
  );
}

// A large proposal starts with a short reading list. Counts and the save always
// refer to the whole candidate, regardless of how much has been expanded.
export function ProposalList({ changes }: { changes: ProposalChanges }) {
  const { groups, rows, total } = changes;
  const overview = total > pageSize && groups.length > 1;
  const [open, setOpen] = useState(() => new Set<string>());
  const allOpen = open.size === groups.length;
  if (!total) return <p className={styles.empty}>No content changes.</p>;
  function toggle(key: string) {
    const next = new Set(open);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setOpen(next);
  }
  return (
    <div className={styles.list}>
      <div className={styles.overview}>
        <Counts changes={changes} />
        {overview && (
          <button
            type="button"
            onClick={() => setOpen(new Set(allOpen ? [] : groups.map((group) => group.key)))}
          >
            {allOpen ? 'Collapse all' : 'Expand all'}
          </button>
        )}
      </div>
      {overview ? (
        groups.map((group) => (
          <Group
            key={group.key}
            group={group}
            expanded={open.has(group.key)}
            onToggle={() => toggle(group.key)}
          />
        ))
      ) : (
        <Fields rows={rows} />
      )}
    </div>
  );
}

/** What the change does, in the same words as its Review, commit and History entry. */
export const ProposalHeadline = memo(function ProposalHeadline({
  cards,
}: {
  cards: WorkspaceAuthoringCard[];
}) {
  return proposalChanges(cards).headline;
});

/** The changes inside a chat card. A large one is summarized by category. */
export const ProposalSummary = memo(function ProposalSummary({
  cards,
}: {
  cards: WorkspaceAuthoringCard[];
}) {
  const { rows, categories, total } = proposalChanges(cards);
  const [all, setAll] = useState(false);
  if (!total) return <p className={styles.empty}>No content changes.</p>;
  if (total > pageSize) {
    const shown = all ? categories : categories.slice(0, 6);
    return (
      <>
        <ul className={styles.categories}>
          {shown.map(({ key, name, fields, cases }) => (
            <li key={key}>
              <span>
                {name}
                {cases > 0 && ` · ${cases} ${cases === 1 ? 'case' : 'cases'}`}
              </span>
              <span>
                {fields} {fields === 1 ? 'field' : 'fields'}
              </span>
            </li>
          ))}
        </ul>
        {categories.length > 6 && (
          <button type="button" className={styles.reveal} onClick={() => setAll(!all)}>
            {all ? 'Show fewer' : `Show ${categories.length - 6} more categories`}
          </button>
        )}
      </>
    );
  }
  return (
    <>
      <ChangeRows>
        {(all ? rows : rows.slice(0, preview)).map((row) => (
          <ChangeRow
            key={row.key}
            crumbs={row.crumbs}
            kind={row.kind}
            before={row.before}
            after={row.after}
          />
        ))}
      </ChangeRows>
      {total > preview && (
        <button type="button" className={styles.reveal} onClick={() => setAll(!all)}>
          {all
            ? 'Show fewer'
            : `Show ${total - preview} more ${total - preview === 1 ? 'change' : 'changes'}`}
        </button>
      )}
    </>
  );
});
