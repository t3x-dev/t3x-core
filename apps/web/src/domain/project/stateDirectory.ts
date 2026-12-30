import type { StatePointRow } from './stateViewModel';

const FILE_NAME = /\.(?:ya?ml|json)$/i;

export const isConfigFileName = (name: string) => FILE_NAME.test(name);

export interface StateDirectoryEntry {
  row: StatePointRow;
  /** Path as people write it. `row.path` is normalized and only suits navigation. */
  name: string;
  kind: 'folder' | 'file' | 'section';
  /** First child names, for a preview. */
  keys: string[];
  children: StateDirectoryEntry[];
  fileCount: number;
}

interface RowNode {
  row: StatePointRow;
  children: RowNode[];
}

function toTree(rows: StatePointRow[]): RowNode[] {
  const roots: RowNode[] = [];
  const open: RowNode[] = [];
  // Rows arrive in pre-order, so depth alone identifies the parent.
  for (const row of rows) {
    const node = { row, children: [] };
    (row.depth === 0 ? roots : (open[row.depth - 1]?.children ?? roots)).push(node);
    open.length = row.depth;
    open[row.depth] = node;
  }
  return roots;
}

function entry(node: RowNode, kind: 'file' | 'section'): StateDirectoryEntry {
  return {
    row: node.row,
    name: node.row.key || '(empty key)',
    kind,
    keys: node.children.slice(0, 4).map((child) => child.row.key || '(empty key)'),
    children: [],
    fileCount: kind === 'file' ? 1 : 0,
  };
}

/** A folder holds nothing but objects, and at least one file somewhere below. */
function readFolder(nodes: RowNode[]): StateDirectoryEntry[] | null {
  if (!nodes.length || nodes.some((node) => node.row.type !== 'object')) return null;
  const entries = nodes.map((node): StateDirectoryEntry => {
    if (FILE_NAME.test(node.row.key)) return entry(node, 'file');
    const children = readFolder(node.children);
    if (!children) return entry(node, 'section');
    const only = children.length === 1 && children[0]?.kind === 'folder' ? children[0] : null;
    // Show cluster/prod/ as one row when cluster holds nothing else.
    if (only) return { ...only, name: `${node.row.key}/${only.name}` };
    return {
      ...entry(node, 'section'),
      kind: 'folder',
      children,
      fileCount: children.reduce((sum, child) => sum + child.fileCount, 0),
    };
  });
  return entries.some((item) => item.fileCount > 0) ? entries : null;
}

/**
 * The content index on State. A key such as `checkout.yaml` holding an object is a
 * file, and the objects around it are folders. Content without files lists its
 * top-level sections, or everything inside its only root.
 */
export function buildStateDirectory(
  rows: StatePointRow[],
  schemaRoot?: string
): StateDirectoryEntry[] {
  const all = toTree(rows);
  const roots = all.length === 1 && all[0]!.row.key === schemaRoot ? all[0]!.children : all;
  const files = readFolder(roots);
  if (files) return files;
  const only = all.length === 1 ? all[0]! : null;
  const sections = only?.children.length ? only.children : all;
  return sections.map((node) => entry(node, 'section'));
}

/** The file level of a project. Content without files is one YAML file, named like its root. */
export function buildStateFiles(
  rows: StatePointRow[],
  projectName: string,
  schemaRoot?: string
): StateDirectoryEntry[] {
  const entries = buildStateDirectory(rows, schemaRoot);
  if (!entries.length || entries.some((item) => item.fileCount > 0)) return entries;
  const roots = toTree(rows);
  const root = roots.length === 1 ? roots[0]! : undefined;
  const name = root?.row.key || projectName;
  return [
    {
      ...entry(root ?? roots[0]!, 'file'),
      // Several roots share one file, so no single row stands for it.
      row: root?.row ?? { ...roots[0]!.row, id: 'document', key: '', path: '' },
      name: `${name}.yaml`,
    },
  ];
}

export function flattenStateDirectory(entries: StateDirectoryEntry[]): StateDirectoryEntry[] {
  return entries.flatMap((item) => [item, ...flattenStateDirectory(item.children)]);
}

export interface StateFileMatch extends StateDirectoryEntry {
  filePath: string;
}

/** Files whose full written path contains the query. */
export function findStateFiles(
  entries: StateDirectoryEntry[],
  query: string,
  parent = ''
): StateFileMatch[] {
  const wanted = query.trim().toLowerCase();
  return entries.flatMap((item) => {
    const filePath = parent + item.name;
    if (item.kind === 'folder') return findStateFiles(item.children, query, `${filePath}/`);
    return item.kind === 'file' && filePath.toLowerCase().includes(wanted)
      ? [{ ...item, filePath }]
      : [];
  });
}

/** Parent path of each row by id. Names such as `checkout.yaml` make path splitting unsafe. */
export function indexStateParents(rows: StatePointRow[]): Map<string, string> {
  const parents = new Map<string, string>();
  const open: StatePointRow[] = [];
  for (const row of rows) {
    const parent = row.depth ? open[row.depth - 1] : undefined;
    if (parent) parents.set(row.id, parent.path);
    open.length = row.depth;
    open[row.depth] = row;
  }
  return parents;
}

/** Paths by row id with file names intact: `prod/checkout.yaml/spec`, not `prod/checkout/yaml/spec`. */
export function indexWrittenStatePaths(rows: StatePointRow[]): Map<string, string> {
  const written = new Map<string, string>();
  const parents = indexStateParents(rows);
  for (const row of rows) {
    const parent = parents.get(row.id);
    const own =
      parent && row.path.startsWith(`${parent}/`) ? row.path.slice(parent.length + 1) : row.path;
    // Only a dot in the key makes the normalized segment differ from the written one.
    const segment = row.key.replace(/\.+/g, '/') === own ? row.key : own;
    written.set(row.id, parent ? `${written.get(parent) ?? parent}/${segment}` : segment);
  }
  return written;
}
