import type { YOp as GenericYOp, YValue } from '@t3x-dev/yops';
import type { RuleFunction } from '../rules/types';

export type YSchemaKey = string;
export type YSchemaPath = string;
export type RelationEndpointPattern = string;
export type ValidationLocation = YSchemaPath | '$relations';

export type ContentKind = 'prose' | 'structured';

export type SlotType = 'string' | 'number' | 'integer' | 'boolean' | 'array' | 'object' | 'null';

export interface YOpsHint {
  preferredOp?: 'define' | 'set' | 'populate' | 'append';
  path?: YSchemaPath;
  slot?: YSchemaKey;
}

/** The limits of a value that can also only warn. */
export type SlotLimits = Pick<
  SlotSchema,
  | 'enum'
  | 'const'
  | 'minimum'
  | 'maximum'
  | 'minLength'
  | 'maxLength'
  | 'maxWords'
  | 'pattern'
  | 'format'
>;

/** What a part means, beside its description, guidance, examples and question. Never checked. */
export interface SemanticWords {
  /** Other words that people use for it. */
  synonyms?: string[];
  /** Propose this part only when somebody talks about one of these things. */
  mentioned?: string[];
  /** The meaning of each allowed value. */
  choices?: Record<string, string>;
}

export interface SlotSchema extends SemanticWords {
  type?: SlotType;
  enum?: YValue[];
  const?: YValue;
  default?: YValue;
  description?: string;
  contentGuidance?: string;
  examples?: YValue[];
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  format?: string;
  maxWords?: number;
  gapQuestion?: string;
  contentKind?: ContentKind;
  provenanceRequired?: boolean;
  yopsHint?: YOpsHint;
  /** Contract for every item of an `array` value. */
  items?: SlotSchema;
  /** Property that identifies an item. It is required and must be unique in the list. */
  itemKey?: string;
  /** Contracts for the properties of an `object` value. Names may use any case. */
  properties?: Record<string, SlotSchema>;
  requiredProperties?: string[];
  /** Limits that only warn. They never stop a commit. */
  warn?: SlotLimits;
}

/**
 * What happens to content that does not match the schema.
 * - `strict`: undeclared fields, wrong values and missing required content all block.
 * - `guided`: undeclared fields are allowed and listed as warnings; the rest blocks.
 * - `free`: nothing blocks; mismatches with declared fields are listed as warnings.
 */
export type SchemaMode = 'strict' | 'guided' | 'free';

export interface NodeSchema extends Omit<SemanticWords, 'choices'> {
  /** What is expected and only warns when it is missing: this part, or some of its slots. */
  warn?: { required?: boolean; requiredSlots?: YSchemaKey[] };
  /** Overrides the mode for this node and everything inside it. */
  mode?: SchemaMode;
  required?: boolean;
  contentKind?: ContentKind;
  repeated?: boolean;
  description?: string;
  contentGuidance?: string;
  /** The node is one value, such as `kind: Deployment`, instead of a group of slots. */
  value?: SlotSchema;
  requiredSlots?: YSchemaKey[];
  slots?: Record<YSchemaKey, SlotSchema>;
  children?: Record<YSchemaKey, NodeSchema> | 'any';
}

export interface RelationTypeSchema {
  from: RelationEndpointPattern;
  to: RelationEndpointPattern;
  description?: string;
  contentGuidance?: string;
  acyclic?: boolean;
}

export interface ReservedRuleSchema {
  id: string;
  description?: string;
}

export interface RequiredRelationRuleSchema {
  id: string;
  kind: 'required_relation';
  relationType: YSchemaKey;
  from: RelationEndpointPattern;
  to: RelationEndpointPattern;
  description?: string;
}

interface PlacedRule {
  id: string;
  /** The part that the rule stands in, such as `trip` or `days/*`. Leave it out for the top. */
  at?: string;
  /** `warn` only tells about a broken rule. Without it, a broken rule stops a commit. */
  level?: 'warn';
  description?: string;
}

/** A condition between fields: a comparison, `points_to`, or an own function of the schema. */
export interface ConditionRuleSchema extends PlacedRule {
  kind: 'condition';
  check: string;
  /** Places inside `at`. A place that starts with a slash starts at the top of the document. */
  fields: string[];
}

/** A field that is needed only when another field is filled in, or has one of some values. */
export interface NeededWhenRuleSchema extends PlacedRule {
  kind: 'needed_when';
  field: YSchemaKey;
  when: YSchemaKey;
  is?: YValue[];
}

export type YSchemaRuleSchema =
  | ReservedRuleSchema
  | RequiredRelationRuleSchema
  | ConditionRuleSchema
  | NeededWhenRuleSchema;

export interface YSchema {
  yschema: '0.1';
  name: string;
  version?: string | number;
  description?: string;
  /** Same as `mode: strict` when true and `mode: guided` when false or omitted. */
  strict?: boolean;
  mode?: SchemaMode;
  nodes: Record<YSchemaKey, NodeSchema>;
  relationTypes?: Record<YSchemaKey, RelationTypeSchema>;
  rules?: YSchemaRuleSchema[];
  /** Own functions, by name. A rule of the kind `condition` uses them. */
  functions?: Record<string, RuleFunction>;
}

export interface YSchemaRelation {
  from: YSchemaPath;
  to: YSchemaPath;
  type: YSchemaKey;
}

export interface RelateYOp {
  relate: YSchemaRelation;
}

export interface UnrelateYOp {
  unrelate: YSchemaRelation;
}

export type YSchemaFixOp = GenericYOp | RelateYOp | UnrelateYOp;

export interface PromptContract {
  schemaName: string;
  schemaVersion?: string | number;
  description?: string;
  nodes: PromptNodeContract[];
  relationTypes?: PromptRelationTypeContract[];
  /** Conditions between fields. */
  conditions?: (ConditionRuleSchema | NeededWhenRuleSchema)[];
  /** What each own function says, without its code. */
  functions?: Record<string, Pick<RuleFunction, 'says' | 'takes'>>;
}

export interface PromptNodeContract extends Omit<SemanticWords, 'choices'> {
  warn?: NodeSchema['warn'];
  path: YSchemaPath;
  contentKind?: ContentKind;
  /** Set only where the node or its parent chooses a mode explicitly. */
  mode?: SchemaMode;
  repeated?: boolean;
  required?: boolean;
  description?: string;
  contentGuidance?: string;
  requiredSlots?: YSchemaKey[];
  /** Present when the node is one value instead of a group of slots. */
  value?: PromptSlotContract;
  slots: PromptSlotContract[];
}

export interface PromptSlotContract extends SemanticWords {
  warn?: SlotLimits;
  path: YSchemaPath;
  key: YSchemaKey;
  type?: SlotType;
  enum?: YValue[];
  const?: YValue;
  default?: YValue;
  description?: string;
  contentGuidance?: string;
  contentKind?: ContentKind;
  examples?: YValue[];
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  maxWords?: number;
  pattern?: string;
  format?: string;
  provenanceRequired?: boolean;
  gapQuestion?: string;
  yopsHint?: YOpsHint;
  items?: SlotSchema;
  itemKey?: string;
  properties?: Record<string, SlotSchema>;
  requiredProperties?: string[];
}

export interface PromptRelationTypeContract {
  type: YSchemaKey;
  from: RelationEndpointPattern;
  to: RelationEndpointPattern;
  description?: string;
  contentGuidance?: string;
  acyclic?: boolean;
}

export type ValidationErrorCode =
  | 'INVALID_KEY'
  | 'INVALID_PATH'
  | 'INVALID_TYPE'
  | 'INVALID_ENUM'
  | 'INVALID_CONST'
  | 'INVALID_RANGE'
  | 'INVALID_LENGTH'
  | 'INVALID_PATTERN'
  | 'INVALID_REPEATED_ITEM_KEY'
  | 'INVALID_RELATION_TYPE'
  | 'INVALID_RELATION_ENDPOINT'
  | 'BROKEN_RELATION_ENDPOINT'
  | 'RELATION_ENDPOINT_MISMATCH'
  | 'SELF_RELATION'
  | 'DUPLICATE_RELATION'
  | 'RELATION_CYCLE'
  | 'REQUIRED_RELATION_MISSING'
  | 'UNEXPECTED_NODE'
  | 'UNEXPECTED_SLOT'
  | 'RULE_BROKEN'
  | 'INVALID_SCHEMA';

export type ValidationGapCode =
  | 'REQUIRED_NODE_MISSING'
  | 'REQUIRED_SLOT_MISSING'
  | 'REQUIRED_EVIDENCE_MISSING'
  | 'DEFAULT_REQUIRES_APPROVAL'
  | 'USER_CHOICE_REQUIRED'
  | 'USER_INPUT_REQUIRED';

export interface ValidationError {
  code: ValidationErrorCode;
  path: ValidationLocation;
  message: string;
  details?: Record<string, unknown>;
}

export interface ValidationGap {
  code: ValidationGapCode;
  path: YSchemaPath;
  message: string;
  gapQuestion?: string;
  fixIds?: string[];
  details?: Record<string, unknown>;
}

/** A broken rule that only warns, or a mismatch the active mode allows. Never affects `valid` or `ready`. */
export interface ValidationWarning {
  code: 'UNDECLARED_FIELD' | ValidationErrorCode | ValidationGapCode;
  path: ValidationLocation;
  message: string;
}

export interface FixProposal {
  id: string;
  code: string;
  path: ValidationLocation;
  title: string;
  description?: string;
  applyMode: 'automatic_after_review' | 'requires_user_choice' | 'requires_user_input';
  ops?: YSchemaFixOp[];
  choices?: Array<{
    label: string;
    value?: YValue | YSchemaRelation;
    ops: YSchemaFixOp[];
  }>;
}

export interface ValidationResult {
  valid: boolean;
  ready: boolean;
  errors: ValidationError[];
  gaps: ValidationGap[];
  fixes: FixProposal[];
  /** Present only when a value breaks a rule that does not stop a commit. */
  warnings?: ValidationWarning[];
}

export interface ProvenanceRef {
  origin:
    | 'user_evidence'
    | 'schema_default'
    | 'ai_paraphrase_approved'
    | 'system_generated'
    | 'unschematized';
  sourceId?: string;
  turnHash?: string;
  quote?: string;
  approved?: boolean;
}

export type ProvenanceIndex = Record<YSchemaPath, ProvenanceRef[]>;

export interface ValidationInput {
  tree: YValue;
  relations?: YSchemaRelation[];
  schema: YSchema;
  provenanceByPath?: ProvenanceIndex;
}
