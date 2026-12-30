import type { WorkspaceAuthoringView } from '@t3x-dev/api-client';
import { placeMoves } from '@/domain/changes/moves';
import { pathNames } from './draftFiles';
import { draftPathSegment } from './draftStructure';
import { readProjectFiles } from './projectFiles';

/** A recorded path, as State shows it. */
const shown = (path: string) => pathNames(path.replaceAll('"', '')).join('/');

/** The committed content with every moved file at its new place, by the paths that State shows. */
function placedBase(view: Pick<WorkspaceAuthoringView, 'base' | 'moves'>, rootKey: string) {
  const { document, root } = readProjectFiles(view.base, rootKey);
  const inFront = root === undefined ? '' : `${draftPathSegment(root)}/`;
  const inside = (path: string) => (path.startsWith(inFront) ? path.slice(inFront.length) : path);
  return placeMoves(
    document,
    view.moves?.map(({ from, to }) => ({ from: inside(from), to: inside(to) }))
  );
}

/** The files and folders that a draft moved, by the paths that State shows. */
export const draftMoves = (view: Pick<WorkspaceAuthoringView, 'base' | 'moves'>, rootKey: string) =>
  placedBase(view, rootKey).moves.map(({ from, to }) => ({
    from: shown(from),
    to: shown(to),
  }));
