import { type MergeValue, mergeValues } from './three-way';
import { flattenTree, flattenTrees, unflattenToTrees } from './tree';
import type {
  FlatNode,
  MergeDecision,
  MergeResolution,
  MergeResult,
  SemanticContent,
  SlotConflict,
  SlotValue,
  TreeNode,
} from './types';
import { deepEqual, legacyRelKey, relKey as projectRelationKey } from './utils';

/**
 * How a merge decides. New merges use `choices`: the `shared` rule of workspace sync, where a decision
 * can also replace a section without a conflict. The others stay exactly as they were, because saved
 * commits are replayed with them.
 */
export type MergeRules = 'choices' | 'shared' | 'project' | 'legacy';

const mergesValues = (rules?: MergeRules) => rules === 'shared' || rules === 'choices';

/**
 * Prepare a three-way merge by analyzing base, source, and target.
 *
 * Internally flattens all three to frames for comparison, then returns
 * results using path strings.
 */
export function prepareMerge(
  base: SemanticContent,
  source: SemanticContent,
  target: SemanticContent,
  rules: MergeRules = 'choices'
): MergeResult {
  const relKey = rules === 'legacy' ? legacyRelKey : projectRelationKey;
  const baseFrames = flattenTrees(base.trees);
  const sourceFrames = flattenTrees(source.trees);
  const targetFrames = flattenTrees(target.trees);

  const baseMap = new Map(baseFrames.map((f) => [f.id, f]));
  const srcMap = new Map(sourceFrames.map((f) => [f.id, f]));
  const tgtMap = new Map(targetFrames.map((f) => [f.id, f]));

  const allIds = new Set([...baseMap.keys(), ...srcMap.keys(), ...tgtMap.keys()]);

  const autoKept: string[] = [];
  const conflicts: MergeResult['conflicts'] = [];
  const onlyInSource: string[] = [];
  const onlyInTarget: string[] = [];

  for (const id of allIds) {
    const srcFrame = srcMap.get(id);
    const tgtFrame = tgtMap.get(id);
    const baseFrame = baseMap.get(id);

    if (srcFrame && !tgtFrame) {
      if (!baseFrame) {
        onlyInSource.push(id);
      } else if (!framesEqual(srcFrame, baseFrame)) {
        conflicts.push({
          path: id,
          slotConflicts: findSlotConflicts(baseFrame, srcFrame, undefined),
        });
      }
      continue;
    }
    if (!srcFrame && tgtFrame) {
      if (!baseFrame) {
        onlyInTarget.push(id);
      } else if (!framesEqual(tgtFrame, baseFrame)) {
        conflicts.push({
          path: id,
          slotConflicts: findSlotConflicts(baseFrame, undefined, tgtFrame),
        });
      }
      continue;
    }
    if (!srcFrame || !tgtFrame) continue;

    if (framesEqual(srcFrame, tgtFrame)) {
      autoKept.push(id);
      continue;
    }

    if (!baseFrame) {
      const slotConflicts = findSlotConflicts(undefined, srcFrame, tgtFrame, rules);
      conflicts.push({ path: id, slotConflicts });
      continue;
    }

    const srcChanged = !framesEqual(baseFrame, srcFrame);
    const tgtChanged = !framesEqual(baseFrame, tgtFrame);

    if (!srcChanged && !tgtChanged) {
      autoKept.push(id);
    } else if (srcChanged && !tgtChanged) {
      autoKept.push(id);
    } else if (!srcChanged && tgtChanged) {
      autoKept.push(id);
    } else {
      const slotConflicts = findSlotConflicts(baseFrame, srcFrame, tgtFrame, rules);
      const typeConflict =
        srcFrame.type !== tgtFrame.type &&
        srcFrame.type !== baseFrame.type &&
        tgtFrame.type !== baseFrame.type;
      if (slotConflicts.length === 0 && !typeConflict) {
        autoKept.push(id);
      } else {
        conflicts.push({ path: id, slotConflicts });
      }
    }
  }

  const baseRelKeys = new Set(base.relations.map(relKey));
  const srcRelKeys = new Set(source.relations.map(relKey));
  const tgtRelKeys = new Set(target.relations.map(relKey));
  const relationsInBoth = source.relations.filter((r) => tgtRelKeys.has(relKey(r)));
  const relationsOnlyInSource = source.relations.filter(
    (r) => !tgtRelKeys.has(relKey(r)) && !baseRelKeys.has(relKey(r))
  );
  const relationsOnlyInTarget = target.relations.filter(
    (r) => !srcRelKeys.has(relKey(r)) && !baseRelKeys.has(relKey(r))
  );

  return {
    autoKept,
    conflicts,
    onlyInSource,
    onlyInTarget,
    relationsOnlyInSource,
    relationsOnlyInTarget,
    relationsInBoth,
  };
}

export function mergeRelations(
  prepared: MergeResult,
  decisions?: Pick<MergeDecision, 'keepRelationsFromSource' | 'keepRelationsFromTarget'>
) {
  return [
    ...prepared.relationsInBoth,
    ...(decisions?.keepRelationsFromSource !== false ? prepared.relationsOnlyInSource : []),
    ...(decisions?.keepRelationsFromTarget !== false ? prepared.relationsOnlyInTarget : []),
  ];
}

/**
 * Execute a merge by applying user decisions to a prepared merge result.
 *
 * Returns the merged SemanticContent with trees reconstructed from frames.
 */
export function executeMerge(
  base: SemanticContent,
  source: SemanticContent,
  target: SemanticContent,
  prepared: MergeResult,
  decisions: MergeDecision,
  rules: MergeRules = 'choices'
): SemanticContent {
  return {
    trees: unflattenToTrees(mergeSections(base, source, target, prepared, decisions, rules)),
    relations: mergeRelations(prepared, decisions),
  };
}

/** The merged sections as a flat list, before they are put back into trees. */
export function mergeSections(
  base: SemanticContent,
  source: SemanticContent,
  target: SemanticContent,
  prepared: MergeResult,
  decisions: MergeDecision,
  rules: MergeRules
): FlatNode[] {
  const baseFrames = flattenTrees(base.trees);
  const sourceFrames = flattenTrees(source.trees);
  const targetFrames = flattenTrees(target.trees);

  const baseMap = new Map(baseFrames.map((f) => [f.id, f]));
  const srcMap = new Map(sourceFrames.map((f) => [f.id, f]));
  const tgtMap = new Map(targetFrames.map((f) => [f.id, f]));

  const resultFrames: FlatNode[] = [];
  const editedPaths = new Set<string>();
  const pushResolvedFrame = (frame: FlatNode) => {
    if (editedPaths.delete(frame.id)) removeFramesAtPath(resultFrames, frame.id);
    resultFrames.push(frame);
  };
  const pushEditedFrames = (frames: FlatNode[]) => {
    const paths = new Set(frames.map((frame) => frame.id));
    for (const path of paths) removeFramesAtPath(resultFrames, path);
    resultFrames.push(...frames);
    for (const path of paths) editedPaths.add(path);
  };

  // 1. Auto-kept: pick the best version
  for (const path of prepared.autoKept) {
    const srcFrame = srcMap.get(path);
    const tgtFrame = tgtMap.get(path);
    const baseFrame = baseMap.get(path);

    if (srcFrame && tgtFrame) {
      if (framesEqual(srcFrame, tgtFrame)) {
        resultFrames.push(srcFrame);
      } else if (baseFrame) {
        const srcChanged = !framesEqual(baseFrame, srcFrame);
        const tgtChanged = !framesEqual(baseFrame, tgtFrame);
        if (srcChanged && !tgtChanged) {
          resultFrames.push(srcFrame);
        } else if (!srcChanged && tgtChanged) {
          resultFrames.push(tgtFrame);
        } else {
          // Both changed but no slot conflicts — merge non-conflicting
          resultFrames.push(mergeNonConflicting(baseFrame, srcFrame, tgtFrame, rules));
        }
      } else {
        resultFrames.push(srcFrame);
      }
    } else if (srcFrame) {
      resultFrames.push(srcFrame);
    } else if (tgtFrame) {
      resultFrames.push(tgtFrame);
    }
  }

  // 2. Resolve conflicts based on user decisions
  const conflictsByDepth = [...prepared.conflicts].sort(
    (a, b) => a.path.split('/').length - b.path.split('/').length
  );
  for (const conflict of conflictsByDepth) {
    const resolution: MergeResolution | undefined = decisions.conflictResolutions[conflict.path];
    const srcFrame = srcMap.get(conflict.path);
    const tgtFrame = tgtMap.get(conflict.path);

    if (
      mergesValues(rules) &&
      srcFrame &&
      tgtFrame &&
      resolution !== 'both' &&
      !isEdit(resolution)
    ) {
      pushResolvedFrame(
        frameWithConflictsFrom(
          baseMap.get(conflict.path),
          srcFrame,
          tgtFrame,
          conflict.slotConflicts,
          resolution === 'target' ? 'target' : 'source'
        )
      );
    } else if (!resolution || resolution === 'source') {
      if (srcFrame) pushResolvedFrame(srcFrame);
    } else if (resolution === 'target') {
      if (tgtFrame) pushResolvedFrame(tgtFrame);
    } else if (resolution === 'both') {
      if (srcFrame) pushResolvedFrame(srcFrame);
      if (tgtFrame) pushResolvedFrame(tgtFrame);
    } else if (typeof resolution === 'object' && 'edit' in resolution) {
      const editedFrames = flattenEditedTreeAtPath(resolution.edit, conflict.path);
      pushEditedFrames(editedFrames);
    }
  }

  // 3. Keep selected source-only frames
  const keepSrcSet = new Set(decisions.keepFromSource);
  for (const path of prepared.onlyInSource) {
    if (keepSrcSet.has(path)) {
      const frame = srcMap.get(path);
      if (frame) pushResolvedFrame(frame);
    }
  }

  // 4. Keep selected target-only frames
  const keepTgtSet = new Set(decisions.keepFromTarget);
  for (const path of prepared.onlyInTarget) {
    if (keepTgtSet.has(path)) {
      const frame = tgtMap.get(path);
      if (frame) pushResolvedFrame(frame);
    }
  }

  // 5. Sections that a person changed although the two sides did not clash
  if (rules === 'choices') {
    const conflicts = new Set(prepared.conflicts.map((conflict) => conflict.path));
    for (const [path, resolution] of Object.entries(decisions.conflictResolutions))
      if (!conflicts.has(path) && isEdit(resolution))
        pushEditedFrames(flattenEditedTreeAtPath(resolution.edit, path));
    const order = insertMissing(insertMissing([...tgtMap.keys()], [...srcMap.keys()]), [
      ...baseMap.keys(),
    ]);
    const position = new Map(order.map((path, index) => [path, index]));
    const at = (frame: FlatNode) => position.get(frame.id) ?? order.length;
    resultFrames.sort((left, right) => at(left) - at(right));
  }

  return resultFrames;
}

// ── Internal helpers ──

/** Keeps `names` in order and puts each name that only `others` has after its neighbour there. */
export function insertMissing(names: string[], others: string[]): string[] {
  const known = new Set(names);
  const after = new Map<string | undefined, string[]>();
  let previous: string | undefined;
  for (const name of others) {
    if (known.has(name)) previous = name;
    else after.set(previous, [...(after.get(previous) ?? []), name]);
  }
  return [
    ...(after.get(undefined) ?? []),
    ...names.flatMap((name) => [name, ...(after.get(name) ?? [])]),
  ];
}

const isEdit = (resolution: MergeResolution | undefined): resolution is { edit: TreeNode } =>
  typeof resolution === 'object';

/** The choice settles the fields in conflict. Every other field keeps its merged value. */
/** Both sides' edits, with the fields in conflict taken from one side. */
export function frameWithConflictsFrom(
  base: FlatNode | undefined,
  src: FlatNode,
  tgt: FlatNode,
  conflicts: SlotConflict[],
  side: 'source' | 'target'
): FlatNode {
  const chosen = side === 'source' ? src : tgt;
  const merged = base
    ? mergeNonConflicting(base, src, tgt, 'shared')
    : { ...src, slots: { ...tgt.slots, ...src.slots } };
  const slots = { ...merged.slots };
  for (const { key } of conflicts) {
    const value = chosen.slots[key];
    if (value === undefined) delete slots[key];
    else slots[key] = value;
  }
  const typeConflict =
    src.type !== tgt.type && (!base || (src.type !== base.type && tgt.type !== base.type));
  return { ...merged, type: typeConflict ? chosen.type : merged.type, slots };
}

function mergeSlot(base?: SlotValue, src?: SlotValue, tgt?: SlotValue) {
  return mergeValues(
    base as MergeValue | undefined,
    src as MergeValue | undefined,
    tgt as MergeValue | undefined
  );
}

function framesEqual(a: FlatNode, b: FlatNode): boolean {
  if (a.type !== b.type) return false;
  const aKeys = Object.keys(a.slots);
  const bKeys = Object.keys(b.slots);
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every((k) => k in b.slots && deepEqual(a.slots[k], b.slots[k]));
}

function flattenEditedTreeAtPath(edit: TreeNode, conflictPath: string): FlatNode[] {
  const conflictSegments = conflictPath.split('/');
  const expectedKey = conflictSegments[conflictSegments.length - 1];
  if (edit.key !== expectedKey) {
    throw new Error(`Edited node key "${edit.key}" does not match conflict path "${conflictPath}"`);
  }

  const frames = flattenTree(edit);
  const localRoot = frames[0]?.id;
  if (!localRoot) return [];

  return frames.map((frame) => ({
    ...frame,
    id:
      frame.id === localRoot
        ? conflictPath
        : `${conflictPath}/${frame.id.slice(localRoot.length + 1)}`,
  }));
}

function removeFramesAtPath(frames: FlatNode[], path: string): void {
  for (let index = frames.length - 1; index >= 0; index--) {
    if (frames[index].id === path) frames.splice(index, 1);
  }
}

function findSlotConflicts(
  base: FlatNode | undefined,
  src: FlatNode | undefined,
  tgt: FlatNode | undefined,
  rules?: MergeRules
): SlotConflict[] {
  const conflicts: SlotConflict[] = [];
  const allKeys = new Set([
    ...Object.keys(base?.slots ?? {}),
    ...Object.keys(src?.slots ?? {}),
    ...Object.keys(tgt?.slots ?? {}),
  ]);

  for (const key of allKeys) {
    const baseVal: SlotValue | undefined = base?.slots[key];
    const srcVal: SlotValue | undefined = src?.slots[key];
    const tgtVal: SlotValue | undefined = tgt?.slots[key];

    if (deepEqual(srcVal, tgtVal)) continue;
    if (base && deepEqual(srcVal, baseVal)) continue;
    if (base && deepEqual(tgtVal, baseVal)) continue;
    if (mergesValues(rules) && base && !mergeSlot(baseVal, srcVal, tgtVal).conflicts.length)
      continue;

    conflicts.push({
      key,
      baseValue: baseVal,
      sourceValue: srcVal,
      targetValue: tgtVal,
    });
  }
  return conflicts;
}

function mergeNonConflicting(
  base: FlatNode,
  src: FlatNode,
  tgt: FlatNode,
  rules: MergeRules
): FlatNode {
  const slots: Record<string, SlotValue> = { ...base.slots };
  const allKeys = new Set([
    ...Object.keys(src.slots),
    ...Object.keys(tgt.slots),
    ...Object.keys(base.slots),
  ]);

  for (const key of allKeys) {
    const baseVal: SlotValue | undefined = base.slots[key];
    const srcVal: SlotValue | undefined = src.slots[key];
    const tgtVal: SlotValue | undefined = tgt.slots[key];

    const srcChanged = !deepEqual(srcVal, baseVal);
    const tgtChanged = !deepEqual(tgtVal, baseVal);

    if (mergesValues(rules) && srcChanged && tgtChanged) {
      const merged = mergeSlot(baseVal, srcVal, tgtVal).value;
      if (merged === undefined) delete slots[key];
      else slots[key] = merged as SlotValue;
    } else if (srcChanged) {
      if (srcVal === undefined) {
        delete slots[key];
      } else {
        slots[key] = srcVal;
      }
    } else if (tgtChanged) {
      if (tgtVal === undefined) {
        delete slots[key];
      } else {
        slots[key] = tgtVal;
      }
    }
  }
  const mergedType = tgt.type !== base.type && src.type === base.type ? tgt.type : src.type;
  return { ...src, type: mergedType, slots };
}
