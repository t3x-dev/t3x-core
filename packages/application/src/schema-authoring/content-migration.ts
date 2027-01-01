import {
  applyNativeYOps,
  type NativeYOp,
  type NativeYValue,
  parseNativeYOpsPath,
  REPOSITORY_SEMANTIC_CONTENT_DOMAIN,
  resolveNativeYOpsPath,
  yvalueToTrees,
} from '@t3x-dev/core';
import { placeDraftOperations, writtenDocument } from '../workspace-authoring/placement';
import type { DraftDocument } from '../workspace-authoring/types';

/** Concrete native document paths, not Schema definition paths or wildcard patterns. */
export type SchemaContentMigrationCommand =
  | { kind: 'set'; path: string; value: DraftDocument }
  | { kind: 'append'; path: string; value: DraftDocument }
  | { kind: 'remove'; path: string }
  | { kind: 'move'; from: string; to: string }
  | { kind: 'rename_node'; path: string; toKey: string }
  /** A value at the path that pages show. The sections around it are made when they are missing. */
  | { kind: 'fill'; path: string; value: DraftDocument }
  /** A link between two entries, by their paths inside the root. */
  | { kind: 'link'; type: string; from: string; to: string };

/** Compile user-confirmed content edits through the existing native engine, without side effects. */
export function compileSchemaContentMigration(
  document: DraftDocument,
  rootKey: string,
  commands: readonly SchemaContentMigrationCommand[],
  relationScope: 'legacy' | 'project' = 'legacy',
  options: { storeLinks?: boolean } = {}
) {
  if (!document || typeof document !== 'object' || Array.isArray(document))
    throw new TypeError('Schema migration requires a mapping document.');
  const semantic = document.domain === 't3x.dev/semantic-content';
  const root = semantic ? 'content' : rootKey;
  const value = Object.getOwnPropertyDescriptor(document, root)?.value;
  const operations: NativeYOp[] = [
    value === undefined
      ? { assert: { path: JSON.stringify(root), exists: false } }
      : { assert: { path: JSON.stringify(root), equals: structuredClone(value) } },
  ];
  let result: DraftDocument = structuredClone(document);
  const check = (path: string) => {
    const segments = parseNativeYOpsPath(path);
    if (
      !segments.length ||
      segments[0].type !== 'key' ||
      segments[0].value !== root ||
      segments.some(
        (segment) =>
          segment.type === 'key' &&
          (!segment.value || ['__proto__', 'prototype', 'constructor'].includes(segment.value))
      )
    )
      throw new TypeError(`Migration path must stay inside ${root}: ${path}`);
  };
  // Links come last, because they can only connect entries that are there.
  const ordered = [
    ...commands.filter(({ kind }) => kind !== 'link'),
    ...commands.filter(({ kind }) => kind === 'link'),
  ];
  for (const command of ordered) {
    let edits: NativeYOp[];
    if (command.kind === 'fill') {
      edits = fillEdits(result, rootKey, command);
      if (!edits.length) continue;
    } else if (command.kind === 'link') {
      const { type, from, to } = command;
      edits = [
        ...(isSemantic(result) ? [] : linkStorageEdits(result, rootKey, options.storeLinks)),
        {
          append: {
            path: 'content/relations',
            value: { from: `${rootKey}/${from}`, to: `${rootKey}/${to}`, type },
          },
        },
      ];
    } else if (command.kind === 'move') {
      check(command.from);
      check(command.to);
      edits = [{ move: { from: command.from, to: command.to } }];
    } else {
      check(command.path);
      if (command.kind === 'rename_node') {
        if (!semantic || !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(command.toKey))
          throw new TypeError('rename_node requires a semantic node and a valid Schema key.');
        const node = resolveNativeYOpsPath(result as NativeYValue, command.path);
        if (
          !node ||
          typeof node !== 'object' ||
          Array.isArray(node) ||
          typeof node.key !== 'string' ||
          !Array.isArray(node.children)
        )
          throw new TypeError('Select an existing semantic node to rename.');
        edits = [{ set: { path: `${command.path}/key`, value: command.toKey } }];
      } else if (command.kind === 'remove') {
        // Semantic Nodes live in arrays. Native unset only removes mapping keys;
        // drop splices the addressed array element without leaving a hole.
        const last = parseNativeYOpsPath(command.path).at(-1)!;
        edits = [
          last.type === 'key'
            ? { unset: { path: command.path } }
            : { drop: { path: command.path } },
        ];
      } else {
        edits = [
          {
            [command.kind]: { path: command.path, value: structuredClone(command.value) },
          } as NativeYOp,
        ];
      }
    }
    const applied = applyNativeYOps(result as NativeYValue, edits);
    if (!applied.ok) throw new TypeError(applied.error?.message ?? 'Content migration failed.');
    result = applied.doc as DraftDocument;
    operations.push(...edits);
  }
  const replay = applyNativeYOps(document as NativeYValue, operations);
  if (!replay.ok) throw new TypeError(replay.error?.message ?? 'Content migration replay failed.');
  if (isSemantic(replay.doc)) assertSemanticResult(replay.doc, rootKey, relationScope);
  return { operations, document: replay.doc as DraftDocument };
}

const isMapping = (value: unknown): value is Record<string, NativeYValue> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const isSemantic = (value: unknown) =>
  isMapping(value) && value.domain === REPOSITORY_SEMANTIC_CONTENT_DOMAIN;

/** The stored edits that give one missing entry its value. An entry that is there stays as it is. */
function fillEdits(
  document: DraftDocument,
  rootKey: string,
  { path, value }: { path: string; value: DraftDocument }
): NativeYOp[] {
  const keys = parseNativeYOpsPath(path).map((segment) => {
    if (segment.type !== 'key' || ['__proto__', 'prototype', 'constructor'].includes(segment.value))
      throw new TypeError(`A missing value needs a path of names: ${path}`);
    return segment.value;
  });
  if (keys.length < 2 || keys[0] !== rootKey)
    throw new TypeError(`Migration path must stay inside ${rootKey}: ${path}`);
  let existing: unknown = writtenDocument(document);
  for (const key of keys)
    existing = isMapping(existing) && Object.hasOwn(existing, key) ? existing[key] : undefined;
  if (isMapping(existing) && isMapping(value) && !Object.keys(value).length) return [];
  return placeDraftOperations(document, [{ set: { path, value: structuredClone(value) } }]);
}

/** Only content that is stored as entries can hold links between them. */
function linkStorageEdits(
  document: DraftDocument,
  rootKey: string,
  allowed: boolean | undefined
): NativeYOp[] {
  if (!allowed)
    throw new TypeError(
      'This project already has commits that are stored without links, so a link cannot be added to it.'
    );
  const roots = Object.keys(document as Record<string, unknown>);
  if (roots.some((key) => key !== rootKey))
    throw new TypeError(`Move everything into ${rootKey} before you add a link.`);
  return [
    ...roots.map((key): NativeYOp => ({ unset: { path: JSON.stringify(key) } })),
    { set: { path: 'domain', value: REPOSITORY_SEMANTIC_CONTENT_DOMAIN } },
    { set: { path: 'version', value: 1 } },
    {
      set: {
        path: 'content',
        value: { trees: yvalueToTrees(document as NativeYValue), relations: [] } as never,
      },
    },
  ];
}

function assertSemanticResult(
  document: NativeYValue,
  rootKey: string,
  relationScope: 'legacy' | 'project'
) {
  const record = (value: unknown): value is Record<string, NativeYValue> =>
    value !== null && typeof value === 'object' && !Array.isArray(value);
  if (
    !record(document) ||
    !record(document.content) ||
    !Array.isArray(document.content.trees) ||
    !Array.isArray(document.content.relations)
  )
    throw new TypeError('Migration must retain a semantic content document.');
  const paths = new Set<string>();
  const visit = (nodes: NativeYValue[], parent: string) => {
    const keys = new Set<string>();
    for (const node of nodes) {
      if (
        !record(node) ||
        typeof node.key !== 'string' ||
        !record(node.slots) ||
        !Array.isArray(node.children)
      )
        throw new TypeError('Migration must retain complete semantic nodes.');
      if (keys.has(node.key))
        throw new TypeError(`Migration creates duplicate sibling key: ${node.key}`);
      keys.add(node.key);
      const path = parent ? `${parent}/${node.key}` : node.key;
      if (paths.has(path)) throw new TypeError(`Migration creates ambiguous node path: ${path}`);
      paths.add(path);
      for (const child of node.children) {
        if (record(child) && typeof child.key === 'string' && Object.hasOwn(node.slots, child.key))
          throw new TypeError(`Migration creates a Slot/child collision: ${path}/${child.key}`);
      }
      visit(node.children, path);
    }
  };
  visit(document.content.trees, '');
  for (const relation of document.content.relations) {
    if (
      !record(relation) ||
      typeof relation.from !== 'string' ||
      typeof relation.to !== 'string' ||
      typeof relation.type !== 'string'
    )
      throw new TypeError('Migration must retain complete relations.');
    // v1 replay treated every endpoint as local. New merges check qualified
    // endpoints in the repository writer, where the current project ID is known.
    for (const [endpoint, project] of [
      [relation.from, relation.from_project],
      [relation.to, relation.to_project],
    ] as const) {
      if (relationScope === 'project' && typeof project === 'string' && project.trim()) continue;
      if (!paths.has(endpoint) && !paths.has(`${rootKey}/${endpoint}`))
        throw new TypeError(`Migrate the relation endpoint explicitly: ${endpoint}`);
    }
  }
}
