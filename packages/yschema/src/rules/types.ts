import type { YValue } from '@t3x-dev/yops';

export type RuleType = 'string' | 'number' | 'integer' | 'boolean' | 'null' | 'array' | 'object';

/** An expression of an own function: a plain value, or one operation with its values. */
export type RuleExpression =
  | string
  | number
  | boolean
  | null
  | RuleExpression[]
  | { [operation: string]: RuleExpression };

/** A rule that people write themselves, as data. T3X runs it, and it always finishes. */
export interface RuleFunction {
  /** The rule as a sentence. It is shown when a value breaks the rule. */
  says: string;
  /** Names for the values that the function gets, in order. */
  takes: string[];
  check: RuleExpression;
  /** Values that fit and values that do not. T3X runs them before the function can be used. */
  examples?: { fits: YValue[][]; breaks: YValue[][] };
}

/** One condition between fields: the name of a comparison, `points_to`, or an own function. */
export type FieldRule = Record<string, string[]>;

/** What a part means. It is never checked. */
export interface Semantic {
  description?: string;
  /** Other words that people use for it. */
  synonyms?: string[];
  /** How to fill it in well. */
  instructions?: string;
  examples?: YValue[];
  /** What to ask when the value is missing. */
  ask?: string;
  /** Propose this part only when somebody talks about one of these things. */
  mentioned?: string[];
  /** The meaning of each choice of `enum`. */
  choices?: Record<string, string>;
}

/** Every word that refuses a value. The same words inside `warn` only tell about it. */
export interface RuleWords {
  type?: RuleType | RuleType[];
  enum?: YValue[];
  const?: YValue;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  minLength?: number;
  maxLength?: number;
  maxWords?: number;
  pattern?: string;
  format?: string;
  minItems?: number;
  maxItems?: number;
  uniqueItems?: boolean;
  /** The property that names an item. Every item has it, and no two items have the same one. */
  itemKey?: string;
  minProperties?: number;
  maxProperties?: number;
  propertyNames?: RuleSchema | boolean;
  required?: string[];
  rules?: FieldRule[];
  if?: RuleSchema | boolean;
  then?: RuleSchema | boolean;
  else?: RuleSchema | boolean;
  /** More schemas about the same value, such as a second `if`. */
  allOf?: (RuleSchema | boolean)[];
  additionalProperties?: RuleSchema | boolean;
}

/**
 * The form of a YSchema: official JSON Schema (2020-12) wherever it has a word, and the words
 * `rules`, `functions`, `itemKey`, `maxWords`, `warn` and `semantic` of T3X for the rest. Other
 * tools skip the words that they do not know, and check the official part.
 */
export interface RuleSchema extends RuleWords {
  $schema?: string;
  $id?: string;
  $comment?: string;
  title?: string;
  default?: YValue;
  properties?: Record<string, RuleSchema | boolean>;
  items?: RuleSchema | boolean;
  /** The rules that only warn. They never stop a commit. */
  warn?: RuleWords;
  semantic?: Semantic;
  /** Own functions, by name. They stand at the top of the schema. */
  functions?: Record<string, RuleFunction>;
}

export type RuleLevel = 'error' | 'warn';

export interface RuleFinding {
  level: RuleLevel;
  /** The word of the schema that is broken, or the name of the condition or own function. */
  word: string;
  /** Where the value is, as separate names, because a name can contain a slash. */
  at: string[];
  /** The same place as text, such as `days/2/date`. Empty for the whole document. */
  path: string;
  message: string;
  /** The limit that the schema sets. */
  expected?: YValue;
  /** The places that the rule reads, for a condition between fields. */
  fields?: string[];
}

export interface RuleResult {
  /** Whether no rule is broken. Warnings do not count. */
  fits: boolean;
  errors: RuleFinding[];
  warnings: RuleFinding[];
}
