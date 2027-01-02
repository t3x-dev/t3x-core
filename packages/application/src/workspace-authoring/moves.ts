import { type YOpsStep, yopsPathOfPlace, yopsPlaceOfPath } from '@t3x-dev/core';
import { applyDraftYOps } from './document';
import { mappingGet, replayToRevision } from './replay';
import type { DraftActionLedger, DraftDocument } from './types';

/** One item that kept its identity at a new place or under a new name. */
export interface DraftMove {
  readonly from: string;
  readonly to: string;
}

/** Each move is replayed on the whole content, so a huge reorganisation must not hold the server. */
const MOST_MOVES = 200;

const depth = (path: string) => path.split('/').length;

/** Where each item of one revision is in another, read from the recorded identities. */
function relocated(ledger: DraftActionLedger, before: number, after: number): DraftMove[] {
  const at = (revision: number) =>
    ledger.lineage.filter(
      (entry) =>
        entry.fromRevision <= revision && (entry.toRevision === null || revision < entry.toRevision)
    );
  const next = new Map(at(after).map((entry) => [entry.nodeId, entry.path]));
  return at(before).flatMap(({ nodeId, path }) => {
    const to = next.get(nodeId);
    return to === undefined || to === path ? [] : [{ from: path, to }];
  });
}

/** The steps that take one named entry to a place, with the sections on the way that are missing. */
export function moveSteps(document: DraftDocument, { from, to }: DraftMove): YOpsStep[] {
  const [source, target] = [yopsPlaceOfPath(from), yopsPlaceOfPath(to)];
  const at = target.lastIndexOf('/');
  const name = target
    .slice(at + 1)
    .replaceAll('~1', '/')
    .replaceAll('~0', '~');
  if (source.slice(0, source.lastIndexOf('/')) === target.slice(0, at))
    return [{ rename: source, to: name }];
  const sections = target.slice(0, at).split('/').slice(1);
  const missing = sections.flatMap((section, depth): YOpsStep[] => {
    const place = `/${sections.slice(0, depth + 1).join('/')}`;
    if (mappingGet(document, yopsPathOfPlace(place)) !== undefined) return [];
    return [
      {
        add: {},
        in: place.slice(0, place.lastIndexOf('/')),
        name: section.replaceAll('~1', '/').replaceAll('~0', '~'),
      },
    ];
  });
  return [...missing, { move: source, in: target.slice(0, at), name }];
}

/**
 * The fewest moves that explain where every item went. They run in order on `base`:
 * an item inside a moved section is only listed when it also moved within or out of it.
 * A pair that cannot run this way, such as two items that traded places, is left out,
 * and so is everything past the limit. Those show as ordinary changes.
 */
export function simplestMoves(base: DraftDocument, pairs: readonly DraftMove[]): DraftMove[] {
  const moves: DraftMove[] = [];
  const ordered = [...pairs].sort(
    (a, b) => depth(a.from) - depth(b.from) || depth(a.to) - depth(b.to)
  );
  let document = base;
  let tried = 0;
  for (const pair of ordered) {
    const from = moves.reduce(
      (path, move) =>
        path === move.from || path.startsWith(`${move.from}/`)
          ? move.to + path.slice(move.from.length)
          : path,
      pair.from
    );
    if (from === pair.to) continue;
    if (++tried > MOST_MOVES) break;
    const move = { from, to: pair.to };
    const result = applyDraftYOps(document, moveSteps(document, move));
    if (!result.ok) continue;
    document = result.doc;
    moves.push(move);
  }
  return moves;
}

/** What people moved or renamed between two revisions of a Draft. For display only. */
export function draftMoves(
  ledger: DraftActionLedger,
  base: DraftDocument = ledger.base,
  before = 0,
  after = ledger.compositionRevision
): DraftMove[] {
  return simplestMoves(base, relocated(ledger, before, after));
}

/** What one saved edit moved or renamed. */
export function actionMoves(
  ledger: DraftActionLedger,
  action: { beforeRevision: number; afterRevision: number }
): DraftMove[] {
  const { beforeRevision, afterRevision } = action;
  return draftMoves(
    ledger,
    replayToRevision(ledger, beforeRevision),
    beforeRevision,
    afterRevision
  );
}
