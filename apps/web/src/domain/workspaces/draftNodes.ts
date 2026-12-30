import { isConfigFileName } from '@/domain/project/stateDirectory';
import { normalizePath } from '@/domain/project/stateViewModel';
import { FILES_ROOT, filesIn } from './draftFiles';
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
  /** Left out when the draft removes it. */
  after?: unknown;
  /** The old and the new path of a file or folder that the draft moved. */
  moved?: { from: string; to: string };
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

/** A file or a folder of files has a path to change. The root of a project has none. */
export const hasPlace = (row: { depth: number; key: string }, value: unknown, root?: string) =>
  (isConfigFileName(row.key) || holdsFiles(value)) &&
  !(row.depth === 0 && (row.key === root || row.key === FILES_ROOT));

/** A folder of files is not one value, so it is not edited as one. */
export const holdsFiles = (value: unknown) => filesIn(value).length > 0;

/** One value, one list or one whole file. The root of a project is not edited at once. */
export const isEditable = (row: { depth: number; key: string }, value: unknown) =>
  !holdsFiles(value) &&
  (row.depth > 0 || isConfigFileName(row.key) || value === null || typeof value !== 'object');
