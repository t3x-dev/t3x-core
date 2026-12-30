import type { NativeYOp as YOp } from '@t3x-dev/core';
import {
  parseNativeYOpsPath as parsePath,
  REPOSITORY_SEMANTIC_CONTENT_DOMAIN,
  type TreeNode,
} from '@t3x-dev/core';
import { applyDraftYOps, isMapping } from './document';
import { yValuesEqual } from './replay';
import type { DraftDocument } from './types';

type Mapping = { [key: string]: DraftDocument };
type Segment = ReturnType<typeof parsePath>[number];
type Fields = Record<string, unknown>;
type Node = { key: string; slots: Mapping; children: Node[] };
type StoredTrees = Mapping & { content: { trees: Node[] } };

const ENVELOPE_KEYS = new Set(['domain', 'version', 'content']);
const CONTENT_KEYS = new Set(['trees', 'relations']);
const NODE_KEYS = new Set(['key', 'slots', 'children']);
/** Edits to a whole field that keep it a field. */
const FIELD_EDITS = new Set(['append', 'sort', 'unique', 'unset', 'drop', 'assert']);

/** An edit that has no place in the document. Nothing is saved. */
export class DraftPlacementError extends TypeError {
  override name = 'DraftPlacementError';
}

const isNode = (value: unknown): value is Node =>
  isMapping(value as DraftDocument) &&
  typeof (value as TreeNode).key === 'string' &&
  isMapping((value as Mapping).slots) &&
  Array.isArray((value as TreeNode).children) &&
  (value as TreeNode).children.every(isNode);

/** The document is stored as trees, so its fields are not at the paths people write. */
function isStoredAsTrees(document: DraftDocument | undefined): document is StoredTrees {
  return (
    isMapping(document) &&
    document.domain === REPOSITORY_SEMANTIC_CONTENT_DOMAIN &&
    isMapping(document.content) &&
    Array.isArray(document.content.trees) &&
    document.content.trees.every(isNode)
  );
}

function nodeFields({ slots, children }: Node): Mapping {
  const fields = new Map<string, DraftDocument>(Object.entries(slots));
  for (const child of children) {
    if (fields.has(child.key))
      throw new DraftPlacementError(
        `Two entries share the name "${child.key}". Use the full stored path for this edit.`
      );
    fields.set(child.key, nodeFields(child));
  }
  return Object.fromEntries(fields);
}

/** The document as every page shows it, whichever way it is stored. */
export function writtenDocument(document: DraftDocument): DraftDocument {
  return isStoredAsTrees(document)
    ? Object.fromEntries(document.content.trees.map((tree) => [tree.key, nodeFields(tree)]))
    : document;
}

function toNode(key: string, value: Mapping): Node {
  const node: Node = { key, slots: {}, children: [] };
  const slots: [string, DraftDocument][] = [];
  for (const [name, item] of Object.entries(value)) {
    if (isMapping(item)) node.children.push(toNode(name, item));
    else slots.push([name, item]);
  }
  node.slots = Object.fromEntries(slots);
  return node;
}

const keySegment = (key: string) =>
  /^[A-Za-z0-9_.-]+$/.test(key) ? key : `"${key.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

const writeSegment = (segment: Segment) =>
  segment.type === 'key'
    ? keySegment(segment.value)
    : segment.type === 'index'
      ? `[${segment.value}]`
      : `[${segment.key}=${segment.value}]`;

const writePath = (segments: readonly Segment[]) => segments.map(writeSegment).join('/');

function nodeSegment(nodes: readonly Node[], index: number): string {
  const { key } = nodes[index]!;
  return /^[^/\]]+$/.test(key) && nodes.findIndex((node) => node.key === key) === index
    ? `[key=${key}]`
    : `[${index}]`;
}

/** The stored path of a place in an existing field, or null when it is not in one. */
function fieldPath(document: StoredTrees, segments: readonly Segment[]) {
  let nodes = document.content.trees;
  let path = 'content/trees';
  for (const [depth, segment] of segments.entries()) {
    if (segment.type !== 'key') return null;
    const node = nodes.findIndex(({ key }) => key === segment.value);
    if (node < 0) return null;
    path = `${path}/${nodeSegment(nodes, node)}`;
    const next = segments[depth + 1];
    if (next?.type !== 'key') return null;
    const { slots, children } = nodes[node]!;
    if (Object.hasOwn(slots, next.value))
      return {
        path: [path, 'slots', ...segments.slice(depth + 1).map(writeSegment)].join('/'),
        whole: depth + 2 === segments.length,
      };
    nodes = children;
    path = `${path}/children`;
  }
  return null;
}

/** The smallest stored edits that turn one entry into the given fields. */
function entryEdits(path: string, node: Node, after: Mapping): YOp[] {
  const edits: YOp[] = [];
  const dropped: number[] = [];
  for (const [key, value] of Object.entries(after)) {
    const slot = `${path}/slots/${keySegment(key)}`;
    const child = node.children.findIndex((entry) => entry.key === key);
    if (Object.hasOwn(node.slots, key)) {
      const before = node.slots[key]!;
      if (yValuesEqual(before, value)) continue;
      if (!isMapping(value) || isMapping(before)) {
        edits.push({ set: { path: slot, value } });
        continue;
      }
      edits.push({ unset: { path: slot } });
    } else if (child >= 0) {
      if (isMapping(value)) {
        const at = `${path}/children/${nodeSegment(node.children, child)}`;
        edits.push(...entryEdits(at, node.children[child]!, value));
        continue;
      }
      dropped.push(child);
    }
    edits.push(
      isMapping(value)
        ? { append: { path: `${path}/children`, value: toNode(key, value) } }
        : { set: { path: slot, value } }
    );
  }
  for (const key of Object.keys(node.slots))
    if (!Object.hasOwn(after, key))
      edits.push({ unset: { path: `${path}/slots/${keySegment(key)}` } });
  for (const [index, { key }] of node.children.entries())
    if (!Object.hasOwn(after, key)) dropped.push(index);
  // From the last one, so that positions stay right.
  for (const index of dropped.sort((a, b) => b - a))
    edits.push({ drop: { path: `${path}/children/${nodeSegment(node.children, index)}` } });
  return edits;
}

function documentEdits(document: StoredTrees, after: DraftDocument): YOp[] {
  if (!isMapping(after)) throw new DraftPlacementError('The document must keep its named entries.');
  const { trees } = document.content;
  const edits: YOp[] = [];
  for (const [key, value] of Object.entries(after)) {
    if (!isMapping(value))
      throw new DraftPlacementError(`"${key}" holds the whole document, so it needs named fields.`);
    const index = trees.findIndex((tree) => tree.key === key);
    edits.push(
      ...(index < 0
        ? [{ append: { path: 'content/trees', value: toNode(key, value) } }]
        : entryEdits(`content/trees/${nodeSegment(trees, index)}`, trees[index]!, value))
    );
  }
  for (let index = trees.length - 1; index >= 0; index--)
    if (!Object.hasOwn(after, trees[index]!.key))
      edits.push({ drop: { path: `content/trees/${nodeSegment(trees, index)}` } });
  return edits;
}

/** Start the path at the document's own name, which people often leave out. */
function fullPath(trees: readonly Node[], segments: Segment[], inside = false): Segment[] {
  const [first] = segments;
  if (!trees.length || trees.some(({ key }) => first?.type === 'key' && key === first.value))
    return segments;
  const names = Object.keys(nodeFields(trees[0]!));
  if (trees.length === 1 && (inside || (first?.type === 'key' && names.includes(first.value))))
    return [{ type: 'key', value: trees[0]!.key }, ...segments];
  const place = trees.length === 1 ? `"${trees[0]!.key}"` : 'this document';
  const entries = trees.length === 1 ? names : trees.map(({ key }) => key);
  throw new DraftPlacementError(
    `There is no "${writeSegment(first!)}" in ${place}. Nothing was saved. Its entries are: ${entries.slice(0, 30).join(', ') || 'none yet'}. ${trees.length === 1 ? `To add an entry, start the path with "${trees[0]!.key}/".` : ''}`.trim()
  );
}

/** An edit written with the stored layout, or one that clears a value no page shows. */
function usesStoredPath(document: StoredTrees, name: string, paths: Segment[][]) {
  return paths.some(([first, ...rest]) => {
    if (!first) return true;
    if (first.type !== 'key') return false;
    if (ENVELOPE_KEYS.has(first.value)) return true;
    return (
      (name === 'unset' || name === 'drop') &&
      rest.length === 0 &&
      Object.hasOwn(document, first.value)
    );
  });
}

/** The keys that an entry had and has, when an edit moves or renames it. */
export interface PlacedMove {
  from: string[];
  to: string[];
}

function placedMove(name: string, fields: Fields, full: readonly Segment[][]): PlacedMove[] {
  if (name !== 'move' && name !== 'rename') return [];
  const [from, to] = full.map((path) =>
    path.flatMap((segment) => (segment.type === 'key' ? [segment.value] : []))
  );
  // Only named entries keep an identity, not the items of a list.
  if (!from || full.some((path) => path.some(({ type }) => type !== 'key'))) return [];
  return [{ from, to: to ?? [...from.slice(0, -1), fields.to as string] }];
}

function placeOperation(
  document: StoredTrees,
  operation: YOp
): { operations: YOp[]; moves: PlacedMove[] } {
  const [name, fields] = Object.entries(operation)[0] as [string, Fields];
  // The target of a rename is a name, not a path.
  const named = ['path', 'from', ...(name === 'rename' || name === 'nest' ? [] : ['to'])].filter(
    (field) => typeof fields[field] === 'string'
  );
  const paths = named.map((field) => parsePath(fields[field] as string));
  if (!paths.length || usesStoredPath(document, name, paths))
    return { operations: [operation], moves: [] };

  const { trees } = document.content;
  const full = [fullPath(trees, paths[0]!)];
  const shortened = full[0]!.length !== paths[0]!.length;
  // The target of a move may be a new name beside the ones a document already has.
  for (const path of paths.slice(1))
    full.push(name === 'move' && trees.length > 1 ? path : fullPath(trees, path, shortened));
  const at = (written: readonly string[]) =>
    ({
      [name]: { ...fields, ...Object.fromEntries(named.map((field, i) => [field, written[i]])) },
    }) as unknown as YOp;

  // The edit must work on the document as people see it. Its messages then name their paths.
  const applied = applyDraftYOps(writtenDocument(document), [at(full.map(writePath))]);
  if (!applied.ok) throw new DraftPlacementError(applied.message);

  const moves = placedMove(name, fields, full);
  const stored = full.map((path) => fieldPath(document, path));
  if (stored.every((field) => field && (!field.whole || FIELD_EDITS.has(name))))
    return { operations: [at(stored.map((field) => field!.path))], moves };
  return { operations: documentEdits(document, applied.doc), moves };
}

/**
 * Place edits written with the paths that pages show, such as `trip_plan/trip.yaml/end`, where the
 * document stores those fields. A document that is not stored as trees needs no change.
 */
export function placeDraftOperations(document: DraftDocument, operations: readonly YOp[]): YOp[] {
  return placeDraftEdits(document, operations).operations;
}

/**
 * The same, with the moves that the stored edits can no longer express. A document that is not
 * stored as trees keeps its moves in the operations themselves.
 */
export function placeDraftEdits(
  document: DraftDocument,
  operations: readonly YOp[]
): { operations: YOp[]; moves: PlacedMove[] } {
  if (!isStoredAsTrees(document)) return { operations: [...operations], moves: [] };
  const placed: YOp[] = [];
  const moves: PlacedMove[] = [];
  let current: DraftDocument = document;
  for (const operation of operations) {
    const placing = isStoredAsTrees(current)
      ? placeOperation(current, operation)
      : { operations: [operation], moves: [] };
    const edits = placing.operations;
    moves.push(...placing.moves);
    placed.push(...edits);
    const applied = applyDraftYOps(current, edits);
    if (!applied.ok) throw new DraftPlacementError(applied.message);
    current = applied.doc;
  }
  assertNoHiddenEdit(document, current);
  return { operations: placed, moves };
}

/** Values beside the stored trees. No page, export or check reads them. */
function hiddenValues(document: DraftDocument): Map<string, DraftDocument> {
  const hidden = new Map<string, DraftDocument>();
  const collect = (value: DraftDocument, known: ReadonlySet<string>, path: string) => {
    if (!isMapping(value)) return;
    for (const [key, item] of Object.entries(value))
      if (!known.has(key)) hidden.set(`${path}${keySegment(key)}`, item);
  };
  const visit = (nodes: DraftDocument | undefined, path: string) => {
    if (!Array.isArray(nodes)) return;
    for (const [index, node] of nodes.entries()) {
      if (!isMapping(node)) continue;
      const at = `${path}/${typeof node.key === 'string' ? `[key=${node.key}]` : `[${index}]`}`;
      collect(node, NODE_KEYS, `${at}/`);
      visit(node.children, `${at}/children`);
    }
  };
  if (isMapping(document) && document.domain === REPOSITORY_SEMANTIC_CONTENT_DOMAIN) {
    collect(document, ENVELOPE_KEYS, '');
    const { content } = document;
    if (isMapping(content)) {
      collect(content, CONTENT_KEYS, 'content/');
      visit(content.trees, 'content/trees');
    }
  }
  return hidden;
}

/** Refuse an edit whose value nobody would ever see. */
export function assertNoHiddenEdit(before: DraftDocument, after: DraftDocument): void {
  const known = hiddenValues(before);
  for (const [path, value] of hiddenValues(after)) {
    const earlier = known.get(path);
    if (earlier !== undefined && yValuesEqual(earlier, value)) continue;
    throw new DraftPlacementError(
      `"${path}" is outside the document, so no page would show this value. Nothing was saved. Use the path that the State page shows.`
    );
  }
}

export interface WrittenChange {
  path: string;
  before?: DraftDocument;
  after?: DraftDocument;
}

/**
 * What changed, at the paths that pages show. Null when the document is not stored as trees,
 * because its stored paths are already the ones people write.
 */
export function writtenChanges(
  before: DraftDocument,
  after: DraftDocument
): WrittenChange[] | null {
  if (!isStoredAsTrees(before) && !isStoredAsTrees(after)) return null;
  const compare = (
    left: DraftDocument | undefined,
    right: DraftDocument | undefined,
    path: string
  ): WrittenChange[] => {
    if (yValuesEqual(left, right)) return [];
    if (!isMapping(left) || !isMapping(right))
      return [
        {
          path,
          ...(left === undefined ? {} : { before: left }),
          ...(right === undefined ? {} : { after: right }),
        },
      ];
    return [...new Set([...Object.keys(right), ...Object.keys(left)])].flatMap((key) =>
      compare(
        Object.hasOwn(left, key) ? left[key] : undefined,
        Object.hasOwn(right, key) ? right[key] : undefined,
        path ? `${path}/${keySegment(key)}` : keySegment(key)
      )
    );
  };
  return compare(writtenDocument(before), writtenDocument(after), '');
}
