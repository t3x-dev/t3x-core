import type { WorkspaceAuthoringCard } from '@t3x-dev/api-client';
import { ChevronRight } from 'lucide-react';
import { memo, type ReactNode, useState } from 'react';
import { ChangeBox, Counts } from '@/components/changes/ChangeBox';
import { ChangeRow, ChangeRows } from '@/components/changes/ChangeRow';
import { type ChangeStage, stageLabel } from '@/components/changes/ChangeStatus';
import { ChangeTally } from '@/components/changes/ChangeTally';
import { StoryRow } from '@/components/changes/ValueStory';
import { JsonBlock, JsonDetails } from '@/components/shared/JsonView';
import { changeKinds, changeWords, type NamedChange } from '@/domain/changes/changePresentation';
import { changeInPlace, placeOf } from '@/domain/format/valueText';
import {
  type ChangeGroup,
  type ProposalChange,
  type ProposalChanges,
  proposalChanges,
} from '@/domain/workspaces/proposalChanges';
import styles from './ProposalChanges.module.css';
import { RowStory, useRowSource } from './RowStory';

const pageSize = 8;
const preview = 3;
const parts = 5;

function countLabels(counts: ChangeGroup['counts']) {
  return changeKinds
    .filter((kind) => counts[kind])
    .map((kind) => counts[kind] + ' ' + changeWords[kind]);
}

/** Marks the rows of a list that holds changes at more than one stage. */
interface RowStage {
  stage?: ChangeStage;
  /** These rows are saved in the draft, so their source is recorded. */
  saved?: boolean;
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
  saved = stage === 'draft' || stage === 'reviewing',
  select,
  link,
}: Omit<RowStage, 'link'> & { row: ProposalChange; select?: ReactNode; link?: ReactNode }) {
  const source = useRowSource(row, saved);
  // Undefined follows the draft: it opens the first change whose source needs a person.
  const [chosen, setChosen] = useState<boolean>();
  const expanded = chosen ?? source.first;
  return (
    <ChangeRow
      crumbs={row.crumbs}
      kind={row.kind}
      before={row.before}
      after={row.after}
      stage={stage}
      select={select}
      aside={link}
      source={source.waiting && 'Source not verified yet'}
      expanded={expanded}
      toggleLabel={row.crumbs.join(' › ') + ' · ' + changeWords[row.kind] + ' · Details'}
      onToggle={(event) => {
        setChosen(!expanded);
        if (!expanded) revealDetails(event.currentTarget);
      }}
    >
      <RowStory row={row} saved={saved}>
        <StoryRow name="Values">
          <RawValues row={row} />
        </StoryRow>
      </RowStory>
    </ChangeRow>
  );
}

function Fields({
  rows,
  lead,
  stage,
  saved,
  link,
}: RowStage & {
  rows: ProposalChange[];
  /** Rows that come first in the same list. */
  lead?: ReactNode;
}) {
  const [shown, setShown] = useState(pageSize);
  const remaining = rows.length - shown;
  return (
    <>
      <ChangeRows>
        {lead}
        {rows.slice(0, shown).map((row) => (
          <FieldRow row={row} key={row.key} stage={stage} saved={saved} link={link?.(row)} />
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
  saved,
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
      {expanded && <Fields rows={group.rows} stage={stage} saved={saved} link={link} />}
    </section>
  );
}

/** A large change starts with its sections, and they open one by one or together. */
function useChangeSections(
  { groups, rows, total }: ProposalChanges,
  row: RowStage,
  lead?: ReactNode
) {
  const [open, setOpen] = useState(() => new Set<string>());
  const allOpen = open.size === groups.length;
  function toggle(key: string) {
    const next = new Set(open);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setOpen(next);
  }
  if (total <= pageSize || groups.length < 2)
    return { action: undefined, list: <Fields rows={rows} lead={lead} {...row} /> };
  return {
    action: (
      <button
        type="button"
        className={styles.toggle}
        onClick={() => setOpen(new Set(allOpen ? [] : groups.map((group) => group.key)))}
      >
        {allOpen ? 'Collapse all' : 'Expand all'}
      </button>
    ),
    list: (
      <>
        {lead && <ChangeRows>{lead}</ChangeRows>}
        {groups.map((group) => (
          <Group
            key={group.key}
            group={group}
            expanded={open.has(group.key)}
            onToggle={() => toggle(group.key)}
            {...row}
          />
        ))}
      </>
    ),
  };
}

// Counts and the save always refer to the whole candidate, regardless of how much has been expanded.
export function ProposalList({ changes }: { changes: ProposalChanges }) {
  const { action, list } = useChangeSections(changes, {});
  if (!changes.total) return <p className={styles.empty}>No content changes.</p>;
  return (
    <ChangeBox
      counts={<Counts total={changes.total} parts={countLabels(changes.counts)} />}
      action={action}
    >
      {list}
    </ChangeBox>
  );
}

/** Everything the draft changes, in the card of a pull request: the edits to save, then the rest. */
export function DraftChanges({
  changes,
  tally,
  note,
  children,
  ...row
}: RowStage & {
  changes: ProposalChanges;
  /** Every change on the card, also the ones that are not saved. */
  tally: readonly NamedChange[];
  /** More about the whole change, beside its counts. */
  note?: ReactNode;
  /** The rows that are not saved. */
  children?: ReactNode;
}) {
  const { action, list } = useChangeSections(changes, row, children);
  return (
    <div className={styles.draft}>
      {(tally.length > 0 || note) && (
        <div className={styles.tally}>
          <ChangeTally rows={tally}>{note}</ChangeTally>
          {action}
        </div>
      )}
      {tally.length > 0 && list}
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
  // A long change is listed by the sections and files that hold it.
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
              <span>{changeInPlace(changes[0]!)}</span>
              <span>
                {changes.length} {changes.length === 1 ? 'change' : 'changes'}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <ChangeRows columns={false}>
          {(all ? rows : rows.slice(0, preview)).map(({ key, kind, crumbs, before, after }) => (
            <ChangeRow key={key} kind={kind} crumbs={crumbs} before={before} after={after} />
          ))}
        </ChangeRows>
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
