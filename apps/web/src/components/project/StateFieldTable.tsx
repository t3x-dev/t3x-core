'use client';

import {
  AlignLeft,
  Box,
  Eye,
  FileText,
  Folder,
  FolderOpen,
  List,
  Maximize2,
  Minus,
  Search,
  X,
} from 'lucide-react';
import { type ReactNode, useLayoutEffect, useRef } from 'react';
import { ChangeValue } from '@/components/changes/ChangeValue';
import { NodeRow, NodeRows } from '@/components/changes/NodeRow';
import { moveChange } from '@/domain/changes/moves';
import type { StructuredDiffKind } from '@/domain/diff/structuredStateDiff';
import { formatDate, relativeTime } from '@/domain/format/formatters';
import { isConfigFileName } from '@/domain/project/stateDirectory';
import type { StatePointRow } from '@/domain/project/stateViewModel';
import type { Drafted } from '@/domain/workspaces/draftNodes';
import { cn } from '@/utils/cn';
import inspectionStyles from './StateInspection.module.css';

export function StateFieldTable<Row extends StatePointRow>({
  rows,
  getModifiedAt,
  getWho,
  details,
  query,
  onQueryChange,
  onExpandAll,
  onCollapseAll,
  selectedRowId,
  locateOnOpen,
  isExpanded,
  onSelectRow,
  onToggleRow,
  drafted,
  note,
}: {
  rows: Row[];
  getModifiedAt?: (row: Row) => string | undefined;
  getWho?: (row: Row) => string | undefined;
  /** The details of the selected row, under it instead of at the side. */
  details?: ReactNode;
  query: string;
  onQueryChange: (query: string) => void;
  /** Leave these out where the page has its own search and menu. */
  onExpandAll?: () => void;
  onCollapseAll?: () => void;
  selectedRowId?: string;
  locateOnOpen?: boolean;
  isExpanded: (row: Row) => boolean;
  onSelectRow: (row: Row) => void;
  onToggleRow?: (row: Row) => void;
  /** What a draft holds at a row, when that is not what the row shows. */
  drafted?: (row: Row) => Drafted | undefined;
  note?: string;
}) {
  const viewport = useRef<HTMLElement>(null);
  const initialSelection = useRef(locateOnOpen && selectedRowId);
  useLayoutEffect(() => {
    if (!initialSelection.current || initialSelection.current !== selectedRowId) return;
    const container = viewport.current;
    const selected = container?.querySelector<HTMLElement>('[role=treeitem][aria-selected=true]');
    if (container && selected) {
      container.scrollTop +=
        selected.getBoundingClientRect().top -
        container.getBoundingClientRect().top -
        container.clientHeight / 2;
      initialSelection.current = undefined;
    }
  }, [selectedRowId]);
  const filtering = Boolean(onToggleRow && query.trim());
  return (
    <div className={inspectionStyles.dataTable}>
      {onExpandAll && onCollapseAll && (
        <div className={inspectionStyles.tb}>
          <StateFieldSearch query={query} onQueryChange={onQueryChange} />
          <button className={inspectionStyles.gb} type="button" onClick={onExpandAll}>
            <Maximize2 />
            Expand all
          </button>
          <button className={inspectionStyles.gb} type="button" onClick={onCollapseAll}>
            <Minus />
            Collapse all
          </button>
        </div>
      )}
      <section
        ref={viewport}
        className={cn(inspectionStyles.treeScroll, locateOnOpen && inspectionStyles.located)}
        aria-label="State structure rows"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users must be able to scroll this region.
        tabIndex={0}
      >
        <NodeRows value="Value" aside={getModifiedAt ? 'Who and when' : 'Type'}>
          <div role="tree" aria-label="Fields">
            {rows.map((row) => {
              const isContainer = row.expandable || row.type === 'object' || row.type === 'array';
              const expanded = isExpanded(row);
              const modifiedAt = getModifiedAt?.(row);
              const Icon =
                row.type === 'array'
                  ? List
                  : !isContainer
                    ? onToggleRow
                      ? AlignLeft
                      : FileText
                    : isConfigFileName(row.key)
                      ? FileText
                      : !onToggleRow
                        ? Box
                        : expanded
                          ? FolderOpen
                          : Folder;
              return (
                <NodeRow
                  key={row.id}
                  beside={!details}
                  name={String(row.item ?? row.key)}
                  path={row.path}
                  depth={row.depth}
                  icon={<Icon size={16} aria-hidden="true" />}
                  section={isContainer}
                  open={selectedRowId === row.id}
                  expanded={row.expandable ? expanded : undefined}
                  onOpen={() => onSelectRow(row)}
                  // Search shows every matching path, so nothing folds then.
                  onToggle={filtering ? undefined : () => (onToggleRow ?? onSelectRow)(row)}
                  value={
                    onToggleRow ? (
                      <StoredValue row={row} draft={drafted?.(row)} />
                    ) : (
                      <StateValueCell row={row} />
                    )
                  }
                  aside={
                    modifiedAt ? (
                      <time dateTime={modifiedAt} title={formatDate(modifiedAt)}>
                        {[getWho?.(row), relativeTime(modifiedAt)].filter(Boolean).join(' · ')}
                      </time>
                    ) : getModifiedAt ? (
                      <span role="img" aria-label="Last modified time unavailable">
                        —
                      </span>
                    ) : (
                      row.type
                    )
                  }
                >
                  {details}
                </NodeRow>
              );
            })}
          </div>
        </NodeRows>
        {!rows.length ? (
          <p className="p-4 text-sm text-[var(--text-secondary)]">
            {query.trim() ? 'No matching fields.' : 'No stored fields in this version.'}
          </p>
        ) : null}
      </section>
      {!onToggleRow && (
        <footer className={inspectionStyles.tnote}>
          <Eye />
          {note ?? 'Values are shown as stored. Schema details explain their meaning.'}
        </footer>
      )}
    </div>
  );
}

export function StateFieldSearch({
  query,
  onQueryChange,
}: {
  query: string;
  onQueryChange: (query: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const clear = () => {
    onQueryChange('');
    input.current?.focus();
  };
  return (
    <label className={inspectionStyles.find}>
      <Search aria-hidden="true" />
      <input
        ref={input}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && query) {
            event.preventDefault();
            clear();
          }
        }}
        aria-label="Find a field or value"
        placeholder="Find a value"
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
      />
      {query.trim() && (
        <button type="button" aria-label="Clear search" onClick={clear}>
          <X aria-hidden="true" />
        </button>
      )}
    </label>
  );
}

/** The committed value, or what the draft makes of it, as every list of changes shows it. */
function StoredValue({ row, draft }: { row: StatePointRow; draft?: Drafted }) {
  const change = draft && !draft.moved && (
    <ChangeValue
      kind={draft.added ? 'added' : draft.after === undefined ? 'removed' : 'edited'}
      before={draft.before}
      after={draft.after}
    />
  );
  if (change) return change;
  const stored = (
    <span
      className={inspectionStyles.storedValue}
      data-type={row.type}
      data-empty={row.value === '' || row.value === 'empty' || undefined}
      title={row.value}
    >
      {row.status === 'missing' ? (
        <span className={inspectionStyles.issue}>
          Validation · <span>{row.statusLabel}</span>
        </span>
      ) : null}
      {row.value}
    </span>
  );
  if (!draft?.moved) return stored;
  const { kind, before, after } = moveChange(draft.moved);
  return (
    <div className={inspectionStyles.movedValue}>
      {stored}
      {kind === 'renamed' ? (
        // The Name column shows the exact name, so the new one is exact too.
        <ChangeValue kind={kind} before={row.key} after={draft.moved.to.split('/').at(-1)} />
      ) : (
        <ChangeValue kind={kind} before={before} after={after} />
      )}
    </div>
  );
}

type StateValueRow = StatePointRow & {
  diff?: { kind: StructuredDiffKind; exact: boolean; beforeValue: string; afterValue: string };
};
function StateValueCell({ row }: { row: StateValueRow }) {
  if (row.status === 'missing') {
    return (
      <span className="inline-flex h-5 w-fit items-center rounded-xs bg-[var(--status-warning-muted)] px-2 font-sans text-xs font-semibold leading-4 text-[var(--status-warning)]">
        Missing
      </span>
    );
  }

  const value = row.diff?.kind === 'removed' ? row.diff.beforeValue : row.value;
  const title =
    row.diff?.exact && row.diff.kind === 'modified'
      ? `${row.diff.beforeValue} -> ${row.diff.afterValue}`
      : value;

  if (value === '-') {
    return null;
  }

  return (
    <span
      className={cn(
        'inline-flex max-w-full truncate font-normal leading-5 text-[var(--text-primary)]',
        stateStructureValueTypographyClass(value),
        stateStructureValueToneClass(row.diff?.kind),
        !row.diff && value.toLowerCase() === 'empty' && 'text-[var(--text-tertiary)]'
      )}
      title={title}
    >
      {value}
    </span>
  );
}

function stateStructureValueTypographyClass(value: string): string {
  const normalizedValue = value.trim().toLowerCase();
  if (normalizedValue === 'empty') {
    return 'font-sans text-xs italic tracking-normal';
  }
  if (!/\s/.test(value.trim())) {
    return 'font-mono text-[13px] tracking-normal';
  }
  if (/^-?\d+(?:\.\d+)?\s+items?$/i.test(value.trim())) {
    return 'font-mono text-[13px] tracking-normal tabular-nums';
  }
  return 'font-sans text-[13px] tracking-normal';
}

function stateStructureValueToneClass(kind: StructuredDiffKind | undefined): string {
  if (kind === 'added') {
    return 'text-[var(--diff-added-text)]';
  }
  if (kind === 'removed') return 'text-[var(--diff-removed-text)]';
  if (kind === 'modified') return 'text-[var(--diff-modified-text)]';
  return 'text-[var(--text-primary)]';
}
