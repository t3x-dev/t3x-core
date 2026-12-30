import { isDeepStrictEqual } from 'node:util';
import { documentFields } from '@t3x-dev/application';
import {
  applyNativeYOps,
  decodeRepositorySemanticState,
  type NativeYValue,
  parseNativeYOpsPath,
  REPOSITORY_SEMANTIC_CONTENT_DOMAIN,
} from '@t3x-dev/core';
import {
  type AnyDB,
  DraftAuthoringConflictError,
  findTransitionCommitReceipt,
  getTransitionCommit,
  getTransitionProposalPreparation,
  getVerifiedTransitionCommitGraph,
} from '@t3x-dev/storage';
import { orderDocument, readFieldOrder } from './field-order';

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

/**
 * Keep the moves of entries that the shared version already had. An entry that one side created is
 * a different one from an entry that the other side created with the same name.
 */
export function movesOfShared(shared: unknown, moves: readonly RecordedMove[]): RecordedMove[] {
  return moves.filter(
    (move, index) => valueAtKeys(shared, traceMoves(moves.slice(0, index), move.from)) !== undefined
  );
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

/** Every operation an author saved in the Draft behind a Proposal. */
export function authoredOperations(preparation: unknown): unknown[] {
  const saved = preparation as
    | { schema?: string; ledger: { actions: { operations: unknown[] }[] } }
    | null
    | undefined;
  return saved?.schema === 't3x.application/workspace-authoring-preparation/v1'
    ? saved.ledger.actions.flatMap((action) => action.operations)
    : [];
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
  return operationMoves(authoredOperations(JSON.parse(stored.canonicalJson)));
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
  return takenName(created, moves, (owner, path) => {
    const held = valueAtKeys(input.after, owner);
    // Without a recorded move, unchanged content shows that the file itself went back.
    const wentBack =
      held === undefined &&
      isDeepStrictEqual(valueAtKeys(input.before, owner), valueAtKeys(input.after, path));
    return wentBack ? 'same file' : held !== undefined;
  });
}

/**
 * A merge can bring in a new file under a name that a file on the other branch has left. Neither
 * branch could see that alone.
 */
export async function reservedMergeName(
  db: AnyDB,
  input: {
    projectId: string;
    base: unknown;
    source: { digest: string; value: unknown };
    target: { digest: string; value: unknown };
  }
): Promise<{ name: string; owner: string; side: 'source' | 'target' } | null> {
  for (const side of ['source', 'target'] as const) {
    const [ours, theirs] = [input[side], input[side === 'source' ? 'target' : 'source']];
    const created = filePaths(ours.value).filter(
      (path) =>
        valueAtKeys(theirs.value, path) === undefined && valueAtKeys(input.base, path) === undefined
    );
    if (!created.length) continue;
    const moves = [
      ...(await movesSince(db, input.projectId, theirs.digest, null)),
      ...(await movesSince(db, input.projectId, ours.digest, theirs.digest)),
    ];
    const taken = takenName(
      created,
      moves,
      (owner) =>
        valueAtKeys(theirs.value, owner) !== undefined ||
        valueAtKeys(ours.value, owner) !== undefined
    );
    if (taken) return { ...taken, side };
  }
  return null;
}

function takenName(
  created: readonly string[][],
  moves: readonly RecordedMove[],
  holds: (owner: string[], path: string[]) => boolean | 'same file'
): { name: string; owner: string } | null {
  for (const path of created) {
    const index = moves.map((move) => startsWith(path, move.from)).lastIndexOf(true);
    if (index < 0) continue;
    const owner = followMoves(moves.slice(index), path);
    // The file itself came back to an earlier name.
    if (samePath(owner, path)) continue;
    const held = holds(owner, path);
    if (held === 'same file') continue;
    // A moved folder only reserves the names of files that it held.
    if (!held && !samePath(path, moves[index]!.from)) continue;
    return { name: writtenMovePath(path), owner: writtenMovePath(owner) };
  }
  return null;
}

/** A new file asks for a name that belongs to a file that has moved. */
export class ReservedFileNameError extends DraftAuthoringConflictError {
  constructor({ name, owner }: { name: string; owner: string }) {
    super(`The name "${name}" belongs to the file that moved to "${owner}". Choose another name.`);
    this.name = 'ReservedFileNameError';
  }
}

/** The document as State shows it. A project with a schema stores the same content as trees. */
function shownDocument(state: Parameters<typeof decodeRepositorySemanticState>[0] | undefined) {
  const value = state?.value as { domain?: unknown } | null | undefined;
  if (!state || value?.domain !== REPOSITORY_SEMANTIC_CONTENT_DOMAIN) return state?.value;
  return Object.fromEntries(
    decodeRepositorySemanticState(state).trees.map((tree) => [tree.key, documentFields(tree)])
  );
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

/** Every path an entry had, from the newest move back. */
function namesBefore(moves: readonly RecordedMove[], path: readonly string[]): string[][] {
  const names = [[...path]];
  for (const move of [...moves].reverse()) {
    const name = traceMoves([move], names.at(-1)!);
    if (!samePath(name, names.at(-1)!)) names.push(name);
  }
  return names;
}

/** Nothing can move onto an entry that is still there, so a move to its path means it was removed. */
function nameTaken(
  moves: readonly RecordedMove[],
  origin: readonly string[],
  names: readonly string[][]
) {
  let current = [...origin];
  for (const [index, move] of moves.entries()) {
    if (startsWith(current, move.to) && !startsWith(current, move.from)) {
      const mover = [...move.from, ...current.slice(move.to.length)];
      // Two branches can both record the same move of this entry.
      const before = traceMoves(moves.slice(0, index), mover);
      if (![origin, ...names].some((name) => samePath(name, before))) return true;
    }
    current = followMoves([move], current);
  }
  return false;
}

/**
 * Moves after a Commit that concern one of its entries. A branch that was merged in later may have
 * moved another file with the same name, so its moves only count for an entry both sides shared.
 */
async function laterMoves(
  db: AnyDB,
  input: {
    projectId: string;
    refHead: string;
    commit: string;
    keys: readonly string[];
    read: (digest: string) => Promise<unknown>;
  }
): Promise<RecordedMove[]> {
  const { projectId, commit } = input;
  const after = new Set([commit]);
  const found: { moves: RecordedMove[]; follows: boolean }[] = [];
  const besideParents = new Set<string>();
  const commits = await commitsSince(db, projectId, input.refHead, commit);
  for (const digest of commits) {
    const parents = await parentsOf(db, projectId, digest);
    const follows = parents.some((parent) => after.has(parent));
    if (follows) after.add(digest);
    else for (const parent of parents) besideParents.add(parent);
    found.push({ moves: await ownMoves(db, projectId, digest), follows });
  }
  if (found.every(({ moves, follows }) => follows || !moves.length))
    return found.flatMap(({ moves }) => moves);
  let shared = false;
  for (const parent of besideParents) {
    if (shared || commits.includes(parent)) continue;
    const origin = traceMoves(await movesSince(db, projectId, commit, parent), input.keys);
    shared = valueAtKeys(await input.read(parent), origin) !== undefined;
  }
  return found.flatMap(({ moves, follows }) => (follows || shared ? moves : []));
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
  const order = await readFieldOrder(db, projectId);
  const read = async (digest: string) =>
    orderDocument(
      shownDocument((await getVerifiedTransitionCommitGraph(db, projectId, digest))?.state),
      order
    );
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
    const later = await laterMoves(db, {
      projectId,
      refHead,
      commit: input.commit,
      keys: original.keys,
      read,
    });
    const earlier = await movesSince(db, projectId, input.commit, null);
    if (nameTaken(later, shared, namesBefore(earlier, original.keys)))
      return { path: null, moved: false };
    return at(followMoves(later, shared), original.keys);
  }

  const current = entryAtWrittenPath(document, input.path);
  if (current) return at(current.keys, current.keys);
  const keys = input.path.split('/').filter(Boolean);
  const moves = await movesSince(db, projectId, refHead, null);
  const left = moves.map((move) => startsWith(keys, move.from)).lastIndexOf(true);
  if (left < 0) return null;
  return at(followMoves(moves.slice(left), keys), keys);
}
