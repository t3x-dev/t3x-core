import { frameWithConflictsFrom, insertMissing, type MergeRules, mergeSections } from './merge';
import { mergeParagraphs } from './merge-text';
import { equalValues, hasOwn, isMapping, type MergeValue } from './three-way';
import { flattenTrees } from './tree';
import type { FlatNode, MergeDecision, MergeResult, SemanticContent, TreeNode } from './types';

type Maybe = MergeValue | undefined;
type Side = 'source' | 'target';

/**
 * Why T3X cannot decide a change by itself: both sides set another value, one side removed what the
 * other changed, both added it, both sorted the list, or the items of a list have no names.
 */
export type MergeConflictReason = 'changed' | 'removed' | 'added' | 'order' | 'unnamed';

/** One thing that a person can take or leave in a merge. */
export interface MergeChange {
  /** Names this change in a choice. It is only valid for the same three versions. */
  id: string;
  /** The section that holds the change, for example `trip/hotel`. */
  node: string;
  /** JSON pointer inside the section. Empty when the change is the whole section. */
  path: string;
  kind: 'added' | 'removed' | 'updated' | 'reordered';
  /** Who made the change. */
  from: Side | 'both';
  /** Both sides changed it differently, so somebody has to choose. */
  conflict: boolean;
  /** Set for a conflict. */
  reason?: MergeConflictReason;
  base?: unknown;
  source?: unknown;
  target?: unknown;
  /** What names the changed list item, when the item is a mapping. */
  item?: string | number;
}

/** The field that names the items of a list, such as `date`. Without one, `key` names them. */
export type ItemField = (node: string, path: string) => string | undefined;

export type MergeChoice = Side | { value: MergeValue };
export type MergeChoices = Readonly<Record<string, MergeChoice>>;

export class MergeChoiceError extends Error {}

interface Versions {
  base: Maybe;
  source: Maybe;
  target: Maybe;
}
interface Location {
  node: string;
  path: string;
  /** Set for a list item, because its position differs between the versions. */
  item?: string;
}
type From = MergeChange['from'];
/** Why a list is one change as a whole. */
type WholeList = { reason: 'order'; from: From } | { reason: 'unnamed' };
interface Rules {
  decide(at: Location, versions: Versions, list?: WholeList): Maybe;
  itemField?: ItemField;
}

const pointer = (path: string, key: string | number) =>
  `${path}/${String(key).replaceAll('~', '~0').replaceAll('/', '~1')}`;

/** Names the items of a list, or nothing when an item has no name of its own or shares one. */
function itemNames(list: MergeValue[], field: string): string[] | undefined {
  const names: string[] = [];
  for (const item of list) {
    const name = isMapping(item) && hasOwn(item, field) ? item[field] : undefined;
    if (typeof item === 'string') names.push(JSON.stringify(item));
    else if ((typeof name === 'string' && name.trim()) || Number.isInteger(name))
      names.push(JSON.stringify({ [field]: name }));
    else return undefined;
  }
  return new Set(names).size === names.length ? names : undefined;
}

function sameOrder(left: string[], right: string[]) {
  const inLeft = new Set(left);
  const inRight = new Set(right);
  const shared = right.filter((name) => inLeft.has(name));
  return left.filter((name) => inRight.has(name)).every((name, index) => name === shared[index]);
}

type Lists = Record<'base' | Side, MergeValue[]>;

/** Merges a list item by item. `unnamed` when its items have no names that hold in every version. */
function decideList(
  at: Location,
  lists: Lists,
  rules: Rules
): MergeValue[] | 'unnamed' | undefined {
  const named = (field: string) => {
    const base = itemNames(lists.base, field);
    const source = itemNames(lists.source, field);
    const target = itemNames(lists.target, field);
    return base && source && target ? { base, source, target } : undefined;
  };
  const field = rules.itemField?.(at.node, at.path);
  const names = (field !== undefined && named(field)) || named('key');
  if (!names) return 'unnamed';
  const inBase = new Set(names.base);
  const inSource = new Set(names.source);
  const inTarget = new Set(names.target);
  // Both sides replaced the same item with something else. Taking both would keep two answers.
  if (
    names.base.some((name) => !inSource.has(name) && !inTarget.has(name)) &&
    names.source.some((name) => !inBase.has(name) && !inTarget.has(name)) &&
    names.target.some((name) => !inBase.has(name) && !inSource.has(name))
  )
    return undefined;
  const item = (side: keyof Lists, name: string) => {
    const index = names[side].indexOf(name);
    return index < 0 ? undefined : lists[side][index];
  };
  const inOrderOf = (side: keyof Lists) =>
    insertMissing(
      insertMissing(names[side], names[side === 'target' ? 'source' : 'target']),
      names[side === 'target' ? 'base' : 'source']
    ).filter((name) => inSource.has(name) || inTarget.has(name));
  let order = inOrderOf('target');
  if (!sameOrder(names.source, names.target)) {
    // The order is a change of its own, next to what happened to the items.
    const listed = (side: keyof Lists) =>
      inOrderOf(side).flatMap((name) => (inTarget.has(name) ? [item('target', name)!] : []));
    const versions = { base: listed('base'), source: listed('source'), target: lists.target };
    const from =
      lists.base.length && sameOrder(names.base, names.source)
        ? 'target'
        : lists.base.length && sameOrder(names.base, names.target)
          ? 'source'
          : 'both';
    const chosen = rules.decide(at, versions, { reason: 'order', from });
    const side = (['target', 'source', 'base'] as const).find((name) =>
      equalValues(versions[name], chosen)
    );
    if (!side) return chosen as MergeValue[];
    order = inOrderOf(side);
  }
  return order.flatMap((name) => {
    const versions = {
      base: item('base', name),
      source: item('source', name),
      target: item('target', name),
    };
    const next =
      versions.source !== undefined && versions.target !== undefined
        ? decideValue(
            { node: at.node, path: pointer(at.path, names.target.indexOf(name)) },
            versions,
            rules
          )
        : rules.decide({ ...at, item: name }, versions);
    return next === undefined ? [] : [next];
  });
}

/** Goes down to the smallest values that differ, and asks about each of them. */
function decideValue(at: Location, versions: Versions, rules: Rules): Maybe {
  const { base, source, target } = versions;
  if (equalValues(source, target)) return target;
  if (isMapping(source) && isMapping(target) && (base === undefined || isMapping(base))) {
    const before = base ?? {};
    const read = (value: Record<string, MergeValue>, key: string) =>
      hasOwn(value, key) ? value[key] : undefined;
    return Object.fromEntries(
      insertMissing(Object.keys(target), Object.keys(source)).flatMap((key) => {
        const next = decideValue(
          { node: at.node, path: pointer(at.path, key) },
          { base: read(before, key), source: read(source, key), target: read(target, key) },
          rules
        );
        return next === undefined ? [] : [[key, next] as const];
      })
    );
  }
  if (
    Array.isArray(source) &&
    Array.isArray(target) &&
    (base === undefined || Array.isArray(base))
  ) {
    const merged = decideList(at, { base: base ?? [], source, target }, rules);
    if (merged === 'unnamed') return rules.decide(at, versions, { reason: merged });
    if (merged) return merged;
  }
  if (
    typeof base === 'string' &&
    typeof source === 'string' &&
    typeof target === 'string' &&
    base !== source &&
    base !== target
  ) {
    const joined = mergeParagraphs(base, source, target);
    // The target already has its own paragraphs, so what is left is a change of the source.
    if (joined === target) return target;
    if (joined !== undefined) return rules.decide(at, { base: target, source: joined, target });
  }
  return rules.decide(at, versions);
}

function decideNodes(
  parent: string,
  nodes: { base: TreeNode[]; source: TreeNode[]; target: TreeNode[] },
  rules: Rules
): TreeNode[] {
  const maps = {
    base: new Map(nodes.base.map((node) => [node.key, node])),
    source: new Map(nodes.source.map((node) => [node.key, node])),
    target: new Map(nodes.target.map((node) => [node.key, node])),
  };
  return insertMissing([...maps.target.keys()], [...maps.source.keys()]).flatMap((key) => {
    const node = parent ? `${parent}/${key}` : key;
    const base = maps.base.get(key);
    const source = maps.source.get(key);
    const target = maps.target.get(key);
    if (!source || !target) {
      // The whole section is one change, so its children are not asked about again.
      const next = rules.decide({ node, path: '' }, {
        base,
        source,
        target,
      } as unknown as Versions) as unknown as TreeNode | undefined;
      return next ? [next] : [];
    }
    return [
      {
        key,
        slots: decideValue(
          { node, path: '' },
          { base: base?.slots ?? {}, source: source.slots, target: target.slots },
          rules
        ) as TreeNode['slots'],
        children: decideNodes(
          node,
          {
            base: base?.children ?? [],
            source: source.children ?? [],
            target: target.children ?? [],
          },
          rules
        ),
      },
    ];
  });
}

function kindOf({ base, source, target }: Versions, from: MergeChange['from']) {
  const next = from === 'target' ? target : source;
  if (base === undefined) return 'added';
  return next === undefined || (from === 'both' && target === undefined) ? 'removed' : 'updated';
}

function reasonOf({ base, source, target }: Versions): MergeConflictReason {
  if (source === undefined || target === undefined) return 'removed';
  return base === undefined ? 'added' : 'changed';
}

/** What a person chose for one change. An empty answer leaves the value out. */
interface Answer {
  value?: MergeValue;
}

/** Writes down every change that the walk meets, and answers it. */
function recordChanges(
  unanswered: Side,
  answer: (change: MergeChange) => Side | Answer | undefined,
  itemField?: ItemField
) {
  const changes: MergeChange[] = [];
  const unresolved: MergeChange[] = [];
  const decide: Rules['decide'] = (at, versions, list) => {
    const from =
      list?.reason === 'order'
        ? list.from
        : equalValues(versions.source, versions.base)
          ? 'target'
          : equalValues(versions.target, versions.base)
            ? 'source'
            : 'both';
    const name = at.item === undefined ? undefined : JSON.parse(at.item);
    const change: MergeChange = {
      id: JSON.stringify([at.node, at.path, ...(at.item === undefined ? [] : [at.item])]),
      node: at.node,
      path: at.path,
      kind: list?.reason === 'order' ? 'reordered' : kindOf(versions, from),
      from,
      conflict: from === 'both',
      ...(from === 'both' && { reason: list?.reason ?? reasonOf(versions) }),
      ...(versions.base !== undefined && { base: versions.base }),
      ...(versions.source !== undefined && { source: versions.source }),
      ...(versions.target !== undefined && { target: versions.target }),
      ...(isMapping(name) && { item: Object.values(name)[0] as string | number }),
    };
    changes.push(change);
    const choice = answer(change);
    if (choice === undefined) {
      if (change.conflict) unresolved.push(change);
      return versions[from === 'both' ? unanswered : from];
    }
    return typeof choice === 'string' ? versions[choice] : choice.value;
  };
  return { changes, unresolved, rules: { decide, itemField } satisfies Rules };
}

function refuseUnknown(changes: readonly MergeChange[], choices: object) {
  const known = new Set(changes.map((change) => change.id));
  const unknown = Object.keys(choices).find((id) => !known.has(id));
  if (unknown !== undefined)
    throw new MergeChoiceError(
      `The choice ${unknown} matches no change. Reload the review, because a branch may have moved.`
    );
}

/**
 * Lists every change of a merge and builds the result of the given choices. A clean change without
 * a choice is taken. A conflict without a choice is named in `unresolved`.
 */
export function chooseMerge(
  base: SemanticContent,
  source: SemanticContent,
  target: SemanticContent,
  choices: MergeChoices = {},
  itemField?: ItemField
): { changes: MergeChange[]; trees: TreeNode[]; unresolved: MergeChange[] } {
  const { changes, unresolved, rules } = recordChanges(
    'target',
    ({ id, node, path }) => {
      const choice = hasOwn(choices, id) ? choices[id] : undefined;
      if (typeof choice === 'object' && !path)
        throw new MergeChoiceError(`Choose one side for the section "${node}".`);
      return choice;
    },
    itemField
  );
  const trees = decideNodes(
    '',
    { base: base.trees, source: source.trees, target: target.trees },
    rules
  );
  refuseUnknown(changes, choices);
  return { changes, trees, unresolved };
}

/**
 * The same merge for a whole document, such as a draft and its branch. A conflict without an answer
 * keeps the value of `ours`.
 */
export function mergeDocuments(
  base: MergeValue,
  ours: MergeValue,
  theirs: MergeValue,
  answers: Readonly<Record<string, Answer>> = {},
  itemField?: (path: string) => string | undefined
): { value: MergeValue | undefined; conflicts: MergeChange[] } {
  const { changes, rules } = recordChanges(
    'source',
    ({ id }) => (hasOwn(answers, id) ? answers[id] : undefined),
    itemField && ((_, path) => itemField(path))
  );
  const value = decideValue({ node: '', path: '' }, { base, source: ours, target: theirs }, rules);
  refuseUnknown(changes, answers);
  return { value, conflicts: changes.filter((change) => change.conflict) };
}

const sameFrame = (left: FlatNode, right: FlatNode) =>
  equalValues(left.slots as MergeValue, right.slots as MergeValue);

/**
 * Writes choices as the decision that merge commits already store, so their format stays the same.
 * Sections that still need a choice stay out of `conflictResolutions`.
 */
export function decisionFromChoices(
  base: SemanticContent,
  source: SemanticContent,
  target: SemanticContent,
  prepared: MergeResult,
  choices: MergeChoices,
  relations: Pick<MergeDecision, 'keepRelationsFromSource' | 'keepRelationsFromTarget'> = {
    keepRelationsFromSource: true,
    keepRelationsFromTarget: true,
  },
  rules: MergeRules = 'choices',
  itemField?: ItemField
): MergeDecision {
  const chosen = chooseMerge(base, source, target, choices, itemField);
  const wanted = new Map(flattenTrees(chosen.trees).map((frame) => [frame.id, frame]));
  // An open question about a whole section covers everything below it.
  const isOpen = (path: string) =>
    chosen.unresolved.some(
      (change) => path === change.node || (!change.path && path.startsWith(`${change.node}/`))
    );
  const frames = (content: SemanticContent) =>
    new Map(flattenTrees(content.trees).map((frame) => [frame.id, frame]));
  const baseFrames = frames(base);
  const sourceFrames = frames(source);
  const targetFrames = frames(target);

  const conflicts = new Set(prepared.conflicts.map((conflict) => conflict.path));
  const conflictResolutions: MergeDecision['conflictResolutions'] = {};
  const edit = (frame: FlatNode) => ({
    edit: { key: frame.type, slots: frame.slots, children: [] },
  });
  for (const { path, slotConflicts } of prepared.conflicts) {
    if (isOpen(path)) continue;
    const frame = wanted.get(path);
    const own = sourceFrames.get(path);
    const other = targetFrames.get(path);
    if (!own || !other) {
      // One side removed this section, and the choice took a whole side.
      conflictResolutions[path] = Boolean(own) === Boolean(frame) ? 'source' : 'target';
      continue;
    }
    if (!frame) throw new MergeChoiceError(`The section "${path}" is missing from the result.`);
    const side = (['source', 'target'] as const).find((candidate) =>
      sameFrame(
        frame,
        frameWithConflictsFrom(baseFrames.get(path), own, other, slotConflicts, candidate)
      )
    );
    conflictResolutions[path] = side ?? edit(frame);
  }
  const decision: MergeDecision = {
    conflictResolutions,
    keepFromSource: prepared.onlyInSource.filter((path) => wanted.has(path)),
    keepFromTarget: prepared.onlyInTarget.filter((path) => wanted.has(path)),
    ...relations,
  };

  // What the merge would do by itself, corrected wherever the choices say something else.
  const usual = new Map(
    mergeSections(base, source, target, prepared, decision, rules).map((frame) => [frame.id, frame])
  );
  for (const [path, frame] of wanted) {
    const current = usual.get(path);
    if (!(isOpen(path) && conflicts.has(path)) && !(current && sameFrame(current, frame)))
      conflictResolutions[path] = edit(frame);
  }
  for (const path of usual.keys())
    if (!wanted.has(path) && !isOpen(path))
      throw new MergeChoiceError(`The section "${path}" cannot be left out.`);
  return decision;
}
