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
  yopsStepsBetween,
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

/** The same entry with other fields. Its groups of values and its sections stay what they are. */
function storedNode(node: Node, after: Mapping): Node {
  const slots: [string, DraftDocument][] = [];
  const children: Node[] = [];
  for (const [key, value] of Object.entries(after)) {
    const group = Object.hasOwn(node.slots, key) && isMapping(node.slots[key]);
    if (!isMapping(value) || group) slots.push([key, value]);
    else {
      const child = node.children.find((entry) => entry.key === key);
      children.push(child ? storedNode(child, value) : toNode(key, value));
    }
  }
  return { ...node, slots: Object.fromEntries(slots), children };
}

/** The steps that give the stored document these entries. */
function documentSteps(document: StoredTrees, after: DraftDocument): YOpsStep[] {
  if (!isMapping(after)) throw new DraftPlacementError('The document must keep its named entries.');
  const trees = Object.entries(after).map(([key, value]) => {
    if (!isMapping(value))
      throw new DraftPlacementError(`"${key}" holds the whole document, so it needs named fields.`);
    const tree = document.content.trees.find((entry) => entry.key === key);
    return tree ? storedNode(tree, value) : toNode(key, value);
  });
  return yopsStepsBetween(
    document as NativeYValue,
    { ...document, content: { ...document.content, trees } } as unknown as NativeYValue
  );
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

/** The keys that an entry had and has, when an edit moves or renames it. */
export interface PlacedMove {
  from: string[];
  to: string[];
}

interface Placing {
  operations: YOpsStep[];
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

/** An entry goes into the entries of a section, also when the step names only the section. */
function intoSection(trees: readonly Node[], step: YOpsStep): YOpsStep {
  const entry =
    'move' in step
      ? entryNames(trees, parsePath(yopsPathOfPlace(step.move)))
      : 'add' in step && step.name === undefined && isNode(step.add);
  if (!entry || !('in' in step) || step.in === undefined) return step;
  return entryNames(trees, parsePath(yopsPathOfPlace(step.in)))
    ? { ...step, in: `${step.in}/children` }
    : step;
}

/** An entry with the parts that somebody left out because they are empty. */
function wholeEntry(value: DraftDocument): DraftDocument {
  if (!isMapping(value) || typeof value.key !== 'string') return value;
  const { slots = {}, children = [] } = value;
  if (!Object.hasOwn(value, 'slots') && !Object.hasOwn(value, 'children')) return value;
  return {
    ...value,
    slots,
    children: Array.isArray(children) ? children.map(wholeEntry) : children,
  };
}

/** The place holds entries, written with the stored layout or the way pages name a section. */
function holdsEntries(trees: readonly Node[], place: string): boolean {
  const path = parsePath(yopsPathOfPlace(place));
  if (writePath(path) === 'content/trees' || entryNames(trees, path)) return true;
  const last = path.at(-1);
  if (last?.type === 'key' && last.value === 'children' && entryNames(trees, path.slice(0, -1)))
    return true;
  return [[], ...trees.map(({ key }) => [{ type: 'key' as const, value: key }])].some((root) =>
    findEntry(trees, withoutList(trees, [...root, ...path]))
  );
}

function placeStep(document: StoredTrees, step: YOpsStep): Placing {
  const { trees } = document.content;
  if ('add' in step && step.name === undefined && holdsEntries(trees, step.in))
    step = { ...step, add: wholeEntry(step.add as DraftDocument) } as YOpsStep;
  step = intoSection(trees, step);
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
  return { operations: documentSteps(document, applied.doc), moves };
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
function stepInField(document: StoredTrees, step: YOpsStep): YOpsStep[] | null {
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

/** An operation from before the five words, written with them at the places that it names. */
function stepsOf(document: StoredTrees, operation: YOp): YOpsStep[] {
  if (isYOpsStep(operation)) return [tidyYOpsStep(operation)];
  const [name, fields] = Object.entries(operation)[0] as [string, Fields];
  // The target of a rename is a name, not a path.
  const named = ['path', 'from', ...(name === 'rename' || name === 'nest' ? [] : ['to'])].filter(
    (field) => typeof fields[field] === 'string'
  );
  const paths = named.map((field) => parsePath(fields[field] as string));
  const write = (on: DraftDocument, edit: YOp) => {
    const written = yopsStepsFromOperations(on as NativeYValue, [edit]);
    if (!written.ok) throw new DraftPlacementError(written.message);
    return written.steps;
  };
  if (!paths.length || usesStoredPath(document, name, paths)) return write(document, operation);

  const { trees } = document.content;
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
  const places = Object.fromEntries(named.map((field, index) => [field, writePath(full[index]!)]));
  return write(writtenDocument(document), {
    [name]: { ...fields, ...places },
  } as unknown as YOp);
}

/**
 * Place edits written with the paths that pages show, such as `trip_plan/trip.yaml/end`, where the
 * document stores those fields, as the five words. A document that is not stored as trees needs no change.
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
  if (!isStoredAsTrees(document))
    return {
      operations: given.map((edit) => (isYOpsStep(edit) ? tidyYOpsStep(edit) : edit)),
      moves: [],
    };
  const placed: YOpsStep[] = [];
  const moves: PlacedMove[] = [];
  let current: DraftDocument = document;
  for (const operation of given) {
    const steps = isStoredAsTrees(current) ? stepsOf(current, operation) : [operation as YOpsStep];
    for (const step of steps) {
      const placing: Placing = isStoredAsTrees(current)
        ? placeStep(current, step)
        : { operations: [step], moves: [] };
      moves.push(...placing.moves);
      placed.push(...placing.operations);
      if (placing.document !== undefined) {
        current = placing.document;
        continue;
      }
      const applied = applyDraftYOps(current, placing.operations);
      if (!applied.ok) throw new DraftPlacementError(applied.message);
      current = applied.doc;
    }
  }
  // Every page, export and check reads the entries, so none may be left incomplete.
  if (!isStoredAsTrees(current))
    throw new DraftPlacementError(
      'An entry needs "key", "slots" and "children". Nothing was saved. Send the whole entry, or name the fields the way the State page shows them.'
    );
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
