/** Everything that reads and changes a schema as data, for pages, tools and AI. */
export {
  type BetweenRule,
  betweenRules,
  conditionFields,
  conditionPlaces,
  conditionSections,
  type FieldChoice,
  firstCondition,
  isCondition,
  itemNames,
  newBetweenRule,
  newFunction,
  nextRuleId,
  ownFunctions,
  plainPlace,
  pointsTo,
  type RuleAction,
  type RuleFunctions,
  sharedRules,
} from './between';
export {
  canWarn,
  type PartAction,
  partDetails,
  partRules,
  rulesFor,
  ruleValue,
} from './editPart';
export {
  copyPart,
  type EditResult,
  editPart,
  editRule,
  editSchema,
  type SchemaAction,
  type SchemaEdit,
  schemaProblem,
} from './editSchema';
export { SCHEMA_ACTION_EXAMPLES, SCHEMA_ACTION_GUIDE } from './guide';
export {
  type Definition,
  type PartKind,
  type RuleLevel,
  record,
  type SchemaPart,
  schemaParts,
} from './parts';
