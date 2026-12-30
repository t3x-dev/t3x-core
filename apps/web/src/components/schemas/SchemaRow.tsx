import {
  Box,
  Braces,
  FileText,
  Hash,
  Layers2,
  List,
  type LucideIcon,
  ToggleRight,
  Type,
} from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { ChangeValue } from '@/components/changes/ChangeValue';
import { NodeRow } from '@/components/changes/NodeRow';
import {
  fieldSummary,
  readerWords,
  ruleWords,
  type SchemaRowChange,
} from '@/domain/schemas/fieldWords';
import type { SchemaFieldRow } from '@/domain/schemas/schemaFieldEditing';
import s from './SchemaRow.module.css';

const icons: Record<string, LucideIcon> = {
  string: Type,
  boolean: ToggleRight,
  number: Hash,
  integer: Hash,
  array: List,
  object: Braces,
};

export function SchemaRowIcon({ row }: { row: SchemaFieldRow }) {
  const Icon =
    row.kind === 'node'
      ? row.definition.repeated === true
        ? Layers2
        : Box
      : (icons[String(row.definition.type)] ?? FileText);
  return <Icon size={16} aria-hidden="true" />;
}

/** One section or field and its rule in plain words, the same while reading and while editing. */
export function SchemaRow({
  row,
  name = row.name,
  controls,
  change,
  ...rest
}: Pick<
  ComponentProps<typeof NodeRow>,
  'open' | 'expanded' | 'onOpen' | 'onToggle' | 'aside' | 'children'
> & {
  row: SchemaFieldRow;
  /** Replaces the plain name while it can be edited. */
  name?: ReactNode;
  /** Replaces the type and Required in the rule while they are being edited. */
  controls?: ReactNode;
  /** What the row was in the committed schema. */
  change?: SchemaRowChange;
}) {
  const about = row.definition.description;
  return (
    <NodeRow
      {...rest}
      name={name}
      path={row.semanticPath}
      depth={row.depth}
      section={row.kind === 'node'}
      icon={<SchemaRowIcon row={row} />}
      value={
        controls ? (
          <span className={s.controls}>
            {controls}
            <span className={s.rule}>{ruleWords(row).join(' · ')}</span>
          </span>
        ) : change ? (
          <ChangeValue
            kind={change.kind}
            before={change.before && fieldSummary(change.before)}
            after={fieldSummary(row)}
          />
        ) : (
          <span className={s.rule}>
            {readerWords(row).join(' · ')}
            {typeof about === 'string' && <span className={s.about}>{about}</span>}
          </span>
        )
      }
    />
  );
}
