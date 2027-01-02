import type { YValue } from '@t3x-dev/yops';
import { canonicalJson } from '@t3x-dev/yops/canonical';
import { conditionPlaces, isCondition, ownFunctions, sharedRules } from '@t3x-dev/yschema/edit';
import { reviewChangedFields } from '@/domain/workspaces/reviewComparison';
import { conditionScope } from './conditionRules';
import { fieldSummary, isEmpty, type SchemaFieldChange, schemaRowChanges } from './fieldWords';
import { type SchemaDefinition, schemaFieldRows } from './schemaFieldEditing';
import { ruleSummary } from './schemaRules';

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

/** One change for each shared rule, as its sentence, and for each own function that changed. */
function ruleChanges(before: SchemaDefinition, after: SchemaDefinition): SchemaFieldChange[] {
  const same = (left: unknown, right: unknown) =>
    canonicalJson((left ?? null) as YValue) === canonicalJson((right ?? null) as YValue);
  const rulesOf = (schema: SchemaDefinition) =>
    new Map(
      sharedRules(schema).map((rule, index) => [String(rule.id ?? `rule ${index + 1}`), rule])
    );
  const sentence = (rule: SchemaDefinition, schema: SchemaDefinition) => {
    const summary = ruleSummary(rule, schema);
    const note = typeof rule.description === 'string' ? rule.description : '';
    return [
      summary + (rule.level === 'warn' ? ' (warning)' : ''),
      isCondition(rule) ? conditionScope(rule) : '',
      note === summary ? '' : note,
    ]
      .filter(Boolean)
      .join(' · ');
  };
  const entry = (path: string, old?: string, next?: string): SchemaFieldChange => ({
    path,
    kind: old === undefined ? 'added' : next === undefined ? 'removed' : 'edited',
    before: old,
    after: next,
  });
  const [left, right] = [rulesOf(before), rulesOf(after)];
  const changed: SchemaFieldChange[] = [];
  /** A rule that comes or goes already says what its own function asks. */
  const told = new Set<unknown>();
  for (const id of new Set([...right.keys(), ...left.keys()])) {
    const [old, next] = [left.get(id), right.get(id)];
    if (same(old, next)) continue;
    if (!old || !next || old.check !== next.check) told.add(old?.check).add(next?.check);
    const [was, now] = [old && sentence(old, before), next && sentence(next, after)];
    // An own sentence stays the same when only the fields under it change.
    const places = next && was === now ? conditionPlaces(next).join(', ') : '';
    const detail = places ? ` · Now reads ${places}` : was === now ? ' · Its settings changed' : '';
    changed.push(entry(id, was, now && now + detail));
  }
  const [mine, yours] = [ownFunctions(before), ownFunctions(after)];
  for (const name of new Set([...Object.keys(yours), ...Object.keys(mine)])) {
    const [old, next] = [mine[name], yours[name]];
    if (same(old, next) || (told.has(name) && (!old || !next))) continue;
    const detail =
      !old || !next
        ? ''
        : !same([old.takes, old.check], [next.takes, next.check])
          ? ' · It checks in another way now'
          : old.says === next.says
            ? ' · Its examples changed'
            : '';
    changed.push(entry(name, old?.says, next && next.says + detail));
  }
  return changed;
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
  changes.push(...ruleChanges(before, after));
  const { nodes: _before, rules: _rules, functions: _own, ...beforeRest } = before;
  const { nodes: _after, rules: _nextRules, functions: _nextOwn, ...afterRest } = after;
  for (const row of reviewChangedFields(beforeRest, afterRest).filter(isWritten))
    changes.push({
      path: row.node.path,
      kind: row.kind === 'added' || row.kind === 'removed' ? row.kind : 'edited',
      before: row.before?.value,
      after: row.after?.value,
    });
  return changes;
}
