import { type RuleDoc, ruleDocs } from '@t3x-dev/yschema/docs';
import {
  conditionFields,
  conditionSections,
  isCondition,
  ownFunctions,
  pointsTo,
} from './conditionRules';
import { fieldFormat } from './fieldTypes';
import { type SchemaDefinition, type SchemaFieldRow, schemaRecord } from './schemaFieldEditing';
import { nextRuleId, sharedRules } from './schemaRules';

export const ruleDocHref = ({ slug }: RuleDoc) => `https://docs.t3x.dev/schemas/rules/${slug}`;

/** The values of an example. The only section around them says nothing, so it is left out. When
 * the same values stand on both sides, the rule looks at something else, and the words say it. */
export function ruleExamples({ example }: RuleDoc): Pick<RuleDoc['example'], 'fits' | 'breaks'> {
  const plain = (trees: typeof example.fits) =>
    trees.map((tree) => {
      const inside = Object.values(tree as Record<string, (typeof trees)[number]>);
      const [only] = inside;
      return inside.length === 1 && Object.keys(schemaRecord(only)).length ? only : tree;
    });
  return { fits: plain(example.fits), breaks: plain(example.breaks) };
}

/** The name of a rule between fields in the guide. */
export function sharedRuleDoc(
  rule: SchemaDefinition,
  definition: SchemaDefinition
): string | undefined {
  if (!isCondition(rule)) return rule.kind === 'required_relation' ? rule.kind : undefined;
  const check = String(rule.check ?? rule.kind);
  if (Object.hasOwn(ownFunctions(definition), check)) return 'own_function';
  return Object.hasOwn(ruleDocs, check) ? check : 'compare';
}

export const betweenRules = ['compare', 'needed_when', 'points_to', 'own_function'] as const;
export type BetweenRule = (typeof betweenRules)[number];

/** Dates come in an order, numbers have a size, and any two values can be the same. */
function comparison({ definition }: SchemaFieldRow) {
  if (definition.type === 'number' || definition.type === 'integer') return 'at_least';
  return fieldFormat(definition)?.category === 'datetime' ? 'on_or_after' : 'same_as';
}

/** A rule between this field and others that already fits the schema, for a person to change.
 * Otherwise the reason why it cannot be added yet. */
export function newBetweenRule(
  kind: BetweenRule,
  row: SchemaFieldRow,
  rows: readonly SchemaFieldRow[],
  definition: SchemaDefinition
): SchemaDefinition | string {
  const section = conditionSections(rows).find((item) => item.row.path === row.parentPath);
  if (!section) return 'The field has to stand in a section.';
  const at = section.value;
  const { inside, lists } = conditionFields(rows, at);
  const others = inside.filter(({ value }) => value !== row.name);
  const id = nextRuleId(sharedRules(definition));
  const condition = (check: string, fields: string[]) => ({
    id,
    kind: 'condition',
    at,
    check,
    fields,
  });
  if (kind === 'points_to') {
    const list = lists.find(({ value }) => value !== row.name);
    return list
      ? condition('points_to', pointsTo(row.name, list))
      : 'The schema needs a list or a repeated section to point to.';
  }
  if (kind === 'own_function') {
    const [own] = Object.entries(ownFunctions(definition));
    if (!own) return 'Write the function in the Rules tab first.';
    const [name, { takes }] = own;
    const fields = [row.name, ...others.map(({ value }) => value)].slice(0, takes.length);
    return fields.length === takes.length
      ? condition(name, fields)
      : `The function needs ${takes.length} fields in this section.`;
  }
  const alike = ({ row: other }: { row: SchemaFieldRow }) =>
    other.definition.type === row.definition.type &&
    other.definition.format === row.definition.format;
  const other =
    others.find(kind === 'compare' ? alike : (item) => Array.isArray(item.row.definition.enum)) ??
    (kind === 'compare' ? undefined : others[0]);
  if (!other)
    return kind === 'compare'
      ? 'The section needs another field of the same type.'
      : 'The section needs another field.';
  if (kind === 'compare') return condition(comparison(row), [row.name, other.value]);
  const [first] = [other.row.definition.enum].flat();
  return {
    id,
    kind: 'needed_when',
    at,
    field: row.name,
    when: other.value,
    ...(first === undefined ? {} : { is: [first] }),
  };
}
