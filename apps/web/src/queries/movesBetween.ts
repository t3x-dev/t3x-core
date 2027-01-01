import type { WorkspaceMove } from '@t3x-dev/api-client';
import { getCommitMoves } from '@/infrastructure/commits';

/** What moved from one version to another. The first one can also be the newer one. */
export async function fetchMovesBetween(
  projectId: string,
  base: string,
  target: string
): Promise<WorkspaceMove[]> {
  const forward = await getCommitMoves(projectId, base, target);
  if (forward.length) return forward;
  const back = await getCommitMoves(projectId, target, base);
  return back.toReversed().map(({ from, to }) => ({ from: to, to: from }));
}
