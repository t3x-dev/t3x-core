import type { YValue } from '@t3x-dev/yops';
import type {
  ConditionRuleSchema,
  NeededWhenRuleSchema,
  NodeSchema,
  PromptContract,
  PromptNodeContract,
  PromptRelationTypeContract,
  PromptSlotContract,
  SchemaMode,
  SlotSchema,
  YSchema,
  YSchemaKey,
  YSchemaPath,
} from './types';

function isRecord(value: YValue): value is Record<string, YValue> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function cloneYValue<T extends YValue>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => cloneYValue(item)) as T;
  }
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, cloneYValue(item)])
    ) as T;
  }
  return value;
}

function slotPath(
  nodePath: YSchemaPath,
  repeated: boolean | undefined,
  slotKey: YSchemaKey
): string {
  return repeated ? `${nodePath}/*/${slotKey}` : `${nodePath}/${slotKey}`;
}

function buildPromptSlot(
  nodePath: YSchemaPath,
  repeated: boolean | undefined,
  slotKey: YSchemaKey,
  slot: SlotSchema
): PromptSlotContract {
  const promptSlot: PromptSlotContract = {
    path: slotPath(nodePath, repeated, slotKey),
    key: slotKey,
  };

  if (slot.type !== undefined) promptSlot.type = slot.type;
  if (slot.enum !== undefined) promptSlot.enum = slot.enum.map((value) => cloneYValue(value));
  if (slot.const !== undefined) promptSlot.const = cloneYValue(slot.const);
  if (slot.default !== undefined) promptSlot.default = cloneYValue(slot.default);
  if (slot.description !== undefined) promptSlot.description = slot.description;
  if (slot.contentGuidance !== undefined) promptSlot.contentGuidance = slot.contentGuidance;
  if (slot.synonyms !== undefined) promptSlot.synonyms = [...slot.synonyms];
  if (slot.mentioned !== undefined) promptSlot.mentioned = [...slot.mentioned];
  if (slot.choices !== undefined) promptSlot.choices = { ...slot.choices };
  if (slot.warn !== undefined) promptSlot.warn = structuredClone(slot.warn);
  if (slot.contentKind !== undefined) promptSlot.contentKind = slot.contentKind;
  if (slot.examples !== undefined) {
    promptSlot.examples = slot.examples.map((value) => cloneYValue(value));
  }
  if (slot.minimum !== undefined) promptSlot.minimum = slot.minimum;
  if (slot.maximum !== undefined) promptSlot.maximum = slot.maximum;
  if (slot.minLength !== undefined) promptSlot.minLength = slot.minLength;
  if (slot.maxLength !== undefined) promptSlot.maxLength = slot.maxLength;
  if (slot.maxWords !== undefined) promptSlot.maxWords = slot.maxWords;
  if (slot.pattern !== undefined) promptSlot.pattern = slot.pattern;
  if (slot.format !== undefined) promptSlot.format = slot.format;
  if (slot.provenanceRequired !== undefined) {
    promptSlot.provenanceRequired = slot.provenanceRequired;
  }
  if (slot.gapQuestion !== undefined) promptSlot.gapQuestion = slot.gapQuestion;
  if (slot.yopsHint !== undefined) promptSlot.yopsHint = { ...slot.yopsHint };
  if (slot.items !== undefined) promptSlot.items = structuredClone(slot.items);
  if (slot.itemKey !== undefined) promptSlot.itemKey = slot.itemKey;
  if (slot.properties !== undefined) promptSlot.properties = structuredClone(slot.properties);
  if (slot.requiredProperties !== undefined) {
    promptSlot.requiredProperties = [...slot.requiredProperties];
  }

  return promptSlot;
}

function buildPromptNode(
  path: YSchemaPath,
  node: NodeSchema,
  mode: SchemaMode | undefined
): PromptNodeContract {
  const promptNode: PromptNodeContract = {
    path,
    slots: Object.entries(node.slots ?? {}).map(([slotKey, slot]) =>
      buildPromptSlot(path, node.repeated, slotKey, slot)
    ),
  };

  if (node.contentKind !== undefined) promptNode.contentKind = node.contentKind;
  if (mode !== undefined) promptNode.mode = mode;
  if (node.repeated !== undefined) promptNode.repeated = node.repeated;
  if (node.required !== undefined) promptNode.required = node.required;
  if (node.description !== undefined) promptNode.description = node.description;
  if (node.contentGuidance !== undefined) promptNode.contentGuidance = node.contentGuidance;
  if (node.synonyms !== undefined) promptNode.synonyms = [...node.synonyms];
  if (node.mentioned !== undefined) promptNode.mentioned = [...node.mentioned];
  if (node.warn !== undefined) promptNode.warn = structuredClone(node.warn);
  if (node.value !== undefined) {
    const key = path.split('/').at(-1) as YSchemaKey;
    promptNode.value = { ...buildPromptSlot(path, false, key, node.value), path };
  }
  if (node.requiredSlots !== undefined) promptNode.requiredSlots = [...node.requiredSlots];

  return promptNode;
}

function collectPromptNodes(
  nodes: Record<YSchemaKey, NodeSchema>,
  parentPath?: YSchemaPath,
  parentMode?: SchemaMode
): PromptNodeContract[] {
  const promptNodes: PromptNodeContract[] = [];

  for (const [nodeKey, node] of Object.entries(nodes)) {
    const path = parentPath === undefined ? nodeKey : `${parentPath}/${nodeKey}`;
    const mode = node.mode ?? parentMode;
    promptNodes.push(buildPromptNode(path, node, mode));

    if (node.children !== undefined && node.children !== 'any') {
      promptNodes.push(...collectPromptNodes(node.children, path, mode));
    }
  }

  return promptNodes;
}

function buildPromptRelationTypes(
  relationTypes: YSchema['relationTypes']
): PromptRelationTypeContract[] | undefined {
  if (relationTypes === undefined) return undefined;

  return Object.entries(relationTypes).map(([type, relationType]) => {
    const promptRelationType: PromptRelationTypeContract = {
      type,
      from: relationType.from,
      to: relationType.to,
    };

    if (relationType.description !== undefined) {
      promptRelationType.description = relationType.description;
    }
    if (relationType.contentGuidance !== undefined) {
      promptRelationType.contentGuidance = relationType.contentGuidance;
    }
    if (relationType.acyclic !== undefined) promptRelationType.acyclic = relationType.acyclic;

    return promptRelationType;
  });
}

export function generatePromptContract(schema: YSchema): PromptContract {
  const contract: PromptContract = {
    schemaName: schema.name,
    nodes: collectPromptNodes(schema.nodes, undefined, schema.mode),
  };

  if (schema.version !== undefined) contract.schemaVersion = schema.version;
  if (schema.description !== undefined) contract.description = schema.description;

  const relationTypes = buildPromptRelationTypes(schema.relationTypes);
  if (relationTypes !== undefined) contract.relationTypes = relationTypes;

  const conditions = (schema.rules ?? []).filter(
    (rule): rule is ConditionRuleSchema | NeededWhenRuleSchema =>
      'kind' in rule && rule.kind !== 'required_relation'
  );
  if (conditions.length) contract.conditions = structuredClone(conditions);
  const functions = Object.entries(schema.functions ?? {});
  if (functions.length) {
    contract.functions = Object.fromEntries(
      functions.map(([name, { says, takes }]) => [name, { says, takes: [...takes] }])
    );
  }

  return contract;
}
