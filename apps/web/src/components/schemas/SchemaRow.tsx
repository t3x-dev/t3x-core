import type { SchemaMode } from '@t3x-dev/yschema';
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
import type { ComponentProps } from 'react';
import { ChangeValue } from '@/components/changes/ChangeValue';
import { NodeRow } from '@/components/changes/NodeRow';
import { fieldSummary, readerWords, type SchemaRowChange } from '@/domain/schemas/fieldWords';
import type { SchemaFieldRow } from '@/domain/schemas/schemaFieldEditing';
import { nodeMode, schemaModeLabels } from '@/domain/schemas/schemaRestrictions';
import { LevelMark, Slot } from './SchemaLevel';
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

/** A row that only got another level names the levels. Any other change shows the whole rule. */
function changedWords(row: SchemaFieldRow, before?: SchemaFieldRow) {
  const after = fieldSummary(row);
  if (!before) return { after };
  const was = nodeMode(before.definition);
  const now = nodeMode(row.definition);
  const { mode: _was, ...old } = before.definition;
  const { mode: _now, ...rest } = row.definition;
  if (
    was !== now &&
    fieldSummary({ ...before, definition: old }) === fieldSummary({ ...row, definition: rest })
  )
    return {
      before: was ? schemaModeLabels[was].name : 'No own level',
      after: now ? schemaModeLabels[now].name : 'No own level',
    };
  return { before: fieldSummary(before), after };
}

/** One section or field and its rule in plain words, the same while reading and while editing. */
export function SchemaRow({
  row,
  change,
  level,
  ...rest
}: Pick<
  ComponentProps<typeof NodeRow>,
  'open' | 'expanded' | 'beside' | 'onOpen' | 'onToggle' | 'aside' | 'children'
> & {
  row: SchemaFieldRow;
  /** How hard the schema holds the row. */
  level: SchemaMode;
  /** What the row was in the committed schema. */
  change?: SchemaRowChange;
}) {
  const about = row.definition.description;
  return (
    <NodeRow
      {...rest}
      name={row.name}
      path={row.semanticPath}
      depth={row.depth}
      section={row.kind === 'node'}
      level={level}
      icon={row.kind === 'node' ? <LevelMark level={level} /> : <SchemaRowIcon row={row} />}
      value={
        change ? (
          <ChangeValue rule kind={change.kind} {...changedWords(row, change.before)} />
        ) : (
          <span className={s.rule}>
            {row.kind === 'node' ? (
              readerWords(row).join(' · ')
            ) : (
              <>
                <Slot level={level} required={row.required}>
                  {readerWords(row)
                    .filter((word) => word !== 'Required' && word !== 'Optional')
                    .join(' · ')}
                </Slot>{' '}
                {row.required ? 'Required' : 'Optional'}
              </>
            )}
            {typeof about === 'string' && <span className={s.about}>{about}</span>}
          </span>
        )
      }
    />
  );
}
