import {
  isYOpsStep,
  type NativeYValue,
  parseNativeYOpsPath as parsePath,
  REPOSITORY_SEMANTIC_CONTENT_DOMAIN,
  readYOpsPlace,
  type TreeNode,
  tidyYOpsStep,
  type NativeYOp as YOp,
  type YOpsStep,
  yopsFieldStep,
  yopsPathOfPlace,
  yopsPlaceOfPath,
  yopsStepPaths,
  yopsStepRelocation,
  yopsStepsFromOperations,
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

/** The names on the way to an entry at a stored path. Null when the path is not that of an entry. */
function entryNames(trees: readonly Node[], segments: readonly Segment[]): string[] | null {
  const names: string[] = [];
  let nodes: readonly Node[] | undefined = trees;
  for (let index = 2; index < segments.length; index += 2) {
    const [list, item] = [segments[index - 1]!, segments[index]!];
    if (list.type !== 'key' || list.value !== (index === 2 ? 'trees' : 'children')) return null;
    let name: string | undefined;
    if (item.type === 'index') name = nodes?.[item.value]?.key;
    else if (item.type === 'match' && item.key === 'key') name = item.value;
    if (name === undefined) return null;
    names.push(name);
    nodes = nodes?.find(({ key }) => key === name)?.children;
  }
  return names.length && segments.length % 2 === 1 ? names : null;
}

/**
 * An entry that moves to another list, written with stored paths. A list takes no new item at a
 * path, so the move is placed by the names that people see.
 */
function entryMove(trees: readonly Node[], paths: readonly Segment[][]): Segment[][] | null {
  const [from, to] = paths;
  if (!from || !to || !paths.every(([first]) => first?.type === 'key' && first.value === 'content'))
    return null;
  const source = entryNames(trees, from);
  if (!source) return null;
  // "children" and "children/[0]" both name the list, and the entry keeps its name there.
  const list = to.at(-1)!.type === 'index' ? to.slice(0, -1) : to;
  const last = list.at(-1)!;
  const intoList = last.type === 'key' && last.value === 'children';
  const target = entryNames(trees, intoList ? list.slice(0, -1) : list);
  if (!target) return null;
  return [source, intoList ? [...target, source.at(-1)!] : target].map((names) =>
    names.map((value) => ({ type: 'key' as const, value }))
  );
}

/** The path without the stored list at its end, when the names before it are those of an entry. */
function withoutList(trees: readonly Node[], path: Segment[]): Segment[] {
  const last = path.at(-1);
  if (last?.type !== 'key' || last.value !== 'children') return path;
  const owner = path.slice(0, -1);
  return findEntry(trees, owner) && !findEntry(trees, path) ? owner : path;
}

function findEntry(trees: readonly Node[], path: readonly Segment[]): Node | undefined {
  let nodes = trees;
  let found: Node | undefined;
  for (const segment of path) {
    found = segment.type === 'key' ? nodes.find(({ key }) => key === segment.value) : undefined;
    if (!found) return undefined;
    nodes = found.children;
  }
  return found;
}

/** A new stored item for an entry that is named the way pages show it. */
function appendedEntry(trees: readonly Node[], path: Segment[], value: unknown): YOp | null {
  if (!isNode(value) || trees.length !== 1) return null;
  const [first] = path;
  const full =
    first?.type === 'key' && first.value !== trees[0]!.key
      ? [{ type: 'key' as const, value: trees[0]!.key }, ...path]
      : path;
  const owner = withoutList(trees, full);
  const entry = findEntry(trees, owner);
  if (!entry) return null;
  if (entry.children.some(({ key }) => key === value.key) || Object.hasOwn(entry.slots, value.key))
    throw new DraftPlacementError(
      `"${writePath(owner)}" already has an entry named "${value.key}". Nothing was saved.`
    );
  let nodes = trees;
  const stored = owner.map((segment) => {
    const index = nodes.findIndex(({ key }) => segment.type === 'key' && key === segment.value);
    const at = nodeSegment(nodes, index);
    nodes = nodes[index]!.children;
    return at;
  });
  return {
    append: { path: `content/trees/${stored.join('/children/')}/children`, value },
  } as unknown as YOp;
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

interface Placing {
  operations: YOp[];
  moves: PlacedMove[];
  /** The document after it, when placing it already did it. */
  document?: DraftDocument;
}

/** The fields of a step that hold a place. */
const PLACES = ['set', 'remove', 'rename', 'move', 'in', 'before', 'after'] as const;

const placeNames = (place: string) => {
  const read = readYOpsPlace(place);
  return 'steps' in read ? read.steps : [];
};

/** Where a step acts: an addition acts at its new name, the other words at the thing itself. */
const actsAt = (step: YOpsStep) => yopsStepPaths(step).map(parsePath);

/** The steps that say the same in the stored layout. */
function storedSteps(document: StoredTrees, operations: readonly YOp[]): YOpsStep[] {
  const written = yopsStepsFromOperations(document as NativeYValue, operations);
  if (!written.ok) throw new DraftPlacementError(written.message);
  return written.steps;
}

/** The names of an entry that moves or gets another name, when the step uses the stored layout. */
function storedMove(trees: readonly Node[], step: YOpsStep): PlacedMove[] {
  if (!('move' in step) || step.in === undefined) return [];
  const from = entryNames(trees, parsePath(yopsPathOfPlace(step.move)));
  const list = parsePath(yopsPathOfPlace(step.in));
  const owner = entryNames(trees, list.slice(0, -1));
  const last = list.at(-1);
  if (!from || !owner || last?.type !== 'key' || last.value !== 'children') return [];
  const to = [...owner, from.at(-1)!];
  return to.join('\0') === from.join('\0') ? [] : [{ from, to }];
}

function placeStep(document: StoredTrees, step: YOpsStep): Placing {
  const { trees } = document.content;
  const targets = actsAt(step);
  if (usesStoredPath(document, 'remove' in step ? 'drop' : 'set', targets))
    return { operations: [step], moves: storedMove(trees, step) };

  // People often leave out the name that holds the whole document.
  const first = fullPath(trees, targets[0]!);
  const root = first.length === targets[0]!.length ? '' : yopsPlaceOfPath(writeSegment(first[0]!));
  const full = { ...step } as YOpsStep & Partial<Record<(typeof PLACES)[number], string>>;
  for (const word of PLACES) {
    const place = full[word];
    if (place !== undefined) Object.assign(full, { [word]: root + place });
  }
  if (full.in !== undefined) {
    // "kitchen/children" and "kitchen" are the same section.
    const owner = withoutList(trees, parsePath(yopsPathOfPlace(full.in)));
    if (findEntry(trees, owner)) {
      full.in = yopsPlaceOfPath(writePath(owner));
      // A stored item, added the way pages name its section.
      if ('add' in full && full.name === undefined && isNode(full.add))
        Object.assign(full, { add: nodeFields(full.add), name: full.add.key });
    }
  }

  const relocation = yopsStepRelocation(full);
  const moves = relocation
    ? [{ from: placeNames(relocation.from), to: placeNames(relocation.to) }].filter(
        // Only named entries keep an identity, not the items of a list.
        ({ from, to }) => [...from, ...to].every((name) => !/^(?:\d+|\[.*=.*\])$/.test(name))
      )
    : [];
  const inField = stepInField(document, full);
  if (inField) {
    const done = applyDraftYOps(document, inField);
    if (done.ok) return { operations: inField, moves, document: done.doc };
  }
  // The step must work on the document as people see it. Its messages then name their places.
  const applied = applyDraftYOps(writtenDocument(document), [full]);
  if (!applied.ok) throw new DraftPlacementError(applied.message);
  return { operations: storedSteps(document, documentEdits(document, applied.doc)), moves };
}

/** The stored place of something in a field of an entry, or null when it is not in one. */
function slotPlace(document: StoredTrees, place: string) {
  const names = placeNames(place);
  let nodes = document.content.trees;
  let stored = '/content/trees';
  for (const [depth, name] of names.entries()) {
    const index = nodes.findIndex(({ key }) => key === name);
    const field = names[depth + 1];
    if (index < 0 || field === undefined) return null;
    stored += yopsPlaceOfPath(nodeSegment(nodes, index));
    const { slots, children } = nodes[index]!;
    if (Object.hasOwn(slots, field))
      return {
        place: [`${stored}/slots`, ...names.slice(depth + 1).map(yopsFieldStep)].join('/'),
        whole: depth + 2 === names.length,
        value: slots[field]!,
      };
    nodes = children;
    stored += '/children';
  }
  return null;
}

/** The same step at its stored places, when all of it stays inside fields of entries. */
function stepInField(document: StoredTrees, step: YOpsStep): YOp[] | null {
  const stored: Record<string, string> = {};
  for (const word of PLACES) {
    const place = (step as Record<string, unknown>)[word];
    if (typeof place !== 'string') continue;
    const slot = slotPlace(document, place);
    // A field that becomes a section, or gets another name, is stored by its entry.
    const stays =
      word === 'in' ||
      word === 'remove' ||
      ('set' in step && (!isMapping(step.to) || isMapping(slot?.value)));
    if (!slot || (slot.whole && !stays)) return null;
    stored[word] = slot.place;
  }
  return [{ ...step, ...stored } as YOpsStep];
}

function placeOperation(document: StoredTrees, operation: YOp): Placing {
  if (isYOpsStep(operation)) return placeStep(document, operation);
  const [name, fields] = Object.entries(operation)[0] as [string, Fields];
  // The target of a rename is a name, not a path.
  const named = ['path', 'from', ...(name === 'rename' || name === 'nest' ? [] : ['to'])].filter(
    (field) => typeof fields[field] === 'string'
  );
  const written = named.map((field) => parsePath(fields[field] as string));
  const paths = (name === 'move' && entryMove(document.content.trees, written)) || written;
  if (!paths.length || usesStoredPath(document, name, paths))
    return { operations: [operation], moves: [] };

  const { trees } = document.content;
  const added = name === 'append' && appendedEntry(trees, paths[0]!, fields.value);
  if (added) return { operations: [added], moves: [] };
  const full = [fullPath(trees, paths[0]!)];
  const shortened = full[0]!.length !== paths[0]!.length;
  // The target of a move may be a new name beside the ones a document already has.
  for (const path of paths.slice(1))
    full.push(name === 'move' && trees.length > 1 ? path : fullPath(trees, path, shortened));
  // An entry that moves to "kitchen/children" keeps its name there.
  const [source, target] = full;
  if (name === 'move' && target && source!.at(-1)?.type === 'key') {
    const owner = withoutList(trees, target);
    if (owner !== target) full[1] = [...owner, source!.at(-1)!];
  }
  const at = (places: readonly string[]) =>
    ({
      [name]: { ...fields, ...Object.fromEntries(named.map((field, i) => [field, places[i]])) },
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
  given: readonly YOp[]
): { operations: YOp[]; moves: PlacedMove[] } {
  const operations = given.map((edit) => (isYOpsStep(edit) ? tidyYOpsStep(edit) : edit));
  if (!isStoredAsTrees(document)) return { operations, moves: [] };
  const placed: YOp[] = [];
  const moves: PlacedMove[] = [];
  let current: DraftDocument = document;
  for (const operation of operations) {
    const placing: Placing = isStoredAsTrees(current)
      ? placeOperation(current, operation)
      : { operations: [operation], moves: [] };
    const edits = placing.operations;
    moves.push(...placing.moves);
    placed.push(...edits);
    if (placing.document !== undefined) {
      current = placing.document;
      continue;
    }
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
