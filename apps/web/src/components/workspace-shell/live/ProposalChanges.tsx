import type { WorkspaceAuthoringCard } from '@t3x-dev/api-client';
import { ArrowRight, ChevronRight } from 'lucide-react';
import { memo, type ReactNode, useState } from 'react';
import { ChangeRow, ChangeRows } from '@/components/changes/ChangeRow';
import { type ChangeStage, stageLabel } from '@/components/changes/ChangeStatus';
import { ChangeTally } from '@/components/changes/ChangeTally';
import { ChangeValue } from '@/components/changes/ChangeValue';
import { JsonBlock, JsonDetails } from '@/components/shared/JsonView';
import { changeKinds, changeWords } from '@/domain/changes/changePresentation';
import { changeValues, placeOf } from '@/domain/format/valueText';
import {
  type ChangeGroup,
  type ProposalChange,
  type ProposalChanges,
  proposalChanges,
} from '@/domain/workspaces/proposalChanges';
import styles from './ProposalChanges.module.css';

const pageSize = 8;
const preview = 3;
const parts = 5;

function countLabels(counts: ChangeGroup['counts']) {
  return changeKinds
    .filter((kind) => counts[kind])
    .map((kind) => counts[kind] + ' ' + changeWords[kind]);
}

export function Counts({ total, parts }: { total: number; parts: string[] }) {
  return (
    <p className={styles.counts}>
      <strong>
        {total} {total === 1 ? 'change' : 'changes'}
      </strong>
      {parts.map((part) => (
        <span key={part}>{part}</span>
      ))}
    </p>
  );
}

/** Marks the rows of a list that holds changes at more than one stage. */
interface RowStage {
  stage?: ChangeStage;
  link?: (row: ProposalChange) => ReactNode;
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

export function FieldRow({
  row,
  stage,
  select,
  link,
}: Omit<RowStage, 'link'> & { row: ProposalChange; select?: ReactNode; link?: ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <ChangeRow
      crumbs={row.crumbs}
      kind={row.kind}
      before={row.before}
      after={row.after}
      stage={stage}
      select={select}
      link={link}
      expanded={expanded}
      toggleLabel={row.crumbs.join(' › ') + ' · ' + changeWords[row.kind] + ' · Details'}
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

function Fields({ rows, stage, link }: RowStage & { rows: ProposalChange[] }) {
  const [shown, setShown] = useState(pageSize);
  const remaining = rows.length - shown;
  return (
    <>
      <ChangeRows>
        {rows.slice(0, shown).map((row) => (
          <FieldRow row={row} key={row.key} stage={stage} link={link?.(row)} />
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
  stage,
  link,
}: RowStage & {
  group: ChangeGroup;
  expanded: boolean;
  onToggle: () => void;
}) {
  const place = group.rows[0]!.crumbs.slice(0, -1).join(' › ') || 'Document';
  const counts = [...countLabels(group.counts), ...(stage ? [stageLabel(stage)] : [])].join(' · ');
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
      {expanded && <Fields rows={group.rows} stage={stage} link={link} />}
    </section>
  );
}

// A large proposal starts with a short reading list. Counts and the save always
// refer to the whole candidate, regardless of how much has been expanded.
export function ProposalList({
  changes,
  stage,
  link,
  counts,
  children,
}: RowStage & {
  changes: ProposalChanges;
  /** Totals for the whole list, when it starts with rows of another stage. */
  counts?: ReactNode;
  children?: ReactNode;
}) {
  const { groups, rows, total } = changes;
  const overview = total > pageSize && groups.length > 1;
  const [open, setOpen] = useState(() => new Set<string>());
  const allOpen = open.size === groups.length;
  if (!total && !children) return <p className={styles.empty}>No content changes.</p>;
  function toggle(key: string) {
    const next = new Set(open);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setOpen(next);
  }
  return (
    <div className={styles.list}>
      <div className={styles.overview}>
        {counts ?? <Counts total={total} parts={countLabels(changes.counts)} />}
        {overview && (
          <button
            type="button"
            onClick={() => setOpen(new Set(allOpen ? [] : groups.map((group) => group.key)))}
          >
            {allOpen ? 'Collapse all' : 'Expand all'}
          </button>
        )}
      </div>
      {children}
      {overview ? (
        groups.map((group) => (
          <Group
            key={group.key}
            group={group}
            expanded={open.has(group.key)}
            onToggle={() => toggle(group.key)}
            stage={stage}
            link={link}
          />
        ))
      ) : (
        <Fields rows={rows} stage={stage} link={link} />
      )}
    </div>
  );
}

/** The same name that its Review and History entry show. */
export const ProposalHeadline = memo(function ProposalHeadline({
  cards,
}: {
  cards: WorkspaceAuthoringCard[];
}) {
  return proposalChanges(cards).name;
});

/** The size of the change, then its real values. A large change is summarized by place. */
export function ChangeBrief({
  rows,
  onMore,
  children,
}: {
  rows: ProposalChange[];
  /** Opens the full list somewhere else. Without it, the rest opens here. */
  onMore?: () => void;
  /** More about the whole change, beside its counts. */
  children?: ReactNode;
}) {
  const [all, setAll] = useState(false);
  const total = rows.length;
  if (!total) return <p className={styles.empty}>No content changes.</p>;
  // The same places that name the change, so the list and the title agree.
  const places = new Map<string, ProposalChange[]>();
  for (const row of rows) places.set(placeOf(row), [...(places.get(placeOf(row)) ?? []), row]);
  const summarized = total > pageSize && places.size > 1;
  const hidden = summarized ? places.size - parts : total - preview;
  return (
    <>
      <div className={styles.tally}>
        <ChangeTally rows={rows}>{children}</ChangeTally>
      </div>
      {summarized ? (
        <ul className={styles.parts}>
          {[...places].slice(0, all ? undefined : parts).map(([place, changes]) => (
            <li key={place}>
              <strong>{place}</strong>
              <span>{changeValues(changes.slice(0, 1))}</span>
              <span>
                {changes.length} {changes.length === 1 ? 'change' : 'changes'}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <ul className={styles.brief}>
          {(all ? rows : rows.slice(0, preview)).map(({ key, kind, crumbs, before, after }) => (
            <li key={key}>
              <strong>{crumbs.slice(-2).join(' › ')}</strong>
              <ChangeValue kind={kind} before={before} after={after} />
            </li>
          ))}
        </ul>
      )}
      {hidden > 0 && (
        <button type="button" className={styles.reveal} onClick={onMore ?? (() => setAll(!all))}>
          {all
            ? 'Show fewer'
            : summarized
              ? `${hidden} more`
              : `Show ${hidden} more ${hidden === 1 ? 'change' : 'changes'}`}
        </button>
      )}
    </>
  );
}

export const ProposalSummary = memo(function ProposalSummary({
  cards,
}: {
  cards: WorkspaceAuthoringCard[];
}) {
  return <ChangeBrief rows={proposalChanges(cards).rows} />;
});
