import type { WorkspaceMove } from '@t3x-dev/api-client';
import { changeCrumbs, displayName, pathSteps } from '@/domain/changes/changePresentation';
import { moveChange } from '@/domain/changes/moves';
import { composeValuesEqual } from '@/domain/workspaces/composeObjectChanges';
import type { PullRequestChange } from './pullRequestChanges';
import { pointerSteps } from './pullRequestMergeReview';

type Entries = Record<string, unknown>;
const entriesOf = (value: unknown) =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Entries)
    : undefined;
const equal = (left: unknown, right: unknown) =>
  composeValuesEqual(
    left as Parameters<typeof composeValuesEqual>[0],
    right as Parameters<typeof composeValuesEqual>[1]
  );

const keysOf = (path: string) =>
  pathSteps(path).map((step) => (step.startsWith('"') ? (JSON.parse(step) as string) : step));

/** The keys that lead to a change. A single item of a list has no such address. */
function placeOf({ id }: PullRequestChange): string[] | undefined {
  const [node, pointer, item] = JSON.parse(id) as [string, string, string?];
  return item === undefined ? [...node.split('/'), ...pointerSteps(pointer)] : undefined;
}

function valueAt(value: unknown, keys: string[]) {
  return keys.reduce<unknown>((at, key) => {
    const entries = entriesOf(at);
    return entries && Object.hasOwn(entries, key) ? entries[key] : undefined;
  }, value);
}

/** What is left of a value without the entries at these places. Nothing left is undefined. */
function without(value: unknown, places: string[][]): unknown {
  if (places.some((place) => !place.length)) return undefined;
  const entries = places.length ? entriesOf(value) : undefined;
  if (!entries) return value;
  const left = Object.entries(entries).flatMap(([key, child]) => {
    const inside = places.filter((place) => place[0] === key).map((place) => place.slice(1));
    const rest = without(child, inside);
    return rest === undefined ? [] : [[key, rest] as const];
  });
  return left.length ? Object.fromEntries(left) : undefined;
}

/** The smallest place that holds everything that differs between two values. */
function difference(before: unknown, after: unknown, keys: string[] = []) {
  const [old, now] = [entriesOf(before), entriesOf(after)];
  if (old && now) {
    const changed = [...new Set([...Object.keys(old), ...Object.keys(now)])].filter(
      (key) => !equal(old[key], now[key])
    );
    if (changed.length === 1)
      return difference(old[changed[0]!], now[changed[0]!], [...keys, changed[0]!]);
  }
  return { keys, before, after };
}

/** The move that brought a section here, with the fields it had at its old place. */
export function movedSection(changes: readonly PullRequestChange[], path: string) {
  const move = changes.find(({ at, held }) => {
    return at && held !== undefined && `${path}/`.startsWith(`${at.source}/`);
  });
  if (!move) return undefined;
  const inside = path.slice(move.at!.source.length).split('/').filter(Boolean);
  const held = entriesOf(valueAt(move.held, inside));
  return held && { move, held, whole: !inside.length };
}

interface Side {
  change: PullRequestChange;
  /** Where the moved entry is inside the change. */
  inside: string[];
}
interface Pair {
  move: WorkspaceMove;
  gone: Side;
  come: Side;
}

/** The moves that share a change belong together, such as two files moved into one new folder. */
function groupsOf(pairs: Pair[]) {
  const groups: { pairs: Pair[]; changes: Set<PullRequestChange> }[] = [];
  for (const pair of pairs) {
    const sides = [pair.gone.change, pair.come.change];
    const touching = groups.filter(({ changes }) => sides.some((side) => changes.has(side)));
    for (const group of touching) groups.splice(groups.indexOf(group), 1);
    groups.push({
      pairs: [...touching.flatMap((group) => group.pairs), pair],
      changes: new Set([...touching.flatMap((group) => [...group.changes]), ...sides]),
    });
  }
  return groups;
}

/**
 * Shows a moved or renamed entry as one change in place of a removed and an added one. What was
 * edited inside it follows as its own row. Every row keeps the name of a change that the merge
 * knows, so a group without enough names stays as it was.
 */
export function withMoves(
  changes: PullRequestChange[],
  moves: readonly WorkspaceMove[] = []
): PullRequestChange[] {
  if (!moves.length) return changes;
  const places = changes.flatMap((change) => {
    const keys = change.conflict ? undefined : placeOf(change);
    return keys ? [{ change, keys }] : [];
  });
  const side = (kind: 'added' | 'removed', path: string): Side | undefined => {
    const keys = keysOf(path);
    const found = places.find(
      (place) => place.change.kind === kind && place.keys.every((key, index) => keys[index] === key)
    );
    return found && { change: found.change, inside: keys.slice(found.keys.length) };
  };
  const pairs = moves.flatMap((move): Pair[] => {
    const gone = side('removed', move.from);
    const come = side('added', move.to);
    return gone &&
      come &&
      valueAt(gone.change.before, gone.inside) !== undefined &&
      valueAt(come.change.proposed, come.inside) !== undefined
      ? [{ move, gone, come }]
      : [];
  });
  const replaced = new Map<PullRequestChange, PullRequestChange[]>();
  for (const group of groupsOf(pairs)) {
    const covered = [...group.changes].every((change) => {
      const sides = group.pairs.flatMap(({ gone, come }) => [gone, come]);
      const inside = sides.filter((entry) => entry.change === change).map((entry) => entry.inside);
      return without(change.before ?? change.proposed, inside) === undefined;
    });
    if (!covered) continue;
    const rows = group.pairs.flatMap(({ move, gone, come }) => {
      const before = valueAt(gone.change.before, gone.inside);
      const after = valueAt(come.change.proposed, come.inside);
      const moved = {
        ...moveChange(move),
        name: `${keysOf(move.from).join('.')} to ${keysOf(move.to).join('.')}`,
        at: { target: keysOf(move.from).join('/'), source: keysOf(move.to).join('/') },
        held: before,
      };
      if (equal(before, after)) return [moved];
      const edit = difference(before, after);
      const inside = [...keysOf(move.to), ...edit.keys];
      return [
        moved,
        {
          kind:
            edit.before === undefined
              ? ('added' as const)
              : edit.after === undefined
                ? ('removed' as const)
                : ('edited' as const),
          crumbs: [...changeCrumbs(move.to), ...edit.keys.map(displayName)],
          name: inside.join('.'),
          before: edit.before,
          after: edit.after,
          at: {
            target: [...keysOf(move.from), ...edit.keys].join('/'),
            source: inside.join('/'),
          },
        },
      ];
    });
    const names = [...group.changes].sort(
      (left, right) => Number(right.kind === 'added') - Number(left.kind === 'added')
    );
    if (rows.length > names.length) continue;
    const added = names[0]!;
    replaced.set(
      added,
      rows.map((row, index) => ({
        id: names[index]!.id,
        path: added.path,
        conflict: false,
        decision: names[index]!.decision,
        proposed: row.after,
        ...row,
      }))
    );
    for (const change of names.slice(1)) replaced.set(change, []);
  }
  return changes.flatMap((change) => replaced.get(change) ?? [change]);
}
