import type { YValue } from '@t3x-dev/yops';
import { checkRules } from '../rules/check';
import { translateYSchema } from '../rules/translate';
import type { RuleFinding } from '../rules/types';
import { valueAt } from '../rules/values';
import {
  CONTENT_PATH_RE,
  ITEM_KEY_PATTERN,
  isItemKey,
  isSchemaKey,
  RELATION_TYPE_RE,
  SCHEMA_PATH_RE,
} from './names';
import type {
  FixProposal,
  NodeSchema,
  ProvenanceRef,
  RequiredRelationRuleSchema,
  SchemaMode,
  SlotSchema,
  SlotType,
  ValidationError,
  ValidationErrorCode,
  ValidationGap,
  ValidationGapCode,
  ValidationInput,
  ValidationLocation,
  ValidationResult,
  ValidationWarning,
  YSchema,
  YSchemaKey,
  YSchemaPath,
  YSchemaRelation,
} from './types';

interface ValidationState {
  schema: YSchema;
  /** Mode of the part of the document being checked. */
  mode: SchemaMode;
  tree: YValue;
  errors: ValidationError[];
  gaps: ValidationGap[];
  fixes: FixProposal[];
  warnings: ValidationWarning[];
  fixIds: Set<string>;
  provenanceByPath: NonNullable<ValidationInput['provenanceByPath']>;
}

interface RelationEdge {
  from: YSchemaPath;
  to: YSchemaPath;
}

function isMapping(value: YValue | undefined): value is Record<string, YValue> {
  return (
    value !== undefined && value !== null && typeof value === 'object' && !Array.isArray(value)
  );
}

function hasOwnField(record: object, field: string): boolean {
  return Object.hasOwn(record, field);
}

function getOwnValue(record: Record<string, YValue>, field: string): YValue | undefined {
  return hasOwnField(record, field) ? record[field] : undefined;
}

function getOwnNode(
  record: Record<YSchemaKey, NodeSchema> | undefined,
  field: string
): NodeSchema | undefined {
  return record !== undefined && hasOwnField(record, field) ? record[field] : undefined;
}

function actualType(value: YValue): SlotType {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'number';
  if (typeof value === 'object') return 'object';
  if (typeof value === 'boolean') return 'boolean';
  return 'string';
}

function resolvePath(root: YValue, path: YSchemaPath): YValue | undefined {
  if (!CONTENT_PATH_RE.test(path)) return undefined;
  let current: YValue | undefined = root;
  for (const segment of path.split('/')) {
    if (!isMapping(current)) return undefined;
    current = getOwnValue(current, segment);
  }
  return current;
}

function joinPath(path: YSchemaPath, key: YSchemaKey): YSchemaPath {
  return `${path}/${key}`;
}

function pathSlug(path: YSchemaPath): string {
  return path.replace(/\//g, '-');
}

function pushError(
  state: ValidationState,
  code: ValidationErrorCode,
  path: ValidationLocation,
  message: string,
  details?: Record<string, unknown>
): void {
  if (state.mode === 'free') {
    state.warnings.push({ code, path, message });
    return;
  }
  const error: ValidationError = { code, path, message };
  if (details !== undefined) error.details = details;
  state.errors.push(error);
}

function pushGap(
  state: ValidationState,
  code: ValidationGapCode,
  path: YSchemaPath,
  message: string,
  options: {
    gapQuestion?: string;
    fixIds?: string[];
    details?: Record<string, unknown>;
  } = {}
): void {
  if (state.mode === 'free') {
    state.warnings.push({ code, path, message });
    return;
  }
  const gap: ValidationGap = { code, path, message };
  if (options.gapQuestion !== undefined) gap.gapQuestion = options.gapQuestion;
  if (options.fixIds !== undefined) gap.fixIds = options.fixIds;
  if (options.details !== undefined) gap.details = options.details;
  state.gaps.push(gap);
}

function addFix(state: ValidationState, fix: FixProposal): void {
  if (state.mode === 'free' || state.fixIds.has(fix.id)) return;
  state.fixIds.add(fix.id);
  state.fixes.push(fix);
}

function addDefaultFix(
  state: ValidationState,
  slotKey: YSchemaKey,
  slotPath: YSchemaPath,
  slot: SlotSchema,
  code: string
): string {
  const id = `set-${pathSlug(slotPath)}-default`;
  addFix(state, {
    id,
    code,
    path: slotPath,
    title: `Use default ${slotKey}`,
    applyMode: 'automatic_after_review',
    ops: [
      {
        set: {
          path: slotPath,
          value: slot.default as YValue,
        },
      },
    ],
  });
  return id;
}

function addDefineFix(state: ValidationState, path: YSchemaPath): string {
  const id = `define-${pathSlug(path)}`;
  addFix(state, {
    id,
    code: 'REQUIRED_NODE_MISSING',
    path,
    title: 'Create required node',
    applyMode: 'requires_user_input',
    ops: [{ define: { path } }],
  });
  return id;
}

function hasAcceptedEvidence(refs: ProvenanceRef[] | undefined): boolean {
  if (refs === undefined) return false;
  return refs.some((ref) => {
    if (ref.origin === 'user_evidence') {
      return Boolean(ref.sourceId || ref.turnHash || ref.quote || ref.approved);
    }
    if (ref.origin === 'ai_paraphrase_approved') return ref.approved === true;
    if (ref.origin === 'schema_default') return ref.approved === true;
    return false;
  });
}

function resolveNodeSchema(schema: YSchema, path: YSchemaPath): NodeSchema | undefined {
  if (!SCHEMA_PATH_RE.test(path)) return undefined;
  const segments = path.split('/');
  let current: NodeSchema | undefined = getOwnNode(schema.nodes, segments[0] as string);
  for (const segment of segments.slice(1)) {
    if (current === undefined || current.children === undefined || current.children === 'any') {
      return undefined;
    }
    current = getOwnNode(current.children, segment);
  }
  return current;
}

function validateNodeSchemaShape(
  state: ValidationState,
  nodePath: YSchemaPath,
  node: NodeSchema
): void {
  const slots = node.slots ?? {};
  for (const slotKey of Object.keys(slots)) {
    if (!isSchemaKey(slotKey)) {
      pushError(
        state,
        'INVALID_SCHEMA',
        `${nodePath}/${slotKey}`,
        `Schema slot key "${slotKey}" is invalid.`
      );
    }
  }

  for (const requiredSlot of node.requiredSlots ?? []) {
    if (!isSchemaKey(requiredSlot)) {
      pushError(
        state,
        'INVALID_SCHEMA',
        `${nodePath}/${requiredSlot}`,
        `requiredSlots entry "${requiredSlot}" is invalid.`
      );
    } else if (!hasOwnField(slots, requiredSlot)) {
      pushError(
        state,
        'INVALID_SCHEMA',
        `${nodePath}/${requiredSlot}`,
        `requiredSlots entry "${requiredSlot}" is not declared in slots.`
      );
    }
  }

  if (node.repeated === true && node.children !== undefined) {
    pushError(
      state,
      'INVALID_SCHEMA',
      nodePath,
      `${nodePath} cannot combine repeated with children.`
    );
  }

  if (node.children !== undefined && node.children !== 'any') {
    for (const [childKey, child] of Object.entries(node.children)) {
      if (!isSchemaKey(childKey)) {
        pushError(
          state,
          'INVALID_SCHEMA',
          joinPath(nodePath, childKey),
          `Schema child key "${childKey}" is invalid.`
        );
      }
      validateNodeSchemaShape(state, joinPath(nodePath, childKey), child);
    }
  }
}

function validateRelationEndpointSchema(
  state: ValidationState,
  relationType: YSchemaKey,
  side: 'from' | 'to',
  pattern: string
): void {
  if (pattern.includes('*') && !pattern.endsWith('/*')) {
    pushError(
      state,
      'INVALID_SCHEMA',
      '$relations',
      `relationTypes.${relationType}.${side} endpoint "${pattern}" must be a path or path/*.`,
      { relationType, side, pattern }
    );
    return;
  }

  const repeated = pattern.endsWith('/*');
  const nodePath = repeated ? pattern.slice(0, -2) : pattern;
  if (!SCHEMA_PATH_RE.test(nodePath)) {
    pushError(
      state,
      'INVALID_SCHEMA',
      '$relations',
      `relationTypes.${relationType}.${side} endpoint "${pattern}" is invalid.`,
      { relationType, side, pattern }
    );
    return;
  }

  const node = resolveNodeSchema(state.schema, nodePath);
  if (node === undefined) {
    pushError(
      state,
      'INVALID_SCHEMA',
      '$relations',
      `relationTypes.${relationType}.${side} endpoint "${pattern}" does not resolve to a node.`,
      { relationType, side, pattern }
    );
    return;
  }

  if (repeated && node.repeated !== true) {
    pushError(
      state,
      'INVALID_SCHEMA',
      '$relations',
      `relationTypes.${relationType}.${side} endpoint "${pattern}" requires a repeated node.`,
      { relationType, side, pattern }
    );
  }
}

function validateSchemaShape(state: ValidationState): void {
  for (const [nodeKey, node] of Object.entries(state.schema.nodes)) {
    if (!isSchemaKey(nodeKey)) {
      pushError(state, 'INVALID_SCHEMA', nodeKey, `Schema node key "${nodeKey}" is invalid.`);
    }
    validateNodeSchemaShape(state, nodeKey, node);
  }
  for (const [relationType, relationTypeSchema] of Object.entries(
    state.schema.relationTypes ?? {}
  )) {
    if (!RELATION_TYPE_RE.test(relationType)) {
      pushError(
        state,
        'INVALID_SCHEMA',
        '$relations',
        `Relation type "${relationType}" is invalid.`
      );
    }
    validateRelationEndpointSchema(state, relationType, 'from', relationTypeSchema.from);
    validateRelationEndpointSchema(state, relationType, 'to', relationTypeSchema.to);
  }
}

export function resolveSchemaMode(schema: Pick<YSchema, 'mode' | 'strict'>): SchemaMode {
  return schema.mode ?? (schema.strict === true ? 'strict' : 'guided');
}

const CODES: Record<string, ValidationErrorCode> = {
  type: 'INVALID_TYPE',
  enum: 'INVALID_ENUM',
  const: 'INVALID_CONST',
  minimum: 'INVALID_RANGE',
  maximum: 'INVALID_RANGE',
  minLength: 'INVALID_LENGTH',
  maxLength: 'INVALID_LENGTH',
  maxWords: 'INVALID_LENGTH',
  minItems: 'INVALID_LENGTH',
  maxItems: 'INVALID_LENGTH',
  // Saved checks know a closed list of codes, and a format is a named pattern.
  pattern: 'INVALID_PATTERN',
  format: 'INVALID_PATTERN',
  itemKey: 'INVALID_REPEATED_ITEM_KEY',
  propertyNames: 'INVALID_REPEATED_ITEM_KEY',
};

type Part = { node: NodeSchema } | { slot: SlotSchema };

/** The declared part at a place of a document. */
function partAt(schema: YSchema, at: readonly string[]): Part | undefined {
  let part: Part | undefined = { node: { children: schema.nodes } };
  let entry = false;
  for (const name of at) {
    if (part === undefined) return undefined;
    if ('slot' in part) {
      const { items, properties }: SlotSchema = part.slot;
      const next: SlotSchema | undefined =
        items ?? (properties && hasOwnField(properties, name) ? properties[name] : undefined);
      part = next && { slot: next };
      continue;
    }
    const node: NodeSchema = part.node;
    if (node.repeated && !entry) {
      entry = true;
      continue;
    }
    entry = false;
    const child: NodeSchema | undefined =
      node.children === 'any' ? undefined : getOwnNode(node.children, name);
    const slot: SlotSchema | undefined =
      node.slots && hasOwnField(node.slots, name) ? node.slots[name] : undefined;
    part = child ? (child.value ? { slot: child.value } : { node: child }) : slot && { slot };
  }
  return part;
}

/** What a saved check tells about a broken value: its type, its size, or the value itself. */
function actualOf(code: ValidationErrorCode, word: string, value: YValue): YValue {
  if (code === 'INVALID_TYPE') return actualType(value);
  if (code !== 'INVALID_LENGTH') return value;
  if (Array.isArray(value)) return value.length;
  const text = String(value);
  return word === 'maxWords' ? (text.match(/\S+/g)?.length ?? 0) : [...text].length;
}

/** Turns what the rules found into the errors, gaps and warnings that T3X saves with a commit. */
function reportFindings(state: ValidationState, findings: RuleFinding[]): void {
  for (const finding of findings) {
    const { at, word, message, expected } = finding;
    const path = finding.path || '$root';
    // A missing value has its own way of being solved: fill it in, or take the default.
    state.mode = finding.level === 'warn' ? 'free' : 'strict';
    const part = partAt(state.schema, at);
    if (word === 'required') {
      if (part && 'node' in part) {
        const fixId = addDefineFix(state, path);
        pushGap(state, 'REQUIRED_NODE_MISSING', path, message, { fixIds: [fixId] });
        continue;
      }
      const slot = part?.slot;
      if (slot?.default === undefined) {
        pushGap(state, 'REQUIRED_SLOT_MISSING', path, message, { gapQuestion: slot?.gapQuestion });
        continue;
      }
      const code = 'DEFAULT_REQUIRES_APPROVAL';
      const fixId = addDefaultFix(state, at.at(-1)!, path, slot, code);
      pushGap(state, code, path, `${path} can use a schema default after review.`, {
        gapQuestion: slot.gapQuestion,
        fixIds: [fixId],
      });
      continue;
    }
    if (word === 'additionalProperties') {
      if (state.mode === 'free') state.warnings.push({ code: 'UNDECLARED_FIELD', path, message });
      else pushError(state, at.length > 1 ? 'UNEXPECTED_SLOT' : 'UNEXPECTED_NODE', path, message);
      continue;
    }
    const code = CODES[word] ?? 'RULE_BROKEN';
    const value = at.length ? valueAt(state.tree, at.join('/')) : state.tree;
    pushError(state, code, path, message, {
      ...(code === 'RULE_BROKEN' ? { rule: word } : {}),
      ...(expected === undefined ? {} : { expected }),
      ...(finding.fields ? { fields: finding.fields } : {}),
      ...(value === undefined ? {} : { actual: actualOf(code, word, value) }),
    });
    if (code === 'INVALID_ENUM' && part && 'slot' in part && part.slot.default !== undefined) {
      addDefaultFix(state, at.at(-1)!, path, part.slot, code);
    }
  }
}

/** What depends on more than the document: defaults that can be taken, and sources. */
function validateContext(
  state: ValidationState,
  schema: NodeSchema,
  value: YValue | undefined,
  path: YSchemaPath,
  mode: SchemaMode,
  broken: ReadonlySet<string>
): void {
  if (!isMapping(value)) return;
  const at = (name: string) => (path ? joinPath(path, name) : name);
  const slots: [string, SlotSchema, SchemaMode][] = Object.entries(schema.slots ?? {}).map(
    ([name, slot]) => [name, slot, mode]
  );
  for (const [name, node] of Object.entries(
    schema.children === 'any' ? {} : (schema.children ?? {})
  )) {
    const inner = node.mode ?? mode;
    if (node.value) slots.push([name, node.value, inner]);
    else if (node.repeated) {
      const entries = getOwnValue(value, name);
      if (!isMapping(entries)) continue;
      for (const [entry, item] of Object.entries(entries)) {
        validateContext(state, node, item, joinPath(at(name), entry), inner, broken);
      }
    } else validateContext(state, node, getOwnValue(value, name), at(name), inner, broken);
  }
  for (const [name, slot, slotMode] of slots) {
    state.mode = slotMode;
    const slotPath = at(name);
    if (getOwnValue(value, name) === undefined) {
      if (slot.default !== undefined) {
        addDefaultFix(state, name, slotPath, slot, 'OPTIONAL_DEFAULT');
      }
    } else if (
      slot.provenanceRequired === true &&
      !broken.has(slotPath) &&
      !hasAcceptedEvidence(state.provenanceByPath[slotPath])
    ) {
      pushGap(
        state,
        'REQUIRED_EVIDENCE_MISSING',
        slotPath,
        `${slotPath} needs accepted source evidence.`,
        { gapQuestion: slot.gapQuestion }
      );
    }
  }
}

export function relationEndpointMatches(pattern: string, path: YSchemaPath): boolean {
  const patternSegments = pattern.split('/');
  const pathSegments = path.split('/');
  if (patternSegments.length !== pathSegments.length) return false;
  return patternSegments.every(
    (segment, index) => segment === '*' || segment === pathSegments[index]
  );
}

function relationKey(relation: YSchemaRelation): string {
  return `${relation.type}\u0000${relation.from}\u0000${relation.to}`;
}

function pushRelationError(
  state: ValidationState,
  code: ValidationErrorCode,
  message: string,
  details?: Record<string, unknown>
): void {
  pushError(state, code, '$relations', message, details);
}

function findCycle(edges: RelationEdge[]): YSchemaPath[] | undefined {
  const adjacency = new Map<YSchemaPath, YSchemaPath[]>();
  for (const edge of edges) {
    const targets = adjacency.get(edge.from) ?? [];
    targets.push(edge.to);
    adjacency.set(edge.from, targets);
    if (!adjacency.has(edge.to)) adjacency.set(edge.to, []);
  }

  const visiting = new Set<YSchemaPath>();
  const visited = new Set<YSchemaPath>();
  const stack: YSchemaPath[] = [];

  const visit = (node: YSchemaPath): YSchemaPath[] | undefined => {
    if (visiting.has(node)) {
      const start = stack.indexOf(node);
      return [...stack.slice(start), node];
    }
    if (visited.has(node)) return undefined;

    visiting.add(node);
    stack.push(node);
    for (const next of adjacency.get(node) ?? []) {
      const cycle = visit(next);
      if (cycle !== undefined) return cycle;
    }
    stack.pop();
    visiting.delete(node);
    visited.add(node);
    return undefined;
  };

  for (const node of adjacency.keys()) {
    const cycle = visit(node);
    if (cycle !== undefined) return cycle;
  }
  return undefined;
}

function validateRelations(state: ValidationState, relations: YSchemaRelation[]): void {
  const relationTypes = state.schema.relationTypes ?? {};
  const seen = new Set<string>();
  const acyclicEdges = new Map<YSchemaKey, RelationEdge[]>();

  relations.forEach((relation, index) => {
    const relationType = relationTypes[relation.type];
    if (relationType === undefined) {
      pushRelationError(
        state,
        'INVALID_RELATION_TYPE',
        `Relation type "${relation.type}" is not declared.`,
        {
          index,
          relation,
        }
      );
      return;
    }

    const endpoints: Array<['from' | 'to', YSchemaPath, string]> = [
      ['from', relation.from, relationType.from],
      ['to', relation.to, relationType.to],
    ];
    let structurallyValid = true;
    for (const [side, endpoint, pattern] of endpoints) {
      if (!CONTENT_PATH_RE.test(endpoint)) {
        pushRelationError(
          state,
          'INVALID_RELATION_ENDPOINT',
          `${side} endpoint "${endpoint}" is invalid.`,
          {
            index,
            side,
            endpoint,
          }
        );
        structurallyValid = false;
        continue;
      }
      if (resolvePath(state.tree, endpoint) === undefined) {
        pushRelationError(
          state,
          'BROKEN_RELATION_ENDPOINT',
          `${side} endpoint "${endpoint}" does not exist.`,
          {
            index,
            side,
            endpoint,
          }
        );
        structurallyValid = false;
      }
      if (!relationEndpointMatches(pattern, endpoint)) {
        pushRelationError(
          state,
          'RELATION_ENDPOINT_MISMATCH',
          `${side} endpoint "${endpoint}" does not match ${pattern}.`,
          {
            index,
            side,
            endpoint,
            pattern,
          }
        );
        structurallyValid = false;
      }
    }

    if (relation.from === relation.to) {
      pushRelationError(
        state,
        'SELF_RELATION',
        `Relation "${relation.type}" cannot point to itself.`,
        {
          index,
          relation,
        }
      );
    }

    const key = relationKey(relation);
    if (seen.has(key)) {
      pushRelationError(state, 'DUPLICATE_RELATION', `Relation "${relation.type}" is duplicated.`, {
        index,
        relation,
      });
      structurallyValid = false;
    } else {
      seen.add(key);
    }

    if (
      structurallyValid &&
      relationType.acyclic === true &&
      !seenDuplicateBefore(relation, relations, index)
    ) {
      const edges = acyclicEdges.get(relation.type) ?? [];
      edges.push({ from: relation.from, to: relation.to });
      acyclicEdges.set(relation.type, edges);
    }
  });

  for (const [type, edges] of acyclicEdges) {
    const cycle = findCycle(edges);
    if (cycle !== undefined) {
      pushRelationError(state, 'RELATION_CYCLE', `Relation type "${type}" must be acyclic.`, {
        type,
        cycle,
      });
    }
  }
}

function isRequiredRelationRule(rule: unknown): rule is RequiredRelationRuleSchema {
  return (
    rule !== null &&
    typeof rule === 'object' &&
    hasOwnField(rule, 'kind') &&
    (rule as { kind?: unknown }).kind === 'required_relation'
  );
}

function validateRequiredRelationRule(
  state: ValidationState,
  rule: RequiredRelationRuleSchema,
  relations: YSchemaRelation[]
): void {
  const satisfied = relations.some(
    (relation) =>
      relation.type === rule.relationType &&
      relationEndpointMatches(rule.from, relation.from) &&
      relationEndpointMatches(rule.to, relation.to)
  );
  if (satisfied) return;

  pushRelationError(
    state,
    'REQUIRED_RELATION_MISSING',
    `Rule "${rule.id}" requires a ${rule.relationType} relation from ${rule.from} to ${rule.to}.`,
    {
      ruleId: rule.id,
      relationType: rule.relationType,
      from: rule.from,
      to: rule.to,
    }
  );
}

function validateRules(state: ValidationState, relations: YSchemaRelation[]): void {
  for (const rule of state.schema.rules ?? []) {
    if (isRequiredRelationRule(rule)) {
      validateRequiredRelationRule(state, rule, relations);
    }
  }
}

function seenDuplicateBefore(
  relation: YSchemaRelation,
  relations: YSchemaRelation[],
  index: number
): boolean {
  const key = relationKey(relation);
  return relations.slice(0, index).some((candidate) => relationKey(candidate) === key);
}

function gapRank(code: ValidationGapCode): number {
  switch (code) {
    case 'REQUIRED_NODE_MISSING':
      return 0;
    case 'REQUIRED_SLOT_MISSING':
      return 1;
    case 'DEFAULT_REQUIRES_APPROVAL':
      return 2;
    case 'REQUIRED_EVIDENCE_MISSING':
      return 3;
    case 'USER_CHOICE_REQUIRED':
      return 4;
    case 'USER_INPUT_REQUIRED':
      return 5;
  }
}

function compareGaps(left: ValidationGap, right: ValidationGap): number {
  const rankDelta = gapRank(left.code) - gapRank(right.code);
  if (rankDelta !== 0) return rankDelta;
  return left.path.localeCompare(right.path);
}

export function validateTree(input: ValidationInput): ValidationResult {
  const state: ValidationState = {
    schema: input.schema,
    // Definition problems block in every mode.
    mode: 'strict',
    tree: input.tree,
    errors: [],
    gaps: [],
    fixes: [],
    warnings: [],
    fixIds: new Set(),
    provenanceByPath: input.provenanceByPath ?? {},
  };

  validateSchemaShape(state);

  const { errors, warnings } = checkRules(translateYSchema(input.schema).schema, input.tree);
  reportFindings(state, [...errors, ...warnings]);
  const broken = new Set(
    errors.flatMap(({ at }) => at.map((_, index) => at.slice(0, index + 1).join('/')))
  );
  const mode = resolveSchemaMode(input.schema);
  validateContext(state, { children: input.schema.nodes }, input.tree, '', mode, broken);
  // Links between parts block, unless the whole schema is open.
  state.mode = mode;

  const relations = input.relations ?? [];
  validateRelations(state, relations);
  validateRules(state, relations);

  return {
    valid: state.errors.length === 0,
    ready: state.errors.length === 0 && state.gaps.length === 0,
    errors: state.errors,
    gaps: [...state.gaps].sort(compareGaps),
    fixes: state.fixes,
    ...(state.warnings.length > 0 ? { warnings: state.warnings } : {}),
  };
}
