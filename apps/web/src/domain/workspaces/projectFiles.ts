import { yvalueToTrees } from '@t3x-dev/core';
import { semanticContentToPlain } from '@/domain/project/stateViewModel';
import { FILES_ROOT, insideFilesRoot } from './draftFiles';
import {
  type DraftYOp,
  type DraftYValue,
  draftMatchSegment,
  draftPathSegment,
  isIndexSegment,
  isSemanticEnvelope,
} from './draftStructure';

/** What a person sees as the files of a project, and how to write changes to them back. */
export interface ProjectFiles {
  document: unknown;
  rootKey: string;
  /** Whether the project can record that a file moved. */
  moves: boolean;
  toDraft: (operations: readonly DraftYOp[]) => DraftYOp[];
  /** The whole content again, as the schema describes it. */
  wrap: (document: unknown) => unknown;
}

type Tree = { key: string; slots?: Record<string, unknown>; children?: Tree[] };
type Mapping = Record<string, unknown>;

const isMapping = (value: unknown): value is Mapping =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export function readProjectFiles(document: unknown, rootKey: string): ProjectFiles {
  if (isSemanticEnvelope(document)) {
    const trees = document.content.trees as Tree[];
    const plain = semanticContentToPlain({ trees } as never);
    // One name holds everything. State leaves it out, so it is left out here too.
    const root = trees.length === 1 ? trees[0]!.key : undefined;
    return {
      document: root === undefined ? plain : plain[root],
      rootKey: root === undefined ? rootKey : '',
      moves: false,
      wrap: (next) => (root === undefined ? next : { [root]: next }),
      toDraft: (operations) => {
        const changes = operations.flatMap((operation) =>
          treeOperations(trees, operation, root === undefined ? [] : [root])
        );
        // Last, so that no entry changes its place before the other changes are made.
        const removals = changes.filter((change) => 'drop' in change);
        return [...changes.filter((change) => !('drop' in change)), ...removals];
      },
    };
  }
  const content = isMapping(document) ? document : {};
  const roots = Object.keys(content);
  if (roots.length === 0 ? !rootKey : roots.join() === FILES_ROOT)
    return {
      document: content[FILES_ROOT] ?? {},
      rootKey: '',
      moves: true,
      toDraft: insideFilesRoot,
      wrap: (next) => ({ [FILES_ROOT]: next }),
    };
  return {
    document: content,
    rootKey,
    moves: true,
    toDraft: (operations) => [...operations],
    wrap: (next) => next,
  };
}

/** The names in a path. A name with a slash or a space is written in quotes. */
const pathKeys = (path: string) =>
  [...path.matchAll(/"((?:\\.|[^"\\])*)"|([^/]+)/g)].map(([, quoted, plain]) =>
    quoted === undefined
      ? { key: plain!, index: isIndexSegment(plain!) }
      : { key: quoted.replace(/\\(.)/g, '$1'), index: false }
  );

/** The same change in a project that keeps its content as trees of nodes with values. */
function treeOperations(trees: Tree[], operation: DraftYOp, root: string[]): DraftYOp[] {
  const set = 'set' in operation ? operation.set : undefined;
  const target = set ?? ('unset' in operation ? operation.unset : undefined);
  if (!target) throw new Error('This change cannot be added to this project.');
  const keys = [...root.map((key) => ({ key, index: false })), ...pathKeys(target.path)];
  let node: Tree | undefined;
  let siblings = 'content/trees';
  let path = '';
  let placed = false;
  let depth = 0;
  for (let children: Tree[] | undefined = trees; depth < keys.length; depth++) {
    const at: number = children?.findIndex(({ key }) => key === keys[depth]!.key) ?? -1;
    if (at < 0) break;
    const next: Tree = children![at]!;
    node = next;
    // A path cannot find a key with these signs by its name.
    const byPlace = /[/\]]/.test(next.key);
    placed ||= byPlace;
    path = `${siblings}/${byPlace ? `[${at}]` : draftMatchSegment(next.key)}`;
    siblings = `${path}/children`;
    children = next.children;
  }
  const rest = keys.slice(depth);
  const value = set?.value as DraftYValue | undefined;
  const tree = (key: string) => yvalueToTrees({ [key]: value } as never)[0] as never;

  if (!rest.length) {
    if (set && isMapping(value)) return [{ set: { path, value: tree(node!.key) } }];
    if (placed) throw new Error(`Change ${node!.key} in your draft. It cannot be replaced here.`);
    const removed: DraftYOp = { drop: { path } };
    if (!set) return [removed];
    const parent = path.slice(0, path.lastIndexOf('/children/'));
    return [valueAt(parent, [{ key: node!.key, index: false }], value!), removed];
  }
  const [first] = rest;
  const existing = node && Object.hasOwn(node.slots ?? {}, first!.key);
  if (!set) return [{ unset: { path: slotPath(path, rest) } }];
  if (rest.length > 1 || !isMapping(value)) {
    if (!node) throw new Error('Put a file that holds only a list or one value into a folder.');
    return [valueAt(path, rest, value!)];
  }
  const parent = node ? `${path}/children` : 'content/trees';
  return [
    ...(existing ? [{ unset: { path: slotPath(path, rest) } }] : []),
    { append: { path: parent, value: tree(first!.key) } },
  ];
}

const slotPath = (node: string, keys: readonly { key: string; index: boolean }[]) =>
  `${node}/slots/${keys.map(({ key, index }) => (index ? key : draftPathSegment(key))).join('/')}`;

const valueAt = (
  node: string,
  keys: readonly { key: string; index: boolean }[],
  value: DraftYValue
): DraftYOp => ({ set: { path: slotPath(node, keys), value } });
