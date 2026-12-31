import { REPOSITORY_SEMANTIC_CONTENT_DOMAIN, type SemanticContent } from '@t3x-dev/core';
import {
  type AnyDB,
  findProjectFieldOrder,
  findWrittenFieldOrder,
  saveWrittenFieldOrder,
} from '@t3x-dev/storage';
import type { NodeSchema, SlotSchema } from '@t3x-dev/yschema';

/**
 * The order people wrote names in, kept as lists because stored State sorts its names and a JSONB
 * mapping does not keep them in order. It only changes how values are shown, never what is stored.
 */
export type FieldOrder = [name: string, inside?: FieldOrder][];

/** Stands for every item whose name is not listed, such as a new entry in a repeated part. */
const ANY_ITEM = '*';

type Mapping = Record<string, unknown>;
const isMapping = (value: unknown): value is Mapping =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export const entry = (name: string, inside: FieldOrder): FieldOrder[number] =>
  inside.length ? [name, inside] : [name];

/** Names of the first order, then what only the second one has. */
export function mergeFieldOrder(first: FieldOrder, second: FieldOrder): FieldOrder {
  const inside = new Map(second.map(([name, own = []]) => [name, own]));
  const known = new Set(first.map(([name]) => name));
  return [
    ...first.map(([name, own = []]) => entry(name, mergeFieldOrder(own, inside.get(name) ?? []))),
    ...second.filter(([name]) => !known.has(name)),
  ];
}

export function fieldOrderOfValue(value: unknown): FieldOrder {
  if (Array.isArray(value))
    return value.reduce<FieldOrder>(
      (order, item) => mergeFieldOrder(order, fieldOrderOfValue(item)),
      []
    );
  if (!isMapping(value)) return [];
  return Object.entries(value).map(([name, item]) => entry(name, fieldOrderOfValue(item)));
}

function fieldOrderOfSlot(slot: SlotSchema): FieldOrder {
  const properties = Object.entries(slot.properties ?? {}).map(([name, property]) =>
    entry(name, fieldOrderOfSlot(property))
  );
  return slot.items ? mergeFieldOrder(properties, fieldOrderOfSlot(slot.items)) : properties;
}

export function fieldOrderOfSchema(nodes: Record<string, NodeSchema>): FieldOrder {
  return Object.entries(nodes).map(([name, node]) => {
    if (node.value) return entry(name, fieldOrderOfSlot(node.value));
    const inside: FieldOrder = [
      ...Object.entries(node.slots ?? {}).map(([slot, spec]) =>
        entry(slot, fieldOrderOfSlot(spec))
      ),
      ...(node.children && node.children !== 'any' ? fieldOrderOfSchema(node.children) : []),
    ];
    return entry(name, node.repeated && inside.length ? [[ANY_ITEM, inside]] : inside);
  });
}

/** A template's own order: what its Schema lists, then what only its example has. */
export const fieldOrderOfTemplate = (template: {
  contribution: { nodes?: Record<string, NodeSchema> };
  starter?: unknown;
}): FieldOrder =>
  mergeFieldOrder(
    fieldOrderOfSchema(template.contribution.nodes ?? {}),
    fieldOrderOfValue(template.starter)
  );

export const inside = (order: FieldOrder, name: string): FieldOrder =>
  (order.find(([known]) => known === name) ?? order.find(([known]) => known === ANY_ITEM))?.[1] ??
  [];

/** The same value with its names in this order. Names it does not list keep their place after. */
export function orderValue<T>(value: T, order: FieldOrder): T {
  if (!order.length) return value;
  if (Array.isArray(value)) return value.map((item) => orderValue(item, order)) as T;
  if (!isMapping(value)) return value;
  const listed = order.map(([name]) => name).filter((name) => Object.hasOwn(value, name));
  const known = new Set(listed);
  return Object.fromEntries(
    [...listed, ...Object.keys(value).filter((name) => !known.has(name))].map((name) => [
      name,
      orderValue(value[name], inside(order, name)),
    ])
  ) as T;
}

type Tree = SemanticContent['trees'][number];
const orderTree = (tree: Tree, order: FieldOrder): Tree => ({
  ...tree,
  slots: orderValue(tree.slots, order),
  children: tree.children.map((child) => orderTree(child, inside(order, child.key))),
});

/** Children are a list, so their own order is already kept. Only the fields inside them move. */
export function orderContent<T extends Pick<SemanticContent, 'trees'>>(
  content: T,
  order: FieldOrder
): T {
  if (!order.length) return content;
  return {
    ...content,
    trees: content.trees.map((tree) => orderTree(tree, inside(order, tree.key))),
  };
}

/** A whole stored document, in either form. */
export function orderDocument(document: unknown, order: FieldOrder): unknown {
  if (!order.length || !isMapping(document)) return document;
  if (document.domain !== REPOSITORY_SEMANTIC_CONTENT_DOMAIN) return orderValue(document, order);
  const content = document.content as SemanticContent | undefined;
  return Array.isArray(content?.trees)
    ? { ...document, content: orderContent(content, order) }
    : document;
}

/** Every item of a repeated part has the same fields, so their orders count together. */
const ofAnyItem = (order: FieldOrder): FieldOrder =>
  order.reduce<FieldOrder>((all, [, own = []]) => mergeFieldOrder(all, own), []);

/** Names this order lists first, then the rest as they were. */
function byName<T>(
  items: Record<string, T>,
  order: FieldOrder,
  value: (item: T, name: string) => T
) {
  const names = order.map(([name]) => name).filter((name) => Object.hasOwn(items, name));
  return Object.fromEntries(
    [...new Set([...names, ...Object.keys(items)])].map((name) => [name, value(items[name]!, name)])
  );
}

function orderSlot(slot: SlotSchema, order: FieldOrder): SlotSchema {
  if (!order.length) return slot;
  return {
    ...slot,
    ...(slot.properties
      ? {
          properties: byName(slot.properties, order, (one, name) =>
            orderSlot(one, inside(order, name))
          ),
        }
      : {}),
    ...(slot.items ? { items: orderSlot(slot.items, order) } : {}),
  };
}

function orderNodes(
  nodes: Record<string, NodeSchema>,
  order: FieldOrder
): Record<string, NodeSchema> {
  return byName(nodes, order, (node, name) => {
    const own = inside(order, name);
    const at = node.repeated ? ofAnyItem(own) : own;
    if (!at.length) return node;
    return {
      ...node,
      ...(node.value ? { value: orderSlot(node.value, at) } : {}),
      ...(node.slots
        ? { slots: byName(node.slots, at, (slot, field) => orderSlot(slot, inside(at, field))) }
        : {}),
      ...(node.children && node.children !== 'any'
        ? { children: orderNodes(node.children, at) }
        : {}),
    };
  });
}

/** A Schema in the order of the content it describes. Its content sits under one of these roots. */
export function orderSchema<T extends object>(
  definition: T,
  order: FieldOrder,
  roots: readonly unknown[] = []
): T {
  const { nodes } = definition as { nodes?: Record<string, NodeSchema> };
  if (!order.length || !isMapping(nodes)) return definition;
  const under = roots.flatMap((root) =>
    typeof root === 'string' ? (order.find(([name]) => name === root)?.[1] ?? []) : []
  );
  return { ...definition, nodes: orderNodes(nodes, mergeFieldOrder(under, order)) };
}

/** What people wrote in this project, then what its template or Schema says. */
export async function readFieldOrder(db: AnyDB, projectId: string): Promise<FieldOrder> {
  const [written, provided] = await Promise.all([
    findWrittenFieldOrder(db, projectId),
    findProjectFieldOrder(db, projectId),
  ]);
  return mergeFieldOrder(asFieldOrder(written), asFieldOrder(provided));
}

const asFieldOrder = (stored: unknown): FieldOrder =>
  Array.isArray(stored) ? (stored as FieldOrder) : [];

/** The order in one Draft: its own edits first, then the project. */
export const draftFieldOrder = async (
  db: AnyDB,
  projectId: string,
  workspace: Record<string, unknown> | null | undefined
): Promise<FieldOrder> =>
  mergeFieldOrder(asFieldOrder(workspace?.fieldOrder), await readFieldOrder(db, projectId));

/** A Draft's order becomes the project's, in the transaction that commits its change. */
export async function commitFieldOrder(
  tx: AnyDB,
  projectId: string,
  written: unknown,
  { keepKnown = false }: { keepKnown?: boolean } = {}
): Promise<void> {
  const order = asFieldOrder(written);
  if (!order.length) return;
  const known = asFieldOrder(await findWrittenFieldOrder(tx, projectId, { lock: true }));
  await saveWrittenFieldOrder(
    tx,
    projectId,
    keepKnown ? mergeFieldOrder(known, order) : mergeFieldOrder(order, known)
  );
}

/** For pages and Markdown files, which people read from top to bottom. */
export async function arrangeAsWritten(db: AnyDB, projectId: string) {
  const order = await readFieldOrder(db, projectId);
  return (document: unknown) => orderDocument(document, order);
}
