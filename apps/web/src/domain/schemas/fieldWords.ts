import type { ChangeKind, NamedChange } from '@/domain/changes/changePresentation';
import { reviewChangedFields } from '@/domain/workspaces/reviewComparison';
import { fieldConstraintLabels } from './fieldValidation';
import { type SchemaDefinition, type SchemaFieldRow, schemaFieldRows } from './schemaFieldEditing';

export const schemaFieldTypeLabels: Record<string, string> = {
  string: 'Text',
  number: 'Number',
  integer: 'Whole number',
  boolean: 'Yes or no',
  array: 'List',
  object: 'Group',
  null: 'Empty',
};

/** What a field holds, in the words a person would use. */
export function typeWords({ kind, definition }: Pick<SchemaFieldRow, 'kind' | 'definition'>) {
  if (kind === 'node') return definition.repeated === true ? 'Many items' : 'One item';
  const type = definition.type;
  if (type === undefined) return 'Any value';
  return typeof type === 'string' ? (schemaFieldTypeLabels[type] ?? type) : 'Any value';
}

const said = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value));

function range(from: unknown, to: unknown, unit = '') {
  const end = unit && ` ${unit}`;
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

/** What the row itself holds. Its fields and child sections are rows of their own. */
function ownValue({ definition, required }: SchemaFieldRow) {
  const { slots: _slots, requiredSlots: _required, children, ...own } = definition;
  const entries = Object.entries({
    ...own,
    required,
    children: children === 'any' ? 'any' : undefined,
  }).filter(([, value]) => value !== undefined && value !== false);
  return JSON.stringify(entries.sort(([left], [right]) => (left < right ? -1 : 1)));
}

export interface SchemaRowChanges {
  /** How each row that still exists differs from the committed schema. */
  kinds: Map<string, Extract<ChangeKind, 'added' | 'edited'>>;
  /** Every difference, also the removed rows. */
  all: NamedChange[];
}

/** Marks each row against the committed schema. A renamed field is one removed and one added. */
export function schemaRowChanges(
  rows: readonly SchemaFieldRow[],
  committed?: SchemaDefinition | null
): SchemaRowChanges {
  const kinds: SchemaRowChanges['kinds'] = new Map();
  const all: NamedChange[] = [];
  if (!committed) return { kinds, all };
  const before = new Map(schemaFieldRows(committed).map((row) => [row.path, row]));
  for (const row of rows) {
    const old = before.get(row.path);
    before.delete(row.path);
    const kind = !old ? 'added' : ownValue(old) === ownValue(row) ? undefined : 'edited';
    if (!kind) continue;
    kinds.set(row.path, kind);
    all.push({ kind, crumbs: row.semanticPath.split('/') });
  }
  for (const row of before.values())
    all.push({ kind: 'removed', crumbs: row.semanticPath.split('/') });
  return { kinds, all };
}

/** Everything a row says about itself, on one line. */
export function fieldSummary(row: SchemaFieldRow) {
  const { slots: _slots, requiredSlots: _required, required: _own, ...rest } = row.definition;
  const others = Object.entries(rest).filter(
    ([key, value]) =>
      !['type', 'repeated', 'provenanceRequired'].includes(key) &&
      !(key in fieldConstraintLabels) &&
      (key !== 'children' || value === 'any')
  );
  return [
    typeWords(row),
    row.required ? 'Required' : '',
    ...ruleWords(row),
    ...others.map(([key, value]) =>
      key === 'description'
        ? said(value)
        : `${key[0].toUpperCase()}${key.slice(1).replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`)}: ${said(value)}`
    ),
  ]
    .filter(Boolean)
    .join(' · ');
}

export interface SchemaFieldChange {
  path: string;
  kind: 'added' | 'edited' | 'removed';
  before?: unknown;
  after?: unknown;
}

/** One change for each section or field, then the relations and shared rules. */
export function schemaFieldChanges(
  before: SchemaDefinition,
  after: SchemaDefinition
): SchemaFieldChange[] {
  const old = new Map(schemaFieldRows(before).map((row) => [row.path, row]));
  const next = schemaFieldRows(after);
  const { kinds } = schemaRowChanges(next, before);
  const kept = new Set(next.map((row) => row.path));
  const changes: SchemaFieldChange[] = next.flatMap((row) => {
    const kind = kinds.get(row.path);
    const prior = old.get(row.path);
    return kind
      ? [
          {
            path: row.semanticPath,
            kind,
            before: prior && fieldSummary(prior),
            after: fieldSummary(row),
          },
        ]
      : [];
  });
  for (const row of old.values())
    if (!kept.has(row.path))
      changes.push({ path: row.semanticPath, kind: 'removed', before: fieldSummary(row) });
  const { nodes: _before, ...beforeRest } = before;
  const { nodes: _after, ...afterRest } = after;
  for (const row of reviewChangedFields(beforeRest, afterRest))
    changes.push({
      path: row.node.path,
      kind: row.kind === 'added' || row.kind === 'removed' ? row.kind : 'edited',
      before: row.before?.value,
      after: row.after?.value,
    });
  return changes;
}
