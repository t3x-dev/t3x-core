import type { YValue } from '../types';
import { fieldStep, itemStep, type Place } from './place';
import { type Fields, nameOfValue, type Scalar, setField } from './value';

/**
 * One thing of a document while steps are done. The id stays when the thing gets another value,
 * name or place, so two changes can be lined up. It exists only in memory and is never saved.
 */
export interface Node {
  id: string;
  content: Scalar | Map<string, Node> | Node[];
  /** For a list: the field that names its items, from the schema. */
  key?: string;
}

export interface ItemKeys {
  /** The field that names the items of the list at this place, from the schema. */
  itemKey?: (list: Place) => string | undefined;
}

export interface Tracked extends ItemKeys {
  root: Node;
  newId: () => string;
}

export function track(value: YValue, options: ItemKeys = {}, lane = ''): Tracked {
  let count = 0;
  const document = { itemKey: options.itemKey, newId: () => `${lane}${count++}` } as Tracked;
  document.root = makeNode(document, value, '');
  return document;
}

/** The same things with the same ids. New things get ids of their own lane. */
export function copyTracked({ root, itemKey }: Tracked, lane: string): Tracked {
  let count = 0;
  const copy = (node: Node): Node => ({
    ...node,
    content: isSection(node)
      ? new Map([...node.content].map(([name, child]) => [name, copy(child)]))
      : isList(node)
        ? node.content.map(copy)
        : node.content,
  });
  return { root: copy(root), itemKey, newId: () => `${lane}${count++}` };
}

export const isSection = (node: Node): node is Node & { content: Map<string, Node> } =>
  node.content instanceof Map;
export const isList = (node: Node): node is Node & { content: Node[] } =>
  Array.isArray(node.content);
export const isSingle = (node: Node): node is Node & { content: Scalar } =>
  !isSection(node) && !isList(node);

export function toValue(node: Node): YValue {
  if (isList(node)) return node.content.map(toValue);
  if (!isSection(node)) return node.content as Scalar;
  const fields: Fields = {};
  for (const [name, child] of node.content) setField(fields, name, toValue(child));
  return fields;
}

/** What names an item: the key field of the list, or the item itself when it is a single value. */
export function itemName(item: Node, field: string | undefined): Scalar | undefined {
  const named = field === undefined ? item : isSection(item) ? item.content.get(field) : undefined;
  return named && isSingle(named) ? named.content : undefined;
}

/** The names of all items, or nothing when an item has none or shares it. */
export function itemNames({ content, key }: Node & { content: Node[] }): string[] | undefined {
  const names = content.map((item) => {
    const value = itemName(item, key);
    return value === undefined ? undefined : itemStep({ field: key ?? null, value });
  });
  return names.every((name) => name !== undefined) && new Set(names).size === names.length
    ? names
    : undefined;
}

export function makeNode(document: Tracked, value: YValue, place: Place): Node {
  const node: Node = { id: document.newId(), content: null };
  fill(document, node, value, place);
  return node;
}

/**
 * Gives a thing a new value. A field or an item that is still there by its name stays the same
 * thing, so writing a whole section again is not the same as removing what is in it.
 */
export function fill(document: Tracked, node: Node, value: YValue, place: Place) {
  const write = (old: Node | undefined, item: YValue, step: string | number) => {
    const here = `${place}/${step}`;
    if (!old) return makeNode(document, item, here);
    fill(document, old, item, here);
    return old;
  };
  if (Array.isArray(value)) {
    const old = isList(node) ? node.content : [];
    if (!isList(node)) node.key = document.itemKey?.(place);
    const field = node.key;
    const named = itemNames({ ...node, content: old });
    const left = new Map(old.map((item, index) => [named?.[index] ?? index, item]));
    node.content = value.map((item, index) => {
      const name = nameOfValue(item, field);
      const step = name === undefined ? index : itemStep({ field: field ?? null, value: name });
      // Without names, the number is only safe when no item was added or removed.
      const match = named ? step : old.length === value.length ? index : undefined;
      const same = match === undefined ? undefined : left.get(match);
      if (match !== undefined) left.delete(match);
      return write(same, item, step);
    });
  } else if (value !== null && typeof value === 'object') {
    const old = isSection(node) ? node.content : new Map<string, Node>();
    node.content = new Map(
      Object.keys(value).map((name) => [name, write(old.get(name), value[name]!, fieldStep(name))])
    );
    node.key = undefined;
  } else {
    node.content = value;
    node.key = undefined;
  }
}
