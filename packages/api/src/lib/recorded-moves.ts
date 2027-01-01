import { isDeepStrictEqual } from 'node:util';
import {
  actionMoves,
  type DraftActionLedger,
  type DraftDocument,
  type DraftMove,
  type DraftYOp,
  documentFields,
  draftMoves,
  operationPaths,
  placeDraftOperations,
  replayToRevision,
  simplestMoves,
  writtenDocument,
} from '@t3x-dev/application';
import {
  applyNativeYOps,
  decodeRepositorySemanticState,
  isYOpsStep,
  type NativeYValue,
  parseNativeYOpsPath,
  REPOSITORY_SEMANTIC_CONTENT_DOMAIN,
  type YOpsStep,
  yopsFieldStep,
  yopsPathOfPlace,
  yopsStepRelocation,
} from '@t3x-dev/core';
import {
  type AnyDB,
  DraftAuthoringConflictError,
  findTransitionCommitReceipt,
  getTransitionCommit,
  getTransitionProposalMembership,
  getTransitionProposalPreparation,
  getVerifiedTransitionCommitGraph,
  listDraftMoves,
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
    if (isYOpsStep(operation)) {
      const places = yopsStepRelocation(operation);
      const [from, to] = [places?.from, places?.to].map((place) =>
        place === undefined ? null : mappingPathKeys(yopsPathOfPlace(place))
      );
      return from && to && !samePath(from, to) ? [{ from, to }] : [];
    }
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

type SavedAction = { actionId: string; operations: readonly unknown[] };

/**
 * The moves of saved edits, oldest first. A document stored as trees cannot express a move in its
 * operations, so those moves are saved beside the ledger.
 */
export async function movesOfActions(
  db: AnyDB,
  key: { projectId: string; workspaceId: string },
  actions: readonly SavedAction[]
): Promise<RecordedMove[]> {
  const saved = await listDraftMoves(
    db,
    key,
    actions.map(({ actionId }) => actionId)
  );
  return actions.flatMap(
    ({ actionId, operations }) => saved.get(actionId) ?? operationMoves(operations)
  );
}

const displaySegment = (key: string) => (/^$|[/[\]="\\]/.test(key) ? JSON.stringify(key) : key);
const displayPath = (keys: readonly string[]) => keys.map(displaySegment).join('/');

/** What a Draft moved in total, for display. An entry that went back or is gone is left out. */
export function shownDraftMoves(
  ledger: DraftActionLedger,
  current: DraftDocument,
  saved: ReadonlyMap<string, RecordedMove[]>
): DraftMove[] {
  const moves = ledger.actions.flatMap(({ actionId }) => saved.get(actionId) ?? []);
  return moves.length ? movesBetween(ledger.base, current, moves) : draftMoves(ledger);
}

/** What one saved edit moved, for display. */
export function savedActionMoves(
  ledger: DraftActionLedger,
  action: { actionId: string; beforeRevision: number; afterRevision: number },
  saved: ReadonlyMap<string, RecordedMove[]>
): DraftMove[] {
  const moves = saved.get(action.actionId);
  return moves
    ? movesBetween(
        replayToRevision(ledger, action.beforeRevision),
        replayToRevision(ledger, action.afterRevision),
        moves
      )
    : actionMoves(ledger, action);
}

function movesBetween(
  before: DraftDocument,
  after: DraftDocument,
  moves: readonly RecordedMove[]
): DraftMove[] {
  const [old, now] = [writtenDocument(before), writtenDocument(after)];
  const pairs = moves.flatMap((move, index) => {
    const from = traceMoves(moves.slice(0, index), move.from);
    const to = followMoves(moves, from);
    return samePath(from, to) ||
      valueAtKeys(old, from) === undefined ||
      valueAtKeys(now, to) === undefined
      ? []
      : [{ from: displayPath(from), to: displayPath(to) }];
  });
  return simplestMoves(old, pairs);
}

/** What moved in total between two versions, for display. The older one leads to the newer one. */
export async function movesBetweenCommits(
  db: AnyDB,
  projectId: string,
  before: { digest: string; value: unknown },
  after: { digest: string; value: unknown }
): Promise<DraftMove[]> {
  const moves = await movesSince(db, projectId, after.digest, before.digest);
  return moves.length
    ? movesBetween(before.value as DraftDocument, after.value as DraftDocument, moves)
    : [];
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

/** One move as the five words. Folders that are not there yet are added first. */
function stepsOfMove(document: unknown, { from, to }: RecordedMove): YOpsStep[] {
  const place = (keys: readonly string[]) => keys.map((key) => `/${yopsFieldStep(key)}`).join('');
  const name = to.at(-1)!;
  const folder = to.slice(0, -1);
  if (samePath(folder, from.slice(0, -1))) return [{ rename: place(from), to: name }];
  const added = folder.flatMap((key, depth): YOpsStep[] =>
    valueAtKeys(document, folder.slice(0, depth + 1)) === undefined
      ? [{ add: {}, in: place(folder.slice(0, depth)), name: key }]
      : []
  );
  return [...added, { move: place(from), in: place(folder), name }];
}

/** Replay moves on another version of the document. A move that no longer applies is skipped. */
export function applyMoves<T>(
  document: T,
  moves: readonly RecordedMove[]
): { document: T; applied: RecordedMove[]; occupied: RecordedMove[]; steps: YOpsStep[] } {
  let current = document;
  const applied: RecordedMove[] = [];
  const occupied: RecordedMove[] = [];
  const steps: YOpsStep[] = [];
  for (const move of moves) {
    const written = writtenDocument(current as DraftDocument);
    if (valueAtKeys(written, move.from) === undefined) continue;
    const next = stepsOfMove(written, move);
    const result =
      valueAtKeys(written, move.to) === undefined
        ? applyNativeYOps(
            current as NativeYValue,
            placeDraftOperations(current as DraftDocument, next as DraftYOp[])
          )
        : null;
    if (!result?.ok) {
      occupied.push(move);
      continue;
    }
    current = result.doc as T;
    applied.push(move);
    steps.push(...next);
  }
  return { document: current, applied, occupied, steps };
}

/**
 * Keep the moves of entries that the shared version already had. An entry that one side created is
 * a different one from an entry that the other side created with the same name.
 */
export function movesOfShared(shared: unknown, moves: readonly RecordedMove[]): RecordedMove[] {
  const document = moves.length ? writtenDocument(shared as DraftDocument) : shared;
  return moves.filter(
    (move, index) =>
      valueAtKeys(document, traceMoves(moves.slice(0, index), move.from)) !== undefined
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

/** A relation names its two ends by path, so it follows an entry that moves. */
function relationsFollow<T>(document: T, moves: readonly RecordedMove[]): T {
  const relations = valueAtKeys(document, ['content', 'relations']);
  if (valueAtKeys(document, ['domain']) === undefined || !Array.isArray(relations)) return document;
  const next = structuredClone(document);
  for (const relation of valueAtKeys(next, ['content', 'relations']) as Record<string, string>[])
    for (const end of ['from', 'to'] as const)
      if (!relation[`${end}_project`])
        relation[end] = followMoves(moves, relation[end]!.split('/')).join('/');
  return next;
}

type Versions<T> = { base: T; source: T; target: T };

/**
 * Before two branches are compared: what one side moved, and the other side edited at its old
 * place, goes to its new place in every version. Only then the same thing is compared with itself.
 * What nobody else touched stays as it is, because the comparison already handles it.
 */
export function lineUpMoves<T>(
  versions: Versions<T>,
  moved: { source: readonly RecordedMove[]; target: readonly RecordedMove[] }
): {
  versions: Versions<T>;
  stuck: { from: string; to: string; side: 'source' | 'target' } | null;
} {
  const result = { ...versions };
  const read = (version: T) => writtenDocument(version as DraftDocument);
  const start = read(versions.base);
  for (const side of ['source', 'target'] as const) {
    const other = side === 'source' ? 'target' : 'source';
    const moves = movesOfShared(start, moved[side]);
    const origins = new Map(
      moves.map((move, index) => {
        const from = traceMoves(moves.slice(0, index), move.from);
        return [JSON.stringify(from), from];
      })
    );
    // What is inside a moved folder leaves it first.
    for (const from of [...origins.values()].sort((a, b) => b.length - a.length)) {
      const to = followMoves(moves, from);
      if (samePath(from, to) || valueAtKeys(read(versions[side]), to) === undefined) continue;
      const before = valueAtKeys(start, from);
      const there = followMoves(moved[other], from);
      const after = valueAtKeys(read(versions[other]), there);
      if (before === undefined || after === undefined || isDeepStrictEqual(before, after)) continue;
      const together = samePath(there, to);
      const follow = [{ from, to }];
      const base = applyMoves(result.base, follow);
      const rest = together ? null : applyMoves(result[other], follow);
      if (
        base.occupied.length ||
        rest?.applied.length === 0 ||
        // The other side also moved something around it, so the new place is not certain.
        !(together || (samePath(there, from) && samePath(followMoves(moved[other], to), to)))
      )
        return {
          versions,
          stuck: { from: writtenMovePath(from), to: writtenMovePath(to), side },
        };
      result.base = relationsFollow(base.document, follow);
      if (rest) result[other] = relationsFollow(rest.document, follow);
    }
  }
  return { versions: result, stuck: null };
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

/** Every edit an author saved in the Draft behind a Proposal. */
export function authoredActions(preparation: unknown): SavedAction[] {
  const saved = preparation as
    | { schema?: string; ledger: { actions: SavedAction[] } }
    | null
    | undefined;
  return saved?.schema === 't3x.application/workspace-authoring-preparation/v1'
    ? saved.ledger.actions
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
  const [stored, membership] = await Promise.all([
    getTransitionProposalPreparation(db, receipt.transitionId),
    getTransitionProposalMembership(db, projectId, receipt.transitionId),
  ]);
  if (!stored || !membership) return [];
  const key = { projectId, workspaceId: membership.workspaceId };
  // The saved Draft holds the whole project. Only read it when it can contain a move.
  if (!/"(?:move|rename)":/.test(stored.canonicalJson) && !(await listDraftMoves(db, key)).size)
    return [];
  return movesOfActions(db, key, authoredActions(JSON.parse(stored.canonicalJson)));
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
    draftMoves: readonly RecordedMove[];
    operations: readonly unknown[];
  }
): Promise<{ from: string; to: string } | null> {
  const document = writtenDocument(input.document as DraftDocument);
  const written = input.operations.flatMap((operation) => {
    // A move names the entry itself, so only its first place is an edit at a path.
    const [path] = 'move' in (operation as object) ? [] : operationPaths([operation as DraftYOp]);
    const keys = path ? mappingPathKeys(path) : null;
    return keys ? [keys] : [];
  });
  const orphaned = written.filter(
    (path) => path.length > 1 && valueAtKeys(document, path.slice(0, -1)) === undefined
  );
  if (!orphaned.length) return null;
  const moves = [
    ...(await movesSince(db, input.projectId, input.refHead, null)),
    ...input.draftMoves,
  ];
  for (const path of orphaned) {
    const index = moves
      .map((move) => path.length > move.from.length && startsWith(path, move.from))
      .lastIndexOf(true);
    const move = moves[index];
    if (!move || valueAtKeys(document, move.from) !== undefined) continue;
    if (written.some((other) => samePath(other, move.from))) continue;
    const to = followMoves(moves.slice(index), move.from);
    if (valueAtKeys(document, to) === undefined) continue;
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
    /** Everything the Draft moved, this edit included. */
    draftMoves: readonly RecordedMove[];
  }
): Promise<{ name: string; owner: string } | null> {
  const [before, after] = [input.before, input.after].map((value) =>
    writtenDocument(value as DraftDocument)
  );
  const created = filePaths(after).filter((path) => valueAtKeys(before, path) === undefined);
  if (!created.length) return null;
  const moves = [
    ...(await movesSince(db, input.projectId, input.refHead, null)),
    ...input.draftMoves,
  ];
  return takenName(created, moves, (owner, path) => {
    const held = valueAtKeys(after, owner);
    // Without a recorded move, unchanged content shows that the file itself went back.
    const wentBack =
      held === undefined && isDeepStrictEqual(valueAtKeys(before, owner), valueAtKeys(after, path));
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
  const read = (value: unknown) => writtenDocument(value as DraftDocument);
  const base = read(input.base);
  const sides = {
    source: { digest: input.source.digest, value: read(input.source.value) },
    target: { digest: input.target.digest, value: read(input.target.value) },
  };
  for (const side of ['source', 'target'] as const) {
    const [ours, theirs] = [sides[side], sides[side === 'source' ? 'target' : 'source']];
    const created = filePaths(ours.value).filter(
      (path) =>
        valueAtKeys(theirs.value, path) === undefined && valueAtKeys(base, path) === undefined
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
