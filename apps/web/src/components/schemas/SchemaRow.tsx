'use client';

import {
  Asterisk,
  Box,
  Braces,
  ChevronRight,
  FileText,
  Hash,
  Layers2,
  List,
  ToggleRight,
  Type,
} from 'lucide-react';
import { type ReactNode, useEffect, useRef } from 'react';
import { type ChangeKind, changeWords } from '@/domain/changes/changePresentation';
import { ruleWords, typeWords } from '@/domain/schemas/fieldWords';
import type { SchemaFieldRow } from '@/domain/schemas/schemaFieldEditing';
import s from './SchemaRow.module.css';

const icons: Record<string, typeof Type> = {
  string: Type,
  boolean: ToggleRight,
  number: Hash,
  integer: Hash,
  array: List,
  object: Braces,
};

/** The same columns while reading and while editing. */
export function SchemaColumns({ last }: { last: string }) {
  return (
    <div className={s.columns} aria-hidden="true">
      <span>Name</span>
      <span>Type</span>
      <span>Rules</span>
      <span>Required</span>
      <span>{last}</span>
    </div>
  );
}

/** One section or field. Its details open under the row that was pressed. */
export function SchemaRow({
  row,
  open,
  expanded,
  onOpen,
  onToggle,
  name,
  type,
  required,
  change,
  note,
  actions,
  children,
}: {
  row: SchemaFieldRow;
  open: boolean;
  expanded?: boolean;
  onOpen: () => void;
  onToggle?: () => void;
  /** These replace the plain words while the row is being edited. */
  name?: ReactNode;
  type?: ReactNode;
  required?: ReactNode;
  change?: Extract<ChangeKind, 'added' | 'edited'>;
  note?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  const line = useRef<HTMLDivElement>(null);
  const details = useRef<HTMLDivElement>(null);
  // Show as much of the opened details as fits, and always the row they belong to.
  useEffect(() => {
    if (!open) return;
    details.current?.scrollIntoView?.({ block: 'nearest' });
    line.current?.scrollIntoView?.({ block: 'nearest' });
  }, [open]);
  const node = row.kind === 'node';
  const Icon = node
    ? row.definition.repeated === true
      ? Layers2
      : Box
    : (icons[String(row.definition.type)] ?? FileText);
  const rules = ruleWords(row).join(' · ');
  return (
    <>
      <div
        ref={line}
        role="treeitem"
        aria-expanded={expanded}
        aria-selected={open}
        aria-level={row.depth + 1}
        className={s.row}
        data-node={node || undefined}
        data-selected={open || undefined}
        tabIndex={0}
        onClick={onOpen}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onOpen();
          }
        }}
      >
        <span
          className={s.name}
          title={row.semanticPath}
          style={{ paddingInlineStart: Math.min(row.depth, 8) * 20 }}
        >
          {expanded !== undefined && onToggle ? (
            <button
              type="button"
              className={s.toggle}
              aria-label={`${expanded ? 'Collapse' : 'Expand'} ${row.semanticPath}`}
              onClick={(event) => {
                event.stopPropagation();
                onToggle();
              }}
            >
              <ChevronRight aria-hidden="true" data-open={expanded || undefined} />
            </button>
          ) : (
            <span className={s.toggle} />
          )}
          <span className={s.icon} data-type={node ? 'node' : String(row.definition.type)}>
            <Icon aria-hidden="true" />
          </span>
          {name ?? <bdi className={s.word}>{row.name}</bdi>}
        </span>
        <span className={s.type}>{type ?? typeWords(row)}</span>
        <span className={s.rules} title={rules || undefined}>
          {rules}
        </span>
        <span className={s.required}>
          {required ??
            (row.required && (
              <span className={s.must}>
                <Asterisk aria-hidden="true" />
                Required
              </span>
            ))}
        </span>
        <span className={s.last}>
          {change ? (
            <span className={s.change} data-kind={change}>
              {changeWords[change]}
            </span>
          ) : (
            note
          )}
          {actions}
        </span>
      </div>
      {open && children && (
        <div ref={details} className={s.details}>
          {children}
        </div>
      )}
    </>
  );
}
