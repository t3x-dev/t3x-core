/**
 * Fetch the difference between two exact commits.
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
