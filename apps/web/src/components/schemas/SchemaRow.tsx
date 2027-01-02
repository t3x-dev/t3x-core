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
import { fieldSummary, type SchemaRowChange } from '@/domain/schemas/fieldWords';
import { rowTags } from '@/domain/schemas/placeRules';
import type { SchemaFieldRow } from '@/domain/schemas/schemaFieldEditing';
import { nodeMode, otherFieldWords } from '@/domain/schemas/schemaRestrictions';
import { Slot } from './SchemaLevel';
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

/** A row that only got another choice for its other fields names the choice. Any other change
 * shows the whole rule. */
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
      before: was ? otherFieldWords[was] : 'Same as the place around it',
      after: now ? otherFieldWords[now] : 'Same as the place around it',
    };
  return { before: fieldSummary(before), after };
}

/** One section or field: its main rules as tags, and below them what it means. It is the same
 * while reading and while editing.
 * The rules that do not fit are counted, and the opened card has all of them. */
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
  /** The choice that holds the row, its own or the one of the place around it. */
  level: SchemaMode;
  /** What the row was in the committed schema. */
  change?: SchemaRowChange;
}) {
  const { tags, hidden, about } = rowTags(row, level);
  return (
    <NodeRow
      {...rest}
      name={row.name}
      path={row.semanticPath}
      depth={row.depth}
      section={row.kind === 'node'}
      icon={<SchemaRowIcon row={row} />}
      value={
        change ? (
          <ChangeValue rule kind={change.kind} {...changedWords(row, change.before)} />
        ) : (
          <span className={s.place}>
            <span className={s.rules}>
              {tags.map(({ level: held, words }, i) => (
                <Slot key={`${i} ${words}`} level={held}>
                  {words}
                </Slot>
              ))}
              {hidden.length > 0 && (
                <span className={s.more} title={hidden.join(' · ')}>
                  +{hidden.length}
                </span>
              )}
            </span>
            {about && (
              <span className={s.about} title={about}>
                {about}
              </span>
            )}
          </span>
        )
      }
    />
  );
}
