import { createHash } from 'node:crypto';
import {
  decodeRepositorySemanticState,
  REPOSITORY_SEMANTIC_CONTENT_DOMAIN,
  type TreeNode,
} from '@t3x-dev/core';
import {
  type CommitV2,
  canonicalizeProtocolValue,
  describeProtocolObject,
  type ProtocolValue,
  type State,
} from '@t3x-dev/transition';
import { dump, JSON_SCHEMA, load } from 'js-yaml';
import { type Arrange, renderStateMarkdown } from './readableState';
import { renderStatePage } from './statePage';

export class StateExportIntegrityError extends Error {}
export class StateExportFormatError extends Error {}
export class StateExportDocumentError extends Error {}

interface CommittedStateInput {
  commitDigest: string;
  commit: CommitV2;
  state: State;
  expectedStateDigest?: string;
}
export function verifyCommittedStateIdentity(input: CommittedStateInput) {
  const sourceCommit = describeProtocolObject(input.commit);
  const sourceState = describeProtocolObject(input.state);
  if (
    sourceCommit.digest !== input.commitDigest ||
    input.commit.result.digest !== sourceState.digest ||
    (input.expectedStateDigest && input.expectedStateDigest !== sourceState.digest)
  ) {
    throw new StateExportIntegrityError('The requested commit and State do not match');
  }
  return { sourceCommit, sourceState };
}

/** Files for people to read. They always hold the document, never the storage layout. */
const READABLE_FORMATS = {
  markdown: {
    extension: 'md',
    mimeType: 'text/markdown',
    serialization: 't3x.markdown-document/v1',
  },
  html: { extension: 'html', mimeType: 'text/html', serialization: 't3x.html-page/v1' },
} as const;

export type StateExportScope = 'full-state-value' | 'document';

export function documentFields({ slots, children }: TreeNode): Record<string, unknown> {
  // Entries keep a field named __proto__ as data.
  const fields = new Map<string, unknown>(Object.entries(slots));
  for (const child of children) {
    if (fields.has(child.key)) {
      throw new StateExportDocumentError(
        `Two fields share the name "${child.key}", so a plain file cannot hold both. Export the full State instead.`
      );
    }
    fields.set(child.key, documentFields(child));
  }
  return Object.fromEntries(fields);
}

/** The file a person wrote: fields without the storage envelope or the schema's root name. */
function plainDocument(state: State, arrange: Arrange = (document) => document): unknown {
  const value = state.value;
  if (
    value === null ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    (value as Record<string, unknown>).domain !== REPOSITORY_SEMANTIC_CONTENT_DOMAIN
  ) {
    return arrange(value);
  }
  // The order is known by the full path, so it comes before the root name goes.
  const { content } = arrange({
    domain: REPOSITORY_SEMANTIC_CONTENT_DOMAIN,
    content: decodeRepositorySemanticState(state),
  }) as { content: ReturnType<typeof decodeRepositorySemanticState> };
  const { trees, relations } = content;
  if (relations.length > 0) {
    throw new StateExportDocumentError(
      'This State has relations, which a plain file cannot hold. Export the full State instead.'
    );
  }
  return documentFields(trees.length === 1 ? trees[0]! : { key: '', slots: {}, children: trees });
}

/** Where the plain file has a field: like `plainDocument`, without the name of a single root. */
export function placeInFile(state: State, place: readonly string[]): readonly string[] {
  const value = state.value;
  const wrapped =
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    (value as Record<string, unknown>).domain === REPOSITORY_SEMANTIC_CONTENT_DOMAIN;
  return wrapped && decodeRepositorySemanticState(state).trees.length === 1
    ? place.slice(1)
    : place;
}

function fileIdentity(content: string) {
  return {
    content,
    byteLength: Buffer.byteLength(content, 'utf8'),
    byteDigest: `sha256:${createHash('sha256').update(content, 'utf8').digest('hex')}`,
  };
}

/** Export a verified commit's value. Never resolve a mutable ref here. */
export function exportCommittedState(
  input: CommittedStateInput & {
    format: string;
    scope?: StateExportScope;
    title?: string;
    /** Puts the fields of a document in the order people wrote them. The full State keeps its own. */
    arrange?: Arrange;
  }
) {
  const { sourceCommit, sourceState } = verifyCommittedStateIdentity(input);
  if (input.format === 'markdown' || input.format === 'html') {
    if (input.scope === 'full-state-value') {
      throw new StateExportFormatError('Markdown and pages hold the document only');
    }
    const { extension, mimeType, serialization } = READABLE_FORMATS[input.format];
    const render = input.format === 'markdown' ? renderStateMarkdown : renderStatePage;
    const content = render(
      input.state,
      input.title?.trim() || 'Document',
      sourceCommit.digest,
      input.arrange
    );
    return {
      format: input.format,
      scope: 'document' as const,
      mimeType,
      filename: `document-${sourceCommit.digest.slice(7, 19)}.${extension}`,
      ...fileIdentity(content),
      sourceCommit,
      sourceState,
      codec: input.state.codec,
      serialization,
    };
  }
  const scope = input.scope ?? 'full-state-value';
  if (input.format !== 'json' && input.format !== 'yaml') {
    throw new StateExportFormatError('This export supports JSON, YAML, Markdown and HTML only');
  }
  // Canonicalization validates the protocol value and orders keys before serialization.
  // JSON.parse also removes prototypes without changing the committed value.
  const canonical = (value: unknown) => canonicalizeProtocolValue(value as ProtocolValue);
  const arranged = scope === 'document' && input.arrange !== undefined;
  const source =
    scope === 'document' ? plainDocument(input.state, input.arrange) : input.state.value;
  const sorted = canonical(source);
  const value = JSON.parse(arranged ? JSON.stringify(source) : sorted);
  const content =
    input.format === 'json'
      ? `${JSON.stringify(value, null, 2)}\n`
      : dump(value, {
          schema: JSON_SCHEMA,
          sortKeys: !arranged,
          noRefs: true,
          lineWidth: -1,
          noCompatMode: false,
          forceQuotes: true,
          quotingType: '"',
        });
  return {
    format: input.format,
    scope,
    mimeType: input.format === 'json' ? 'application/json' : 'application/yaml',
    filename: `${scope === 'document' ? 'document' : 'state'}-${sourceCommit.digest.slice(7, 19)}.${input.format}`,
    ...fileIdentity(content),
    sourceCommit,
    sourceState,
    codec: input.state.codec,
    serialization: input.format === 'json' ? 't3x.json-value/v1' : 't3x.yaml-value/v1',
  };
}

/**
 * The YAML file people download, read back from its text. Null when a plain file cannot hold the
 * version.
 */
export function readYamlFile(input: CommittedStateInput): unknown {
  try {
    const { content } = exportCommittedState({ ...input, format: 'yaml', scope: 'document' });
    return load(content, { schema: JSON_SCHEMA });
  } catch (error) {
    if (error instanceof StateExportDocumentError) return null;
    throw error;
  }
}
