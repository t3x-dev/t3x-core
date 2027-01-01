import {
  createRepositorySemanticState,
  type ProposalGenerationDraftV1,
  REPOSITORY_SEMANTIC_CONTENT_DOMAIN,
  REPOSITORY_SEMANTIC_CONTENT_VERSION,
  repositorySemanticYSchemaTree,
} from '@t3x-dev/core';
import {
  generatePromptContract,
  ITEM_KEY_PATTERN,
  type NodeSchema,
  type PromptContract,
  type SchemaMode,
  type SlotSchema,
  validateTree,
  type YSchema,
} from '@t3x-dev/yschema';
import { schemaRootKeyFromBinding } from './yschema-registry';

const LIMITS = [
  'minimum',
  'maximum',
  'minLength',
  'maxLength',
  'maxWords',
  'pattern',
  'format',
  'provenanceRequired',
] as const;
const MEANING = [
  'synonyms',
  'contentGuidance',
  'examples',
  'gapQuestion',
  'mentioned',
  'choices',
] as const;

/** The chosen attributes that are set, or nothing. */
function picked<T extends object, K extends keyof T>(
  value: T,
  keys: readonly K[]
): Pick<T, K> | undefined {
  const found = keys.filter((key) => value[key] !== undefined);
  return found.length
    ? (Object.fromEntries(found.map((key) => [key, value[key]])) as Pick<T, K>)
    : undefined;
}

export interface SemanticSchemaLayoutSlot {
  key: string;
  required: boolean;
  type?: string;
  enum?: unknown[];
  const?: unknown;
  description?: string;
  /** The limits of the value. What `warn` holds never stops a commit. */
  limits?: Pick<SlotSchema, (typeof LIMITS)[number]>;
  warn?: SlotSchema['warn'] | { required: true };
  /** What the field means. It helps to fill it in, and is never checked. */
  meaning?: Pick<SlotSchema, (typeof MEANING)[number]>;
  items?: SlotSchema;
  itemKey?: string;
  properties?: Record<string, SlotSchema>;
  requiredProperties?: string[];
}

export interface SemanticSchemaLayoutNode {
  /** YSchema node path, e.g. "requirements" or "summary/details". */
  node: string;
  /** YOps path of the tree node that represents this schema node. */
  path: string;
  required: boolean;
  repeated: boolean;
  /** Repeated nodes only: each item is one child tree at this path. */
  itemPath?: string;
  /** Where this node's (or each item's) slots live. */
  slotsPath: string;
  slots: SemanticSchemaLayoutSlot[];
  /** Present when the schema chooses a mode for this node or a parent. */
  mode?: SchemaMode;
  meaning?: Pick<NodeSchema, 'synonyms' | 'contentGuidance' | 'mentioned'>;
  /** Child trees beyond the declared schema nodes are allowed. */
  openChildren?: true;
  description?: string;
}

/**
 * Exact t3x.dev/semantic-content placement of a bound YSchema: one root tree keyed by
 * rootKey, schema nodes as its child trees, and repeated items as child trees of their node.
 */
export interface SemanticSchemaLayout {
  schema: 't3x.dev/semantic-schema-layout/v1';
  rootKey: string;
  rootPath: string;
  itemKeyPattern: string;
  /** Single-value nodes at the top of the schema, stored as slots of the root tree. */
  slotsPath?: string;
  slots?: SemanticSchemaLayoutSlot[];
  nodes: SemanticSchemaLayoutNode[];
  /** Rules between fields. Those with the level `warn` never stop a commit. */
  conditions?: PromptContract['conditions'];
  /** What the own functions in `conditions` say. */
  functions?: PromptContract['functions'];
}

const ITEM_KEY_PLACEHOLDER = '<item_key>';

function layoutSlot(
  key: string,
  slot: SlotSchema,
  required: boolean,
  expected = false
): SemanticSchemaLayoutSlot {
  const limits = picked(slot, LIMITS);
  const meaning = picked(slot, MEANING);
  const warn = { ...slot.warn, ...(expected ? { required: true as const } : {}) };
  return {
    key,
    required,
    ...(slot.type ? { type: slot.type } : {}),
    ...(slot.enum ? { enum: slot.enum } : {}),
    ...(slot.const !== undefined ? { const: slot.const } : {}),
    ...(slot.description ? { description: slot.description } : {}),
    ...(limits ? { limits } : {}),
    ...(Object.keys(warn).length ? { warn } : {}),
    ...(meaning ? { meaning } : {}),
    ...(slot.items ? { items: slot.items } : {}),
    ...(slot.itemKey ? { itemKey: slot.itemKey } : {}),
    ...(slot.properties ? { properties: slot.properties } : {}),
    ...(slot.requiredProperties ? { requiredProperties: slot.requiredProperties } : {}),
  };
}

function valueSlots(nodes: Record<string, NodeSchema>): SemanticSchemaLayoutSlot[] {
  return Object.entries(nodes).flatMap(([key, node]) =>
    node.value ? [layoutSlot(key, node.value, node.required === true)] : []
  );
}

function layoutNodes(
  nodes: Record<string, NodeSchema>,
  parentNode: string,
  parentPath: string,
  parentMode?: SchemaMode
): SemanticSchemaLayoutNode[] {
  return Object.entries(nodes).flatMap(([key, node]) => {
    if (node.value) return [];
    const nodePath = parentNode ? `${parentNode}/${key}` : key;
    const path = `${parentPath}/children/[key=${key}]`;
    const repeated = node.repeated === true;
    const itemPath = repeated ? `${path}/children/[key=${ITEM_KEY_PLACEHOLDER}]` : undefined;
    const mode = node.mode ?? parentMode;
    const requiredSlots = new Set(node.requiredSlots ?? []);
    const expectedSlots = new Set(node.warn?.requiredSlots ?? []);
    const meaning = picked(node, ['synonyms', 'contentGuidance', 'mentioned']);
    const entry: SemanticSchemaLayoutNode = {
      node: nodePath,
      path,
      required: node.required === true,
      repeated,
      ...(itemPath ? { itemPath } : {}),
      slotsPath: `${itemPath ?? path}/slots`,
      slots: [
        ...Object.entries(node.slots ?? {}).map(([slotKey, slot]) =>
          layoutSlot(slotKey, slot, requiredSlots.has(slotKey), expectedSlots.has(slotKey))
        ),
        ...(node.children && node.children !== 'any' ? valueSlots(node.children) : []),
      ],
      ...(mode ? { mode } : {}),
      ...(node.children === 'any' ? { openChildren: true as const } : {}),
      ...(node.description ? { description: node.description } : {}),
      ...(meaning ? { meaning } : {}),
    };
    const children =
      node.children && node.children !== 'any'
        ? layoutNodes(node.children, nodePath, path, mode)
        : [];
    return [entry, ...children];
  });
}

/** Layout for the Workspace's single schema binding, using the same root key as Review. */
export function workspaceSemanticSchemaLayout(
  workspace: Record<string, unknown>,
  schema: YSchema
): SemanticSchemaLayout {
  const bindings = Array.isArray(workspace.schemaBindings) ? workspace.schemaBindings : [];
  return semanticSchemaLayout(schema, schemaRootKeyFromBinding(bindings[0]));
}

export function semanticSchemaLayout(schema: YSchema, rootKey: string): SemanticSchemaLayout {
  const rootPath = `content/trees/[key=${rootKey}]`;
  const slots = valueSlots(schema.nodes);
  const { conditions, functions } = generatePromptContract(schema);
  return {
    schema: 't3x.dev/semantic-schema-layout/v1',
    rootKey,
    rootPath,
    itemKeyPattern: ITEM_KEY_PATTERN,
    ...(slots.length ? { slotsPath: `${rootPath}/slots`, slots } : {}),
    nodes: layoutNodes(schema.nodes, '', rootPath, schema.mode),
    ...(conditions ? { conditions } : {}),
    ...(functions ? { functions } : {}),
  };
}

export interface SemanticLayoutIssue {
  code: string;
  path: string;
  message: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Include the transport fields in the replayable first action without changing its empty Base. */
export function prepareGeneratedSemanticDraft(draft: ProposalGenerationDraftV1, before: unknown) {
  const empty = isRecord(before) && Object.keys(before).length === 0;
  const existing =
    isRecord(before) &&
    before.domain === REPOSITORY_SEMANTIC_CONTENT_DOMAIN &&
    before.version === REPOSITORY_SEMANTIC_CONTENT_VERSION;
  if (!empty) return { draft, requireEnvelope: existing };

  const operations = draft.changes.flatMap((change) => change.operations);
  const writesSemanticContent = operations.some((operation) => {
    if (!isRecord(operation)) return false;
    const set = operation.set;
    return (
      (isRecord(set) &&
        ((set.path === 'domain' && set.value === REPOSITORY_SEMANTIC_CONTENT_DOMAIN) ||
          (set.path === 'content' && isRecord(set.value) && Array.isArray(set.value.trees)))) ||
      Object.values(operation).some(
        (payload) =>
          isRecord(payload) &&
          typeof payload.path === 'string' &&
          (payload.path === 'content/trees' || payload.path.startsWith('content/trees/'))
      )
    );
  });
  if (!writesSemanticContent) return { draft, requireEnvelope: false };

  const sets = new Set(
    operations.flatMap((operation) =>
      isRecord(operation) && isRecord(operation.set) ? [operation.set.path] : []
    )
  );
  const bootstrap = [
    { set: { path: 'domain', value: REPOSITORY_SEMANTIC_CONTENT_DOMAIN } },
    { set: { path: 'version', value: REPOSITORY_SEMANTIC_CONTENT_VERSION } },
    { set: { path: 'content', value: { trees: [], relations: [] } } },
  ].filter((operation) => !sets.has(operation.set.path));
  const changes = draft.changes.map((change, index) => {
    const normalized = change.operations.map((operation) => {
      if (!isRecord(operation) || !isRecord(operation.set)) return operation;
      const { path, value } = operation.set;
      if (
        path !== 'content' ||
        !isRecord(value) ||
        !Array.isArray(value.trees) ||
        Object.hasOwn(value, 'relations')
      )
        return operation;
      return { set: { path, value: { ...value, relations: [] } } };
    });
    return {
      ...change,
      operations: index === 0 ? [...bootstrap, ...normalized] : normalized,
    };
  });
  return { draft: { ...draft, changes }, requireEnvelope: true };
}

export function generatedSemanticEnvelopeIssue(document: unknown): SemanticLayoutIssue | undefined {
  try {
    if (
      !isRecord(document) ||
      document.domain !== REPOSITORY_SEMANTIC_CONTENT_DOMAIN ||
      document.version !== REPOSITORY_SEMANTIC_CONTENT_VERSION
    )
      throw new TypeError('Keep the versioned semantic-content document envelope.');
    createRepositorySemanticState(document.content as never);
  } catch (error) {
    return {
      code: 'INVALID_SEMANTIC_CONTENT',
      path: 'content',
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Structural issues of a semantic-content document against its layout: exactly one root tree,
 * and the root validated by YSchema. A schema that states its mode applies it to generated and
 * hand-written content alike. An older schema without one keeps the strict check for generated
 * content, so it cannot silently ignore misplaced nodes. Gaps are not issues; drafts may be partial.
 */
export function semanticLayoutIssues(
  document: unknown,
  schema: YSchema,
  rootKey: string
): SemanticLayoutIssue[] {
  if (!isRecord(document) || document.domain !== 't3x.dev/semantic-content') return [];
  let state: ReturnType<typeof createRepositorySemanticState>;
  try {
    state = createRepositorySemanticState(document.content as never);
  } catch (error) {
    return [
      {
        code: 'INVALID_SEMANTIC_CONTENT',
        path: 'content',
        message: error instanceof Error ? error.message : String(error),
      },
    ];
  }
  const trees = (document.content as { trees: { key: string }[] }).trees;
  const issues: SemanticLayoutIssue[] = trees
    .filter((tree) => tree.key !== rootKey)
    .map((tree) => ({
      code: 'UNEXPECTED_ROOT_TREE',
      path: `content/trees/[key=${tree.key}]`,
      message: `content/trees may hold only the ${rootKey} root tree; place this node at its schemaLayout position inside content/trees/[key=${rootKey}].`,
    }));
  const roots = trees.filter((tree) => tree.key === rootKey).length;
  if (roots !== 1) {
    issues.push({
      code: 'ROOT_TREE_COUNT',
      path: 'content/trees',
      message: `content/trees must contain exactly one ${rootKey} root tree; found ${roots}.`,
    });
    return issues;
  }
  const result = validateTree({
    tree: repositorySemanticYSchemaTree(state, rootKey),
    schema: schema.mode === undefined ? { ...schema, strict: true } : schema,
  });
  for (const error of result.errors) {
    issues.push({
      code: error.code,
      path: `${rootKey}/${error.path}`,
      message: error.message,
    });
  }
  return issues;
}

/** Issues present after an edit that were not already present before it. */
export function newSemanticLayoutIssues(
  before: unknown,
  after: unknown,
  schema: YSchema,
  rootKey: string
): SemanticLayoutIssue[] {
  const key = (issue: SemanticLayoutIssue) => `${issue.code}\u0000${issue.path}`;
  const existing = new Set(semanticLayoutIssues(before, schema, rootKey).map(key));
  return semanticLayoutIssues(after, schema, rootKey).filter((issue) => !existing.has(key(issue)));
}
