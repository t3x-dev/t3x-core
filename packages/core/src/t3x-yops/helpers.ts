import type { TreeNode } from '../semantic/types';

/** Find a node by slash-separated path in a tree array. */
export function findNode(trees: TreeNode[], path: string): TreeNode | undefined {
  const segments = path.split('/');
  let current: TreeNode | undefined;
  current = trees.find((t) => t.key === segments[0]);
  if (!current) return undefined;
  for (let i = 1; i < segments.length; i++) {
    current = current.children.find((c) => c.key === segments[i]);
    if (!current) return undefined;
  }
  return current;
}
