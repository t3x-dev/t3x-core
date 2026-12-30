import type { WorkspaceAuthoringView } from '@t3x-dev/api-client';
import { placeMoves } from '@/domain/changes/moves';
import { composeValuesEqual } from './composeObjectChanges';
import { filesIn, pathNames } from './draftFiles';
import { draftPathSegment } from './draftStructure';
import { readProjectFiles } from './projectFiles';

export interface DraftFileChange {
  path: string;
  kind: 'New' | 'Changed' | 'Moved' | 'Deleted';
  /** Where a moved file was. */
  from?: string;
}

const same = (left: unknown, right: unknown) => composeValuesEqual(left as never, right as never);

/** The content without its files, to see whether anything else is different. */
function withoutFiles(value: unknown): unknown {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
  const kept = Object.entries(value).flatMap(([key, child]) => {
    if (filesIn({ [key]: child }).length === 0) return [[key, child] as const];
    const rest = withoutFiles(child);
    const file = filesIn({ [key]: child })[0]!.keys.length === 1;
    return file || same(rest, {}) ? [] : [[key, rest] as const];
  });
  return Object.fromEntries(kept);
}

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

/** The files a draft adds, changes, moves or deletes, by the paths that State shows. */
export function draftFileChanges(
  view: Pick<WorkspaceAuthoringView, 'base' | 'current' | 'moves'>,
  rootKey: string
): { files: DraftFileChange[]; other: boolean } {
  const placed = placedBase(view, rootKey);
  const { before } = placed;
  const after = readProjectFiles(view.current, rootKey).document;
  const origin = (path: string) =>
    placed.moves.reduceRight((now, move) => {
      const to = shown(move.to);
      return now === to || now.startsWith(`${to}/`) ? shown(move.from) + now.slice(to.length) : now;
    }, path);
  const read = (document: unknown) =>
    new Map(filesIn(document).map(({ keys, value }) => [keys.join('/'), value]));
  const old = read(before);
  const now = read(after);
  const files = [...now].flatMap(([path, value]): DraftFileChange[] => {
    if (!old.has(path)) return [{ path, kind: 'New' }];
    const from = origin(path);
    if (from !== path) return [{ path, kind: 'Moved', from }];
    return same(old.get(path), value) ? [] : [{ path, kind: 'Changed' }];
  });
  for (const path of old.keys())
    if (!now.has(path)) files.push({ path: origin(path), kind: 'Deleted' });
  files.sort((left, right) => left.path.localeCompare(right.path));
  return { files, other: !same(withoutFiles(before), withoutFiles(after)) };
}
