import { RULE_COMPARISONS } from './comparisons';
import { RULE_OPERATIONS } from './functions';

/** How an AI writes limits that warn, meaning, and rules between fields. */
export const SCHEMA_RULE_GUIDE = [
  'Every limit stops a commit. For one that only warns, put it in warn of the Slot, such as warn: {maxWords: 6}, or the key in warn: {requiredSlots: [key]} of the Node. Use warn only when the user asks for a warning or a recommendation.',
  'All rules of a field hold together, so never write an and. Words such as anyOf, oneOf, allOf and not are refused. An or belongs inside one rule: an enum for one of several values, several values in is of needed_when, or an own function that uses or.',
  'Meaning is never checked: description, contentGuidance (how to fill it in), examples, synonyms (other words for it), gapQuestion (the question when it is missing), mentioned (propose it only when somebody talks about one of these), and choices (an object from each enum value to its meaning).',
  'A rule between fields is {kind: "condition", at, check, fields, level, description}. at is the Node path that holds the fields, with /* for each item of a repeated Node. fields are names inside at. A name that starts with / starts at the top. level: "warn" makes it only warn.',
  `check is one of ${Object.keys(RULE_COMPARISONS).join(', ')}, same_as, or points_to. The sentence reads first field, check, second field: {check: "on_or_after", fields: ["end", "start"]} means that end is on or after start. points_to takes the field, the list that it names, and the key inside its items.`,
  'For a field that is needed only in some cases use {kind: "needed_when", at, field, when, is: [values]}. Leave is out when any value counts.',
  `Only when none of these can say the rule, use the name of an own function as check. A function is {says, takes, check, examples}. says is the rule as one sentence. takes names the values in the order of fields. check is JSON Logic with {var: "name"} and only these operations: ${Object.keys(RULE_OPERATIONS).join(', ')}. sum takes a list and the key to add up. examples is {fits: [[values]], breaks: [[values]]}, with at least one of each, in the order of takes. T3X runs them first. A missing value never breaks a rule.`,
].join(' ');
