import { conditionPlaces, conditionSentence, isCondition, ownFunctions } from './conditionRules';
import { ruleWords, warnWords } from './fieldWords';
import { type SchemaDefinition, type SchemaFieldRow, schemaRecord } from './schemaFieldEditing';

export function fieldChecks(row: SchemaFieldRow, parent?: SchemaFieldRow) {
  const checks: string[] = [];
  if (row.required)
    checks.push(
      parent?.definition.repeated === true
        ? 'Required for each item'
        : parent && !parent.required
          ? 'Required when ' + parent.semanticPath + ' is present'
          : 'Required'
    );
  if (row.expected) checks.push('Expected (only warns)');
  if (row.kind === 'slot') {
    checks.push(...ruleWords(row), ...warnWords(row).map((words) => `${words} (only warns)`));
  }
  return checks;
}

export function sharedRules(schema: SchemaDefinition) {
  return Array.isArray(schema.rules) ? schema.rules.map(schemaRecord) : [];
}

function text(value: unknown) {
  return typeof value === 'string' ? value : '';
}

// Only declared endpoints and complete, unambiguous paths in written guidance
// are navigable. A mention in a description never creates an executable check.
export function rulePaths(rule: SchemaDefinition, rows: SchemaFieldRow[]) {
  const paths = new Set<string>();
  if (rule.kind === 'required_relation') {
    for (const key of ['from', 'to']) {
      const endpoint = text(rule[key]);
      const node = endpoint.replace(/\/\*$/, '');
      if (
        rows.some(
          (r) =>
            r.kind === 'node' &&
            r.semanticPath === node &&
            (!endpoint.endsWith('/*') || r.definition.repeated === true)
        )
      )
        paths.add(node);
    }
  }
  if (isCondition(rule)) {
    for (const place of conditionPlaces(rule)) {
      // A part inside a field belongs to the row of that field.
      const row = rows.findLast(
        ({ semanticPath }) => place === semanticPath || place.startsWith(`${semanticPath}/`)
      );
      if (row) paths.add(row.semanticPath);
    }
    return [...paths];
  }
  const description = text(rule.description);
  for (const token of description.match(/[a-zA-Z0-9_./*-]+/g) ?? []) {
    const path = token.replace(/\.$/, '');
    if (!path.includes('/') || path.endsWith('/*')) continue;
    if (rows.filter((r) => r.semanticPath === path).length === 1) paths.add(path);
  }
  return [...paths];
}

/** The rule as one sentence. The schema brings the sentences of its own functions. */
export function ruleSummary(rule: SchemaDefinition, schema: SchemaDefinition = {}) {
  if (isCondition(rule)) return conditionSentence(rule, ownFunctions(schema));
  const from = text(rule.from),
    to = text(rule.to),
    relation = text(rule.relationType);
  if (rule.kind !== 'required_relation') return text(rule.description) || 'No instructions yet.';
  const scope =
    from.endsWith('/*') || to.endsWith('/*')
      ? 'Across all matching items, require at least one '
      : 'Require at least one ';
  return `${scope}${relation || 'missing type'} connection from ${from || '…'} to ${to || '…'}.`;
}

export function nextRuleId(rules: SchemaDefinition[]) {
  const ids = new Set(rules.map((rule) => rule.id));
  let id = 'new_rule';
  for (let n = 2; ids.has(id); n++) id = 'new_rule_' + n;
  return id;
}

export function replaceSharedRule(
  schema: SchemaDefinition,
  index: number,
  next?: SchemaDefinition
) {
  const rules = Array.isArray(schema.rules) ? schema.rules.slice() : [];
  if (next) rules[index] = next;
  else rules.splice(index, 1);
  return { ...schema, rules };
}
