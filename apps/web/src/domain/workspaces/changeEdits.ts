import type { WorkspaceMove } from '@t3x-dev/api-client';
import { pathSteps } from '@/domain/changes/changePresentation';

/** Quotes around a step are optional, so compare without them. */
const steps = (path: string) => pathSteps(path).map((step) => step.replace(/\\?"/g, ''));

function overlap(left: readonly string[], right: readonly string[]) {
  const length = Math.min(left.length, right.length);
  return left.slice(0, length).every((step, index) => step === right[index]);
}

const equal = (left: readonly string[], right: readonly string[]) =>
  left.length === right.length && overlap(left, right);

export interface ChangedPlace {
  id: string;
  path: string;
  /** Set on the row that shows the move itself. */
  move?: WorkspaceMove;
}

/**
 * The newest edit that wrote each changed field, a part of it, or the object that holds it.
 * A moved item belongs to the edit that moved it, and an older edit inside it is found at the
 * place where the item was then. `edits` are oldest first.
 */
export function editsByChange<Edit extends { paths?: readonly string[] }>(
  changes: readonly (string | ChangedPlace)[],
  edits: readonly Edit[]
): Map<string, Edit> {
  const newest = edits.map((edit) => ({ edit, paths: (edit.paths ?? []).map(steps) })).reverse();
  const fields = changes.map(
    (change): ChangedPlace => (typeof change === 'string' ? { id: change, path: change } : change)
  );
  const moves = fields.flatMap(({ move }) => {
    if (!move) return [];
    const places = [steps(move.to), steps(move.from)];
    const found = newest.find(({ paths }) =>
      places.some((place) => paths.some((path) => equal(path, place)))
    );
    return [{ from: places[1]!, to: places[0]!, edit: found?.edit }];
  });
  return new Map(
    fields.flatMap(({ id, path, move }) => {
      const now = steps(path);
      const match = (wanted: readonly (readonly string[])[], skip: readonly unknown[] = []) =>
        newest.find(
          ({ edit, paths }) =>
            !skip.includes(edit) && paths.some((step) => wanted.some((at) => overlap(step, at)))
        )?.edit;
      const held = moves.filter(({ to }) => to.length <= now.length && overlap(to, now));
      const edit = move
        ? (moves.find(({ to }) => equal(to, now))?.edit ?? match([now]))
        : (match(
            [now, ...held.map(({ from, to }) => [...from, ...now.slice(to.length)])],
            held.map((item) => item.edit)
          ) ?? match([now]));
      return edit ? [[id, edit] as const] : [];
    })
  );
}

/** Whether a person typed everything that a changed place now holds. `edits` are oldest first. */
export function typedByPerson(
  path: string,
  edits: readonly { paths?: readonly string[]; channel: string; actor: { kind: string } }[]
): boolean {
  const place = steps(path);
  for (const { paths = [], channel, actor } of [...edits].reverse()) {
    const written = paths.map(steps).filter((step) => overlap(step, place));
    if (!written.length) continue;
    if (channel !== 'manual' || actor.kind !== 'human') return false;
    // This edit wrote the whole place, so nothing older is left in it.
    if (written.some((step) => step.length <= place.length)) return true;
  }
  return true;
}
