import type { SchemaPreparationPreview, TransitionProtocolValue } from '@t3x-dev/api-client';
import { isItemKey } from '@t3x-dev/yschema/names';
import { draftPathSegment, isSemanticEnvelope } from '@/domain/workspaces/draftStructure';
import { editablePreparationCommand, type PreparationChange } from './SchemaPreparationFields';

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

/** What the schema says about the field or section at a logical path. */
export function preparationDefinition(
  schema: SchemaPreparationPreview['schema'],
  parts: readonly string[],
  section = false
): Record<string, unknown> | undefined {
  let children = record(schema.nodes);
  let definition: Record<string, unknown> = {};
  for (let index = 0; index < parts.length; index++) {
    definition = record(children[parts[index]!]);
    if (!Object.keys(definition).length) return;
    if (definition.repeated && index < parts.length - 1) index++;
    if (index === parts.length - 2 && !section) {
      const key = parts.at(-1)!;
      return record(
        record(definition.slots)[key] ?? record(record(definition.children)[key]).value
      );
    }
    children = record(definition.children);
  }
  // A top-level single value, such as `kind`, is a slot of the document root.
  return !section && parts.length === 1 ? record(definition.value) : definition;
}

/** Follows the keys of a structured document to one node and the place it is stored at. */
export function semanticNode(trees: readonly unknown[], keys: readonly string[]) {
  let nodes = trees;
  let node: Record<string, unknown> | undefined;
  let path = '';
  let listPath = 'content/trees';
  for (const key of keys) {
    const index = nodes.findIndex((item) => record(item).key === key);
    if (index < 0) return; // Do not guess a missing semantic ancestor.
    node = record(nodes[index]);
    path = `${listPath}/[${index}]`;
    nodes = Array.isArray(node.children) ? node.children : [];
    listPath = `${path}/children`;
  }
  return node && { node, path, listPath };
}

/** Resolve validation's logical path to an explicit edit in the original document. */
export function requiredContentChange(
  data: SchemaPreparationPreview,
  issue: SchemaPreparationPreview['issues'][number]
): PreparationChange | undefined {
  const nodeMissing = issue.code === 'REQUIRED_NODE_MISSING';
  if (!nodeMissing && !['REQUIRED_SLOT_MISSING', 'DEFAULT_REQUIRES_APPROVAL'].includes(issue.code))
    return;
  const parts = issue.path.split('/');
  if (!parts.length || parts.some((part) => !isItemKey(part))) return;
  const definition = preparationDefinition(data.schema, parts, nodeMissing);
  if (!definition) return;
  const defaultValue = definition.default ?? definition.const;
  const value = nodeMissing ? {} : defaultValue !== undefined ? defaultValue : '';
  const logical = [data.rootKey, ...parts];
  let path = logical.map(draftPathSegment).join('/');
  let change: PreparationChange;
  if (isSemanticEnvelope(data.after)) {
    const parent = semanticNode(data.after.content.trees, logical.slice(0, -1));
    if (!parent) return;
    change = nodeMissing
      ? editablePreparationCommand({
          kind: 'append',
          path: parent.listPath,
          value: { key: parts.at(-1)!, slots: {}, children: [] },
        })
      : editablePreparationCommand({
          kind: 'set',
          path: `${parent.path}/slots/${draftPathSegment(parts.at(-1)!)}`,
          value: value as TransitionProtocolValue,
        });
  } else {
    // The empty document has no root yet. Create only the explicitly requested node.
    if (nodeMissing && parts.length === 1 && !Object.hasOwn(record(data.after), data.rootKey)) {
      path = draftPathSegment(data.rootKey);
      change = editablePreparationCommand({ kind: 'set', path, value: { [parts[0]]: {} } });
    } else {
      change = editablePreparationCommand({
        kind: 'set',
        path,
        value: value as TransitionProtocolValue,
      });
    }
  }
  if (!nodeMissing && defaultValue === undefined) {
    const type = definition.type;
    change.value.type =
      type === 'number' || type === 'integer'
        ? 'number'
        : type === 'boolean'
          ? 'boolean'
          : type === 'object'
            ? 'object'
            : type === 'array'
              ? 'array'
              : 'text';
  }
  change.id = `required-content:${issue.path}`;
  return change;
}
