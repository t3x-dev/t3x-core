import { type RuleDoc, ruleDocs } from '@t3x-dev/yschema/docs';
import { isCondition, ownFunctions } from '@t3x-dev/yschema/edit';
import type { SchemaDefinition } from './schemaFieldEditing';

export const ruleDocHref = ({ slug }: RuleDoc) => `https://docs.t3x.dev/schemas/rules/${slug}`;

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
