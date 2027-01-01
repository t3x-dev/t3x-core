import type { YValue } from '@t3x-dev/yops';
import { canonicalJson } from '@t3x-dev/yops/canonical';
import type { SchemaMode } from '@t3x-dev/yschema';
import type { ChangeKind, NamedChange } from '@/domain/changes/changePresentation';
import { reviewChangedFields } from '@/domain/workspaces/reviewComparison';
import { fieldFormat, fieldTypeLabel } from './fieldTypes';
import { fieldConstraintLabels } from './fieldValidation';
import { patternWords } from './patternWords';
import {
  type SchemaDefinition,
  type SchemaFieldRow,
  schemaFieldRows,
  schemaRecord,
} from './schemaFieldEditing';
import { otherFieldWords } from './schemaRestrictions';

/** What a field holds, in the words a person would use. */
export function typeWords({ kind, definition }: Pick<SchemaFieldRow, 'kind' | 'definition'>) {
  if (kind === 'node') return definition.repeated === true ? 'Many items' : 'One item';
  return fieldTypeLabel(definition);
}

const said = (value: unknown): string =>
  typeof value === 'string' ? value : JSON.stringify(value);

function range(from: unknown, to: unknown, unit = '') {
  const last = to === undefined ? from : to;
  const end = unit && ` ${last === 1 ? unit.replace(/s$/, '') : unit}`;
  if (from !== undefined && to !== undefined) return `${said(from)} to ${said(to)}${end}`;
  if (from !== undefined) return `At least ${said(from)}${end}`;
  return to === undefined ? '' : `Up to ${said(to)}${end}`;
}

/** The limits on a value, in plain words. Required has its own column. */
export function ruleWords({ definition }: Pick<SchemaFieldRow, 'definition'>): string[] {
  const { enum: choices } = definition;
  return [
    definition.const === undefined ? '' : `Always ${said(definition.const)}`,
    Array.isArray(choices) && choices.length
      ? choices.length === 1
        ? `Always ${said(choices[0])}`
        : `${choices.slice(0, -1).map(said).join(', ')} or ${said(choices.at(-1))}`
      : '',
    range(definition.minimum, definition.maximum),
    range(
      definition.minLength,
      definition.maxLength,
      definition.type === 'array' ? 'items' : 'characters'
    ),
    range(undefined, definition.maxWords, 'words'),
    typeof definition.pattern === 'string' ? `Matches ${definition.pattern}` : '',
    definition.provenanceRequired === true ? 'Needs a source' : '',
  ].filter(Boolean);
}

/** The limits that only warn, in plain words. */
export function warnWords({ definition }: Pick<SchemaFieldRow, 'definition'>): string[] {
  const { pattern, ...limits } = schemaRecord(definition.warn);
  const own = { type: definition.type, ...limits };
  return [
    fieldFormat(own)?.label ?? '',
    pattern === undefined ? '' : (patternWords(pattern) ?? 'Set format'),
    ...ruleWords({ definition: own }),
  ].filter(Boolean);
}

/** What the row itself holds. Its fields and child sections are rows of their own. */
export function rowRule({ kind, definition, required, expected }: SchemaFieldRow) {
  const { slots: _slots, requiredSlots: _required, children, warn, ...own } = definition;
  const entries = Object.entries({
    ...own,
    required,
    expected,
    // What a section expects of its fields belongs to the rows of those fields.
    warn: kind === 'slot' ? warn : undefined,
    children: children === 'any' ? 'any' : undefined,
  }).filter(([, value]) => value !== undefined && value !== false);
  return canonicalJson(Object.fromEntries(entries) as YValue);
}

export interface SchemaRowChange {
  kind: Extract<ChangeKind, 'added' | 'edited'>;
  /** The committed row. A new row has none. */
  before?: SchemaFieldRow;
}

export interface SchemaRowChanges {
  /** How each row that still exists differs from the committed schema. */
  rows: Map<string, SchemaRowChange>;
  /** Every difference, also the removed rows. */
  all: NamedChange[];
}

/** Marks each row against the committed schema. A renamed field is one removed and one added. */
export function schemaRowChanges(
  rows: readonly SchemaFieldRow[],
  committed?: SchemaDefinition | null
): SchemaRowChanges {
  const changed: SchemaRowChanges['rows'] = new Map();
  const all: NamedChange[] = [];
  if (!committed) return { rows: changed, all };
  const before = new Map(schemaFieldRows(committed).map((row) => [row.path, row]));
  for (const row of rows) {
    const old = before.get(row.path);
    before.delete(row.path);
    const kind = !old ? 'added' : rowRule(old) === rowRule(row) ? undefined : 'edited';
    if (!kind) continue;
    changed.set(row.path, { kind, before: old });
    all.push({ kind, crumbs: row.semanticPath.split('/') });
  }
  for (const row of before.values())
    all.push({ kind: 'removed', crumbs: row.semanticPath.split('/') });
  return { rows: changed, all };
}

const examples = (value: unknown) =>
  `Example: ${(Array.isArray(value) ? value : [value]).map(said).join(', ')}`;

/** Whether a value has to be there. */
export const needWords = ({ required, expected }: { required?: boolean; expected?: boolean }) =>
  required ? 'Required' : expected ? 'Expected (only warns)' : 'Optional';

/** What a part means, beside its description. Nothing checks it. */
export const meaningLabels: Record<string, string> = {
  synonyms: 'Also called',
  mentioned: 'Only when somebody mentions',
  choices: 'What the choices mean',
  gapQuestion: 'Ask',
};

export const meaningWords = (key: string, value: unknown) =>
  key === 'choices'
    ? Object.entries(schemaRecord(value))
        .map(([choice, words]) => `${choice}: ${said(words)}`)
        .join(', ')
    : [value].flat().map(said).join(', ');

/** Everything a row says about itself, on one line. */
export function fieldSummary(
  row: Pick<SchemaFieldRow, 'kind' | 'definition' | 'expected'> & { required?: boolean }
) {
  const {
    slots: _slots,
    requiredSlots: _required,
    required: _own,
    warn: _warn,
    ...rest
  } = row.definition;
  const others = Object.entries(rest).filter(
    ([key, value]) =>
      !['type', 'repeated', 'provenanceRequired'].includes(key) &&
      !(key === 'format' && fieldFormat(row.definition)) &&
      !(key in fieldConstraintLabels) &&
      (key !== 'children' || value === 'any')
  );
  return [
    typeWords(row),
    // The items of a list are neither.
    row.required === undefined ? '' : needWords(row),
    ...ruleWords(row),
    ...warnWords(row).map((words) => `${words} (only warns)`),
    ...others.map(([key, value]): string => {
      if (key === 'description') return said(value);
      if (key === 'examples') return examples(value);
      if (key === 'mode') return otherFieldWords[value as SchemaMode] ?? said(value);
      if (key in meaningLabels) return `${meaningLabels[key]}: ${meaningWords(key, value)}`;
      if (key === 'items' && value && typeof value === 'object' && !Array.isArray(value))
        return `Each: ${fieldSummary({
          kind: 'slot',
          definition: value as SchemaDefinition,
        }).replaceAll(' · ', ', ')}`;
      return `${key[0].toUpperCase()}${key.slice(1).replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`)}: ${said(value)}`;
    }),
  ]
    .filter(Boolean)
    .join(' · ');
}

/** The same for a reader. The exact pattern and the settings are one press away. */
export function readerWords({
  kind,
  definition,
  required,
  expected,
}: Pick<SchemaFieldRow, 'kind' | 'definition' | 'required' | 'expected'>): string[] {
  const { pattern, minLength, ...rules } = definition;
  return [
    typeWords({ kind, definition }),
    needWords({ required, expected }),
    ...ruleWords({ definition: minLength === 1 ? rules : { ...rules, minLength } }),
    pattern === undefined ? '' : (patternWords(pattern) ?? 'In a set format'),
    ...warnWords({ definition }).map((words) => `${words} (only warns)`),
  ].filter(Boolean);
}

export interface SchemaFieldChange {
  path: string;
  kind: 'added' | 'edited' | 'removed';
  before?: unknown;
  after?: unknown;
}

const isEmpty = (value: unknown) =>
  value === undefined ||
  value === false ||
  (value !== null && typeof value === 'object' && !Object.keys(value).length);

/** A new Schema also stores its format, a name that T3X made and empty lists. Nobody wrote those. */
function isWritten({ node, before, after }: ReturnType<typeof reviewChangedFields>[number]) {
  const values = [before?.value, after?.value];
  return !(
    node.path === 'yschema' ||
    (node.path === 'name' &&
      values.every((name) => name === undefined || String(name).startsWith('studio:'))) ||
    values.every(isEmpty)
  );
}

/** One change for each section or field, then the relations and shared rules. */
export function schemaFieldChanges(
  before: SchemaDefinition,
  after: SchemaDefinition
): SchemaFieldChange[] {
  const next = schemaFieldRows(after);
  const { rows: changed } = schemaRowChanges(next, before);
  const kept = new Set(next.map((row) => row.path));
  const changes: SchemaFieldChange[] = next.flatMap((row) => {
    const change = changed.get(row.path);
    if (!change) return [];
    const { kind, before: prior } = change;
    return [
      {
        path: row.semanticPath,
        kind,
        before: prior && fieldSummary(prior),
        after: fieldSummary(row),
      },
    ];
  });
  for (const row of schemaFieldRows(before))
    if (!kept.has(row.path))
      changes.push({ path: row.semanticPath, kind: 'removed', before: fieldSummary(row) });
  const { nodes: _before, ...beforeRest } = before;
  const { nodes: _after, ...afterRest } = after;
  for (const row of reviewChangedFields(beforeRest, afterRest).filter(isWritten))
    changes.push({
      path: row.node.path,
      kind: row.kind === 'added' || row.kind === 'removed' ? row.kind : 'edited',
      before: row.before?.value,
      after: row.after?.value,
    });
  return changes;
}
