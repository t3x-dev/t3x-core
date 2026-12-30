import { isConfigFileName } from '@/domain/project/stateDirectory';
import { normalizePath } from '@/domain/project/stateViewModel';
import { filesIn } from './draftFiles';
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

/** A folder of files is not one value, so it is not edited as one. */
export const holdsFiles = (value: unknown) => filesIn(value).length > 0;

/** One value, one list or one whole file. The root of a project is not edited at once. */
export const isEditable = (row: { depth: number; key: string }, value: unknown) =>
  !holdsFiles(value) &&
  (row.depth > 0 || isConfigFileName(row.key) || value === null || typeof value !== 'object');
