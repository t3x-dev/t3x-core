/**
 * L3 — imperative "diff two commits by hash" helper for the canvas
 * commit-history panel.
 */

import { type DiffResponse, getTreeDiff } from '@/infrastructure/treeDiff';

export function fetchTreeDiff(
  baseHash: string,
  targetHash: string,
  projectId?: string
): Promise<DiffResponse> {
  return getTreeDiff(baseHash, targetHash, projectId);
}

export type { DiffResponse };
