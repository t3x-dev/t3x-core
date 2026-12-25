import {
  createRepositorySemanticState,
  createYOpsState,
  decodeRepositorySemanticState,
  flattenTrees,
  type NativeYValue,
  type SemanticContent,
  treesToYValue,
  yopsStateCodec,
  yvalueToTrees,
} from '@t3x-dev/core';
import {
  canonicalizeProtocolValue,
  type ProtocolValue,
  type State,
  UnsupportedSemanticsError,
} from '@t3x-dev/transition';
import { uniqueMergePaths } from './merge-paths';

const canonical = (value: unknown) => canonicalizeProtocolValue(value as ProtocolValue);
const mapping = (value: unknown): value is Record<string, NativeYValue> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export type RepositoryMergeFormat = 'semantic' | 'document';

// The merge engine addresses mapping nodes by path and scalar/array fields by
// slot. Only root slots need a document address. "$" never enters stored data.
function documentContent(value: NativeYValue): SemanticContent {
  if (!mapping(value) || Object.hasOwn(value, 'domain') || mapping(value.$))
    throw new UnsupportedSemanticsError(
      'Expected an ordinary YOps mapping with unambiguous roots.'
    );
  const [root] = yvalueToTrees({ $: value });
  const trees = root!.children.slice();
  if (Object.keys(root!.slots).length) trees.push({ key: '$', slots: root!.slots, children: [] });
  return { trees, relations: [] };
}

function documentValue(content: SemanticContent): NativeYValue {
  const root = content.trees.find((node) => node.key === '$');
  if (root?.children.length || content.relations.length)
    throw new UnsupportedSemanticsError('A document root cannot contain semantic metadata.');
  const nodes = content.trees.filter((node) => node.key !== '$');
  const value = treesToYValue([{ key: '$', children: nodes, slots: root?.slots ?? {} }]);
  if (!mapping(value) || !mapping(value.$))
    throw new UnsupportedSemanticsError('Invalid document result.');
  return value.$;
}

/** A merge-local projection. The semantic codec remains strict on all other paths. */
export function readRepositoryMergeContent(state: State) {
  if (
    state.codec.mediaType !== yopsStateCodec.mediaType ||
    state.codec.version !== yopsStateCodec.version ||
    !mapping(state.value) ||
    Object.hasOwn(state.value, 'domain')
  ) {
    return { format: 'semantic' as const, content: decodeRepositorySemanticState(state) };
  }
  const content = documentContent(state.value);
  uniqueMergePaths(content, 'document');
  if (canonical(documentValue(content)) !== canonical(state.value))
    throw new UnsupportedSemanticsError('Lossy document merge input.');
  return { format: 'document' as const, content };
}

export function mergeContentInputs(base: State, source: State, target: State) {
  const left = readRepositoryMergeContent(base);
  const incoming = readRepositoryMergeContent(source);
  const current = readRepositoryMergeContent(target);
  if (left.format !== incoming.format || left.format !== current.format)
    throw new UnsupportedSemanticsError('Merge inputs must use the same State format.');
  return {
    format: current.format,
    base: left.content,
    source: incoming.content,
    target: current.content,
  };
}

export function writeRepositoryMergeContent(
  format: RepositoryMergeFormat,
  content: SemanticContent
) {
  if (format === 'semantic') return createRepositorySemanticState(content);
  const value = documentValue(content);
  // Reject edited results with a slot/child collision or duplicate path rather
  // than silently discarding one of the user's selections during conversion.
  const frames = (input: SemanticContent) =>
    flattenTrees(input.trees).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (canonical(frames(content)) !== canonical(frames(documentContent(value))))
    throw new UnsupportedSemanticsError(
      'Cannot represent the selected fields as a lossless document.'
    );
  return createYOpsState(value);
}
