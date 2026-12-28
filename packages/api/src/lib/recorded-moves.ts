import { applyNativeYOps, type NativeYValue, parseNativeYOpsPath } from '@t3x-dev/core';
import {
  type AnyDB,
  findTransitionCommitReceipt,
  getTransitionCommit,
  getTransitionProposalPreparation,
  getVerifiedTransitionCommitGraph,
} from '@t3x-dev/storage';

/** One mapping entry that an author renamed or moved, as the keys that lead to it. */
export interface RecordedMove {
  from: string[];
  to: string[];
}

const PARENT_CACHE_LIMIT = 10_000;
const parentCache = new Map<string, readonly string[]>();
const moveCache = new Map<string, RecordedMove[]>();

const startsWith = (path: readonly string[], prefix: readonly string[]) =>
  prefix.length <= path.length && prefix.every((key, index) => path[index] === key);

const samePath = (left: readonly string[], right: readonly string[]) =>
  left.length === right.length && startsWith(left, right);

export const encodeMovePath = (path: readonly string[]) =>
  path.map((key) => JSON.stringify(key)).join('/');

/** The path as a person writes it. */
export const writtenMovePath = (path: readonly string[]) => path.join('/');

/** Keys of a path, or null when it goes through a list. Only named entries keep an identity. */
export function mappingPathKeys(path: string): string[] | null {
  const keys: string[] = [];
  for (const segment of parseNativeYOpsPath(path)) {
    if (segment.type !== 'key') return null;
    keys.push(segment.value);
  }
  return keys.length ? keys : null;
}

/** Read the moves an author asked for. Nothing is inferred from similar content. */
export function operationMoves(operations: readonly unknown[]): RecordedMove[] {
  return operations.flatMap((operation): RecordedMove[] => {
    const { rename, move } = operation as {
      rename?: { path: string; to: string };
      move?: { from: string; to: string };
    };
    const from = rename ? mappingPathKeys(rename.path) : move ? mappingPathKeys(move.from) : null;
    if (!from) return [];
    const to = rename ? [...from.slice(0, -1), rename.to] : mappingPathKeys(move!.to);
    return to && !samePath(from, to) ? [{ from, to }] : [];
  });
}

export function valueAtKeys(document: unknown, path: readonly string[]): unknown {
  let current = document;
  for (const key of path) {
    if (
      current === null ||
      typeof current !== 'object' ||
      Array.isArray(current) ||
      !Object.hasOwn(current, key)
    )
      return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

/** Where a path ends up after the moves. */
export function followMoves(moves: readonly RecordedMove[], path: readonly string[]): string[] {
  return moves.reduce<string[]>(
    (current, move) =>
      startsWith(current, move.from) ? [...move.to, ...current.slice(move.from.length)] : current,
    [...path]
  );
}

/** Where the entry at a path was before the moves. */
export function traceMoves(moves: readonly RecordedMove[], path: readonly string[]): string[] {
  return followMoves(
    [...moves].reverse().map(({ from, to }) => ({ from: to, to: from })),
    path
  );
}

/** Replay moves on another version of the document. A move that no longer applies is skipped. */
export function applyMoves<T>(
  document: T,
  moves: readonly RecordedMove[]
): { document: T; applied: RecordedMove[]; occupied: RecordedMove[] } {
  let current = document;
  const applied: RecordedMove[] = [];
  const occupied: RecordedMove[] = [];
  for (const move of moves) {
    if (valueAtKeys(current, move.from) === undefined) continue;
    const result =
      valueAtKeys(current, move.to) === undefined
        ? applyNativeYOps(current as NativeYValue, [
            { move: { from: encodeMovePath(move.from), to: encodeMovePath(move.to) } },
          ])
        : null;
    if (!result?.ok) {
      occupied.push(move);
      continue;
    }
    current = result.doc as T;
    applied.push(move);
  }
  return { document: current, applied, occupied };
}

/** An entry that both sides moved, but to different places. No automatic choice is safe. */
export function movedApart(left: readonly RecordedMove[], right: readonly RecordedMove[]) {
  for (const [index, move] of left.entries()) {
    const origin = traceMoves(left.slice(0, index), move.from);
    const [ours, theirs] = [followMoves(left, origin), followMoves(right, origin)];
    if (samePath(theirs, origin) || samePath(ours, origin) || samePath(ours, theirs)) continue;
    return {
      from: writtenMovePath(origin),
      left: writtenMovePath(ours),
      right: writtenMovePath(theirs),
    };
  }
  return null;
}

async function parentsOf(db: AnyDB, projectId: string, digest: string) {
  const key = `${projectId}:${digest}`;
  const cached = parentCache.get(key);
  if (cached) return cached;
  const stored = await getTransitionCommit(db, projectId, digest);
  if (!stored) return [];
  const parents = stored.commit.parents.map((parent) => parent.digest);
  if (parentCache.size >= PARENT_CACHE_LIMIT) parentCache.clear();
  parentCache.set(key, parents);
  return parents;
}

/** Moves saved with one Commit's own Draft. The Commit itself only keeps the resulting edits. */
async function ownMoves(db: AnyDB, projectId: string, digest: string): Promise<RecordedMove[]> {
  const key = `${projectId}:${digest}`;
  const cached = moveCache.get(key);
  if (cached) return cached;
  const moves = await readOwnMoves(db, projectId, digest);
  if (moveCache.size >= PARENT_CACHE_LIMIT) moveCache.clear();
  moveCache.set(key, moves);
  return moves;
}

async function readOwnMoves(db: AnyDB, projectId: string, digest: string) {
  const receipt = await findTransitionCommitReceipt(db, projectId, digest);
  if (!receipt) return [];
  const stored = await getTransitionProposalPreparation(db, receipt.transitionId);
  // The saved Draft holds the whole project. Only read it when it can contain a move.
  if (!stored || !/"(?:move|rename)":/.test(stored.canonicalJson)) return [];
  const preparation = JSON.parse(stored.canonicalJson);
  if (preparation?.schema !== 't3x.application/workspace-authoring-preparation/v1') return [];
  return (preparation.ledger.actions as { operations: unknown[] }[]).flatMap((action) =>
    operationMoves(action.operations)
  );
}

/** Commits reachable from a head but not from the excluded one, oldest first. */
async function commitsSince(
  db: AnyDB,
  projectId: string,
  head: string,
  exclude: string | null
): Promise<string[]> {
  const known = new Set<string>();
  const queue = exclude ? [exclude] : [];
  while (queue.length) {
    const digest = queue.pop()!;
    if (known.has(digest)) continue;
    known.add(digest);
    queue.push(...(await parentsOf(db, projectId, digest)));
  }
  const ordered: string[] = [];
  const stack = [{ digest: head, expanded: false }];
  while (stack.length) {
    const { digest, expanded } = stack.pop()!;
    if (expanded) {
      ordered.push(digest);
      continue;
    }
    if (known.has(digest)) continue;
    known.add(digest);
    stack.push({ digest, expanded: true });
    for (const parent of await parentsOf(db, projectId, digest))
      stack.push({ digest: parent, expanded: false });
  }
  return ordered;
}

/** Every move made after one Commit and up to another, oldest first. */
export async function movesSince(
  db: AnyDB,
  projectId: string,
  head: string | null,
  exclude: string | null
): Promise<RecordedMove[]> {
  if (!head || head === exclude) return [];
  const moves: RecordedMove[] = [];
  for (const digest of await commitsSince(db, projectId, head, exclude))
    moves.push(...(await ownMoves(db, projectId, digest)));
  return moves;
}

/** Moves between a Commit and its first parent. A merge brings in the moves of the merged branch. */
export async function commitMoves(
  db: AnyDB,
  projectId: string,
  digest: string,
  parents: readonly string[]
): Promise<RecordedMove[]> {
  return parents.length > 1
    ? movesSince(db, projectId, digest, parents[0]!)
    : ownMoves(db, projectId, digest);
}

/**
 * An edit inside an entry that is no longer there would silently create a partial copy at the old
 * path. Find that edit and say where the entry went. Writing a whole new entry stays possible.
 */
export async function movedEditTarget(
  db: AnyDB,
  input: {
    projectId: string;
    refHead: string | null;
    document: unknown;
    draftOperations: readonly unknown[];
    operations: readonly unknown[];
  }
): Promise<{ from: string; to: string } | null> {
  const written = input.operations.flatMap((operation) => {
    const fields = Object.values(operation as object)[0] as { path?: unknown } | undefined;
    const keys = typeof fields?.path === 'string' ? mappingPathKeys(fields.path) : null;
    return keys ? [keys] : [];
  });
  const orphaned = written.filter(
    (path) => path.length > 1 && valueAtKeys(input.document, path.slice(0, -1)) === undefined
  );
  if (!orphaned.length) return null;
  const moves = [
    ...(await movesSince(db, input.projectId, input.refHead, null)),
    ...operationMoves(input.draftOperations),
  ];
  for (const path of orphaned) {
    const index = moves
      .map((move) => path.length > move.from.length && startsWith(path, move.from))
      .lastIndexOf(true);
    const move = moves[index];
    if (!move || valueAtKeys(input.document, move.from) !== undefined) continue;
    if (written.some((other) => samePath(other, move.from))) continue;
    const to = followMoves(moves.slice(index), move.from);
    if (valueAtKeys(input.document, to) === undefined) continue;
    return { from: writtenMovePath(move.from), to: writtenMovePath(to) };
  }
  return null;
}

const FILE_NAME = /\.(?:ya?ml|json|md)$/i;

/** Every entry named like a file, as the keys that lead to it. */
function filePaths(document: unknown, keys: string[] = []): string[][] {
  if (document === null || typeof document !== 'object' || Array.isArray(document)) return [];
  return Object.entries(document).flatMap(([key, value]) =>
    FILE_NAME.test(key) ? [[...keys, key]] : filePaths(value, [...keys, key])
  );
}

/**
 * A file name stays with its file after a move, so a link to it can never open another file.
 * Find a new file that would take such a name. Adding a removed file again brings back that file.
 */
export async function reservedFileName(
  db: AnyDB,
  input: {
    projectId: string;
    refHead: string | null;
    before: unknown;
    after: unknown;
    draftOperations: readonly unknown[];
    operations: readonly unknown[];
  }
): Promise<{ name: string; owner: string } | null> {
  const created = filePaths(input.after).filter(
    (path) => valueAtKeys(input.before, path) === undefined
  );
  if (!created.length) return null;
  const moves = [
    ...(await movesSince(db, input.projectId, input.refHead, null)),
    ...operationMoves(input.draftOperations),
    ...operationMoves(input.operations),
  ];
  for (const path of created) {
    const index = moves.map((move) => startsWith(path, move.from)).lastIndexOf(true);
    if (index < 0) continue;
    const owner = followMoves(moves.slice(index), path);
    // The file itself came back to an earlier name.
    if (samePath(owner, path)) continue;
    // A moved folder only reserves the names of files that it held.
    if (!samePath(path, moves[index]!.from) && valueAtKeys(input.after, owner) === undefined)
      continue;
    return { name: writtenMovePath(path), owner: writtenMovePath(owner) };
  }
  return null;
}

type Located = { keys: string[]; value: unknown };

/** The entry at a written path. An entry name may itself contain a slash. */
export function entryAtWrittenPath(document: unknown, written: string): Located | null {
  const parts = written.split('/').filter(Boolean);
  const walk = (value: unknown, index: number, keys: string[]): Located | null => {
    if (index === parts.length) return keys.length ? { keys, value } : null;
    if (value === null || typeof value !== 'object') return null;
    for (let end = index + 1; end <= parts.length; end++) {
      const key = parts.slice(index, end).join('/');
      if (!Object.hasOwn(value, key)) continue;
      const found = walk((value as Record<string, unknown>)[key], end, [...keys, key]);
      if (found) return found;
    }
    return null;
  };
  return walk(document, 0, []);
}

export interface LocatedEntry {
  /** Where the entry is now, or null when the branch no longer has it. */
  path: string | null;
  value?: unknown;
  moved: boolean;
}

/**
 * Find an entry on a branch by a path it had. With a Commit, the path is read as it was in that
 * Commit, so the pair keeps pointing at one entry however often it moves. Without one, a path that
 * is in use wins, and a path that is free leads to the entry that last left it.
 */
export async function locateEntry(
  db: AnyDB,
  input: { projectId: string; refHead: string; path: string; commit?: string }
): Promise<LocatedEntry | null> {
  const { projectId, refHead } = input;
  const read = async (digest: string) =>
    (await getVerifiedTransitionCommitGraph(db, projectId, digest))?.state.value;
  const document = await read(refHead);
  const at = (keys: readonly string[], from: readonly string[]): LocatedEntry => {
    const value = valueAtKeys(document, keys);
    if (value === undefined) return { path: null, moved: false };
    return { path: writtenMovePath(keys), value, moved: !samePath(keys, from) };
  };

  if (input.commit) {
    const original = entryAtWrittenPath(
      input.commit === refHead ? document : await read(input.commit),
      input.path
    );
    if (!original) return null;
    // The Commit can be on another branch: go back to what both share, then forward.
    const shared = traceMoves(
      await movesSince(db, projectId, input.commit, refHead),
      original.keys
    );
    return at(
      followMoves(await movesSince(db, projectId, refHead, input.commit), shared),
      original.keys
    );
  }

  const current = entryAtWrittenPath(document, input.path);
  if (current) return at(current.keys, current.keys);
  const keys = input.path.split('/').filter(Boolean);
  const moves = await movesSince(db, projectId, refHead, null);
  const left = moves.map((move) => startsWith(keys, move.from)).lastIndexOf(true);
  if (left < 0) return null;
  return at(followMoves(moves.slice(left), keys), keys);
}
