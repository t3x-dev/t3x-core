import type { WorkspaceMove } from '@t3x-dev/api-client';
import type { YValue } from '@t3x-dev/yops';
import { moveInDocument } from '@t3x-dev/yops/move';
import { changeCrumbs, pathSteps } from './changePresentation';

/** Put moved items at their new places in the earlier content, so only real edits are left to
 * compare. A move that does not run on this content is left out and shows as an ordinary change. */
export function placeMoves<Value>(before: Value, moves: readonly WorkspaceMove[] = []) {
  let document = before;
  const placed: WorkspaceMove[] = [];
  for (const { from, to } of moves) {
    const moved = moveInDocument(document as YValue, from, to);
    if (moved === null) continue;
    document = moved as Value;
    placed.push({ from, to });
  }
  return { before: document, moves: placed };
}

const parent = (path: string) => pathSteps(path).slice(0, -1).join('/');
const place = (crumbs: readonly string[]) => crumbs.join(' › ') || 'Document';

/** A move changes where an item is. A rename changes what it is called. Both read as one update. */
export function moveChange({ from, to }: WorkspaceMove, title?: string) {
  const crumbs = changeCrumbs(to, title);
  const renamed = parent(from) === parent(to);
  let old = changeCrumbs(from);
  let now = changeCrumbs(to);
  if (renamed) return { kind: 'renamed' as const, crumbs, before: old.at(-1)!, after: now.at(-1)! };
  if (pathSteps(from).at(-1) === pathSteps(to).at(-1)) {
    old = old.slice(0, -1);
    now = now.slice(0, -1);
  }
  // Name only the part of the place that differs.
  while (old.length > 1 && now.length > 1 && old[0] === now[0]) {
    old = old.slice(1);
    now = now.slice(1);
  }
  return { kind: 'moved' as const, crumbs, before: place(old), after: place(now) };
}

/** Both places are recorded and they differ, so the item itself was moved or renamed. */
export function isMoved<Card extends { beforePath?: string; afterPath?: string }>(
  card: Card
): card is Card & { beforePath: string; afterPath: string } {
  return !!card.beforePath && !!card.afterPath && card.beforePath !== card.afterPath;
}
