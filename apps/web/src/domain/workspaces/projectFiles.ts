import { yvalueToTrees } from '@t3x-dev/core';
import { semanticContentToPlain } from '@/domain/project/stateViewModel';
import { FILES_ROOT, insideRoot } from './draftFiles';
import { type DraftYOp, isSemanticEnvelope } from './draftStructure';

/** What a person sees as the files of a project, and how to write changes to them back. */
export interface ProjectFiles {
  document: unknown;
  rootKey: string;
  /** A name in front of every path that people do not see, if there is one. */
  root?: string;
  toDraft: (operations: readonly DraftYOp[]) => DraftYOp[];
  /** The whole content again, as the schema describes it. */
  wrap: (document: unknown) => unknown;
}

type Tree = { key: string };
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
      ...(root === undefined ? {} : { root }),
      wrap: (next) => (root === undefined ? next : { [root]: next }),
      toDraft: (operations) =>
        root === undefined
          ? operations.map((operation) => besideTrees(trees, operation))
          : insideRoot(root, operations),
    };
  }
  const content = isMapping(document) ? document : {};
  const roots = Object.keys(content);
  if (roots.length === 0 ? !rootKey : roots.join() === FILES_ROOT)
    return {
      document: content[FILES_ROOT] ?? {},
      rootKey: '',
      root: FILES_ROOT,
      toDraft: (operations) => insideRoot(FILES_ROOT, operations),
      wrap: (next) => ({ [FILES_ROOT]: next }),
    };
  return {
    document: content,
    rootKey,
    toDraft: (operations) => [...operations],
    wrap: (next) => next,
  };
}

/** A place beside the names a project already has. The server only finds names it knows. */
function besideTrees(trees: readonly Tree[], operation: DraftYOp): DraftYOp {
  if (!('set' in operation)) return operation;
  const { path, value } = operation.set;
  const [first, ...rest] = [...path.matchAll(/"((?:\\.|[^"\\])*)"|([^/]+)/g)].map(
    ([, quoted, plain]) => quoted?.replace(/\\(.)/g, '$1') ?? plain!
  );
  if (trees.some(({ key }) => key === first)) return operation;
  if (!rest.length && !isMapping(value))
    throw new Error('Put a file that holds only a list or one value into a folder.');
  const inside = rest.reduceRight<unknown>((child, key) => ({ [key]: child }), value);
  const [tree] = yvalueToTrees({ [first!]: inside } as never);
  return { append: { path: 'content/trees', value: tree as never } };
}
