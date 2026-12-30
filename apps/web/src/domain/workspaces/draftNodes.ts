import { isConfigFileName } from '@/domain/project/stateDirectory';
import { normalizePath } from '@/domain/project/stateViewModel';
import { FILES_ROOT, filesIn, insideFile } from './draftFiles';
import { type DraftYValue, draftPathSegment } from './draftStructure';
import type { ProjectFiles } from './projectFiles';

export interface DraftNode {
  /** Every name that leads to it. The names in a list are positions. */
  keys: string[];
  /** Where an edit writes. */
  path: string;
  value: DraftYValue;
}

/**
 * Everything a draft holds, by the address that State uses for it. An address that fits two
 * places is null, so that nothing is written to the wrong one.
 */
export function indexDraft(files: Pick<ProjectFiles, 'document' | 'wrap'>) {
  const nodes = new Map<string, DraftNode | null>();
  const visit = (value: unknown, keys: string[], path: string) => {
    if (keys.length) {
      const address = normalizePath(keys.join('/'));
      nodes.set(address, nodes.has(address) ? null : { keys, path, value: value as DraftYValue });
    }
    if (value === null || typeof value !== 'object') return;
    const list = Array.isArray(value);
    for (const [key, child] of Object.entries(value)) {
      const segment = list ? `[${key}]` : draftPathSegment(key);
      visit(child, [...keys, key], path ? `${path}/${segment}` : segment);
    }
  };
  visit(files.document, [], '');
  // State can also name the root that holds everything.
  const whole = files.wrap(null);
  const root = whole !== null && typeof whole === 'object' ? Object.keys(whole)[0] : undefined;
  if (root !== undefined)
    for (const [address, node] of [...nodes]) {
      const named = `${normalizePath(root)}/${address}`;
      if (!nodes.has(named)) nodes.set(named, node);
    }
  return nodes;
}

/** What a draft holds where State shows a committed value, when that is something else. */
export interface Drafted {
  /** The committed value. Left out when only the draft has it. */
  before?: unknown;
  /** Left out when the draft removes it. */
  after?: unknown;
  /** The old and the new path of a file or folder that the draft moved. */
  moved?: { from: string; to: string };
  /** Only the draft has it. */
  added?: true;
}

/** What only the draft holds directly inside a committed mapping, without what was moved there. */
export function addedInDraft(
  committed: unknown,
  drafted: unknown,
  address: string,
  moves: readonly { to: string }[]
): { key: string; address: string; value: unknown }[] {
  const isMapping = (value: unknown): value is Record<string, unknown> =>
    value !== null && typeof value === 'object' && !Array.isArray(value);
  if (!isMapping(committed) || !isMapping(drafted)) return [];
  const targets = moves.map(({ to }) => normalizePath(to));
  return Object.entries(drafted).flatMap(([key, value]) => {
    if (Object.hasOwn(committed, key)) return [];
    const at = `${address}/${normalizePath(key)}`;
    // State can name the root that holds everything in front.
    const brought = targets.some((to) =>
      [at, at.slice(at.indexOf('/') + 1)].some((path) => to === path || to.startsWith(`${path}/`))
    );
    return brought ? [] : [{ key, address: at, value }];
  });
}

/** Where the draft keeps what State shows at an address. */
export function followDraft(
  moves: readonly { from: string; to: string }[],
  address: string
): { address: string; movedTo?: string } {
  let now = address;
  let movedTo: string | undefined;
  for (const { from, to } of moves) {
    const old = normalizePath(from);
    // State can name the root that holds everything in front.
    const root = now.slice(0, now.indexOf('/') + 1);
    for (const before of ['', root]) {
      const whole = before + old;
      if (now !== whole && !now.startsWith(`${whole}/`)) continue;
      movedTo = now === whole ? to : undefined;
      now = before + normalizePath(to) + now.slice(whole.length);
      break;
    }
  }
  return { address: now, ...(movedTo && now !== address ? { movedTo } : {}) };
}

/** What a person can do with the place of a file, a folder or a field. */
export function placeActions(
  row: { depth: number; key: string },
  value: unknown,
  {
    names,
    inList,
    onlyRoot,
    filesOnly,
  }: {
    /** The names that lead to it. */
    names: readonly string[];
    /** An item of a list has a position, not a name. The list itself is edited as text. */
    inList: boolean;
    /** It holds the whole project, so it cannot go anywhere. */
    onlyRoot: boolean;
    /** The project keeps its fields in files. */
    filesOnly: boolean;
  }
): ('add' | 'move' | 'delete')[] {
  if (inList) return [];
  const mapping = value !== null && typeof value === 'object' && !Array.isArray(value);
  const file = isConfigFileName(row.key) || insideFile(names);
  const root = row.depth === 0 && !file && (onlyRoot || row.key === FILES_ROOT);
  return [
    ...(mapping && (file || !filesOnly) ? (['add'] as const) : []),
    ...(root ? [] : (['move', 'delete'] as const)),
  ];
}

/** A folder of files is not one value, so it is not edited as one. */
export const holdsFiles = (value: unknown) => filesIn(value).length > 0;

/** One value, one list or one whole file. The root of a project is not edited at once. */
export const isEditable = (row: { depth: number; key: string }, value: unknown) =>
  !holdsFiles(value) &&
  (row.depth > 0 || isConfigFileName(row.key) || value === null || typeof value !== 'object');
