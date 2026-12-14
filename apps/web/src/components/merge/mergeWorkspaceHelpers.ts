import type { MergeDecision, MergeResult, SemanticContent, TreeNode } from '@t3x-dev/core';
import type { TreeResolution } from './ConflictCard';

/**
 * Find a TreeNode by slash-delimited path (e.g. "hangzhou_trip/dining")
 */
export function findNodeByPath(trees: TreeNode[], path: string): TreeNode | null {
  const segments = path.split('/');
  const root = trees.find((t) => t.key === segments[0]);
  if (!root) return null;
  let current = root;
  for (let i = 1; i < segments.length; i++) {
    const child = current.children.find((c) => c.key === segments[i]);
    if (!child) return null;
    current = child;
  }
  return current;
}

/**
 * Look up a TreeNode from source or target content by path
 */
export function findNode(
  sourceContent: SemanticContent | undefined,
  targetContent: SemanticContent | undefined,
  path: string
): TreeNode | null {
  if (sourceContent) {
    const node = findNodeByPath(sourceContent.trees, path);
    if (node) return node;
  }
  if (targetContent) {
    const node = findNodeByPath(targetContent.trees, path);
    if (node) return node;
  }
  return null;
}

/** Convert the tree workspace selections into the deterministic core contract. */
export function buildMergeDecision(
  mergeResult: MergeResult,
  resolutions: Map<string, TreeResolution>,
  keepSource: Set<string>,
  keepTarget: Set<string>,
  sourceContent?: SemanticContent,
  targetContent?: SemanticContent
): MergeDecision {
  const conflictResolutions: MergeDecision['conflictResolutions'] = {};

  for (const conflict of mergeResult.conflicts) {
    const resolution = resolutions.get(conflict.path);
    if (!resolution) continue;
    if (resolution.type === 'edit') {
      conflictResolutions[conflict.path] = { edit: resolution.edit };
      continue;
    }
    if (resolution.type !== 'per-slot') {
      conflictResolutions[conflict.path] = resolution.type;
      continue;
    }

    const sourceNode = sourceContent ? findNodeByPath(sourceContent.trees, conflict.path) : null;
    const targetNode = targetContent ? findNodeByPath(targetContent.trees, conflict.path) : null;
    const sourceSlots = sourceNode?.slots ?? {};
    const targetSlots = targetNode?.slots ?? {};
    const slots = { ...conflict.autoMergedSlots };
    if (!conflict.autoMergedSlots) {
      const conflictKeys = new Set(conflict.slotConflicts.map((item) => item.key));
      for (const key of new Set([...Object.keys(sourceSlots), ...Object.keys(targetSlots)])) {
        if (!conflictKeys.has(key)) slots[key] = sourceSlots[key] ?? targetSlots[key];
      }
    }
    for (const { key, sourceValue, targetValue } of conflict.slotConflicts) {
      const value = resolution.slotChoices[key] === 'source' ? sourceValue : targetValue;
      if (value !== undefined) slots[key] = value;
    }
    conflictResolutions[conflict.path] = {
      edit: {
        key: sourceNode?.key ?? targetNode?.key ?? conflict.path.split('/').at(-1) ?? conflict.path,
        slots,
        children: sourceNode?.children ?? targetNode?.children ?? [],
      },
    };
  }

  return {
    conflictResolutions,
    keepFromSource: [...keepSource],
    keepFromTarget: [...keepTarget],
    keepRelationsFromSource: true,
    keepRelationsFromTarget: true,
  };
}
