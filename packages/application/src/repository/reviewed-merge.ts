import { createHash } from 'node:crypto';
import {
  CHOICE_MERGE_DRIVER_REF,
  type CreateSemanticMergeEffectInput,
  createRepositorySemanticState,
  createSemanticMergeEffect,
  createYOpsState,
  decodeRepositorySemanticState,
  PROJECT_MERGE_DRIVER_REF,
  SEMANTIC_MERGE_MUTATION_DRIVER_REF,
  SHARED_MERGE_DRIVER_REF,
  YOPS_MUTATION_DRIVER_REF,
} from '@t3x-dev/core';
import {
  canonicalizeProtocolValue,
  describeProtocolObject,
  EFFECT_SCHEMA,
  type EffectDefinition,
  type MutationDriver,
  mutationDriverKey,
  type ProtocolValue,
  parseEffect,
  type ResolvedInputs,
  replay,
  StaleBaseError,
  type State,
  UnsupportedSemanticsError,
} from '@t3x-dev/transition';
import {
  compileSchemaContentMigration,
  type SchemaContentMigrationCommand,
} from '../schema-authoring/content-migration';
import type { DraftDocument } from '../workspace-authoring/types';
import {
  mergeContentInputs,
  readRepositoryMergeContent,
  writeRepositoryMergeContent,
} from './merge-content';

const operationSchema = 't3x.application/reviewed-semantic-merge/v1';
const spec: ProtocolValue = {
  protocol: 't3x.dev/reviewed-semantic-merge',
  protocolVersion: '1',
  merge: SEMANTIC_MERGE_MUTATION_DRIVER_REF,
  nativeOperations: YOPS_MUTATION_DRIVER_REF,
  migration: 'schema-content-migration@1',
  operationSchema,
  inputs: ['merge-base', 'merge-source'],
  scope: 'semantic-content-only',
};
export const REVIEWED_MERGE_DRIVER_REF = Object.freeze({
  protocol: 't3x.dev/reviewed-semantic-merge',
  protocolVersion: '1',
  specDigest:
    `sha256:${createHash('sha256').update(canonicalizeProtocolValue(spec)).digest('hex')}` as const,
});
const projectReviewedRef = Object.freeze({
  ...REVIEWED_MERGE_DRIVER_REF,
  protocolVersion: '2',
  specDigest: `sha256:${createHash('sha256')
    .update(
      canonicalizeProtocolValue({
        ...spec,
        protocolVersion: '2',
        merge: PROJECT_MERGE_DRIVER_REF,
        migration: 'schema-content-migration@2',
      })
    )
    .digest('hex')}` as const,
});
// A separate pinned adapter keeps v1/v2 Effects and their semantic-only domain intact.
const documentRef = Object.freeze({
  ...REVIEWED_MERGE_DRIVER_REF,
  protocolVersion: '3',
  specDigest: `sha256:${createHash('sha256')
    .update(
      canonicalizeProtocolValue({
        ...spec,
        protocolVersion: '3',
        merge: PROJECT_MERGE_DRIVER_REF,
        migration: 'schema-content-migration@2',
        scope: 'ordinary-yops-mapping/v1',
        projection: 'mapping-children-and-root-slots-at-$@1',
      })
    )
    .digest('hex')}` as const,
});
// Versions 4 and 5 are 2 and 3 with the merge rule that workspace sync uses too.
// Versions 6 and 7 are 4 and 5 with a decision that can also leave out a clean change.
const pinned = (
  protocolVersion: string,
  merge: ProtocolValue,
  changes: Record<string, ProtocolValue> = {}
) =>
  Object.freeze({
    ...REVIEWED_MERGE_DRIVER_REF,
    protocolVersion,
    specDigest: `sha256:${createHash('sha256')
      .update(
        canonicalizeProtocolValue({
          ...spec,
          protocolVersion,
          merge,
          migration: 'schema-content-migration@2',
          ...changes,
        })
      )
      .digest('hex')}` as const,
  });
const documentScope = {
  scope: 'ordinary-yops-mapping/v1',
  projection: 'mapping-children-and-root-slots-at-$@1',
};
const refs = {
  '1': REVIEWED_MERGE_DRIVER_REF,
  '2': projectReviewedRef,
  '3': documentRef,
  '4': pinned('4', SHARED_MERGE_DRIVER_REF),
  '5': pinned('5', SHARED_MERGE_DRIVER_REF, documentScope),
  '6': pinned('6', CHOICE_MERGE_DRIVER_REF),
  '7': pinned('7', CHOICE_MERGE_DRIVER_REF, documentScope),
};
type ReviewedVersion = keyof typeof refs;
const isDocument = (version: ReviewedVersion) => ['3', '5', '7'].includes(version);
const semanticVersion = {
  '1': '1',
  '2': '2',
  '3': '2',
  '4': '3',
  '5': '3',
  '6': '4',
  '7': '4',
} as const;

function merge(input: CreateSemanticMergeEffectInput, version: ReviewedVersion) {
  if (!isDocument(version)) return createSemanticMergeEffect(input, semanticVersion[version]);
  const target = describeProtocolObject(input.target);
  if (
    input.expectedTarget !== undefined &&
    (input.expectedTarget.kind !== target.kind ||
      input.expectedTarget.schema !== target.schema ||
      input.expectedTarget.digest !== target.digest)
  )
    throw new StaleBaseError('Document merge target changed.');
  const content = mergeContentInputs(input.mergeBase, input.source, input.target);
  if (content.format !== 'document')
    throw new UnsupportedSemanticsError('Expected ordinary document merge inputs.');
  // Reuse the pinned three-way algorithm and its decision validation on a
  // lossless projection. Only the outer Effect binds and persists native States.
  return createSemanticMergeEffect(
    {
      mergeBase: createRepositorySemanticState(content.base),
      source: createRepositorySemanticState(content.source),
      target: createRepositorySemanticState(content.target),
      decisions: input.decisions,
    },
    semanticVersion[version]
  );
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
function commands(value: unknown): SchemaContentMigrationCommand[] {
  if (!Array.isArray(value) || value.length > 200)
    throw new UnsupportedSemanticsError('Invalid merge migration commands.');
  for (const command of value) {
    if (!isRecord(command)) throw new UnsupportedSemanticsError('Invalid merge migration command.');
    const keys =
      command.kind === 'move'
        ? ['kind', 'from', 'to']
        : command.kind === 'rename_node'
          ? ['kind', 'path', 'toKey']
          : command.kind === 'remove'
            ? ['kind', 'path']
            : ['kind', 'path', 'value'];
    if (
      !['set', 'append', 'remove', 'move', 'rename_node'].includes(String(command.kind)) ||
      Object.keys(command).sort().join(',') !== keys.sort().join(',') ||
      (command.kind === 'move'
        ? typeof command.from !== 'string' || typeof command.to !== 'string'
        : typeof command.path !== 'string') ||
      (command.kind === 'rename_node' && typeof command.toKey !== 'string')
    )
      throw new UnsupportedSemanticsError('Invalid merge migration command.');
  }
  return value as SchemaContentMigrationCommand[];
}

/** One-way application adapter over native semantic merge and native content operations.
 * Keeps the source parent's Result in Effect.inputs; no protocol or v1 driver changes. */
function reviewedDriver(version: ReviewedVersion): MutationDriver {
  return Object.freeze({
    ...refs[version],
    execute(target: State, definition: EffectDefinition, inputs: ResolvedInputs) {
      const operation = definition.operations[0];
      if (
        definition.operations.length !== 1 ||
        !isRecord(operation) ||
        operation.schema !== operationSchema ||
        Object.keys(operation).sort().join(',') !==
          ['schema', 'decisions', 'rootKey', 'commands'].sort().join(',') ||
        (!(isDocument(version) && operation.rootKey === null) &&
          (typeof operation.rootKey !== 'string' ||
            !/^[a-z][a-z0-9_]*$/.test(operation.rootKey))) ||
        definition.inputs.length !== 2 ||
        inputs.size !== 2
      )
        throw new UnsupportedSemanticsError('Invalid reviewed merge operation or inputs.');
      const base = inputs.get('merge-base');
      const source = inputs.get('merge-source');
      if (base?.schema !== 't3x/state/v1' || source?.schema !== 't3x/state/v1')
        throw new UnsupportedSemanticsError('Reviewed merge requires both exact State inputs.');
      const merged = merge(
        {
          target,
          mergeBase: base as State,
          source: source as State,
          decisions: operation.decisions as unknown as CreateSemanticMergeEffectInput['decisions'],
        },
        version
      );
      const state = isDocument(version)
        ? writeRepositoryMergeContent('document', merged.content)
        : merged.result;
      const edits = commands(operation.commands);
      if (operation.rootKey === null) {
        if (edits.length) throw new UnsupportedSemanticsError('Merge edits require a bound root.');
        return state;
      }
      // Replay itself validates the immutable input descriptors before this adapter executes.
      return createYOpsState(
        compileSchemaContentMigration(
          state.value as DraftDocument,
          operation.rootKey,
          edits,
          version === '1' ? 'legacy' : 'project'
        ).document
      );
    },
  });
}
export const reviewedMergeMutationDriver = reviewedDriver('1');
export const reviewedMergeMutationDrivers = new Map([
  [mutationDriverKey(REVIEWED_MERGE_DRIVER_REF), reviewedMergeMutationDriver],
  ...(['2', '3', '4', '5', '6', '7'] as const).map(
    (version) => [mutationDriverKey(refs[version]), reviewedDriver(version)] as const
  ),
]);

export function createReviewedSemanticMergeEffect(
  input: CreateSemanticMergeEffectInput & {
    rootKey: string;
    commands: readonly SchemaContentMigrationCommand[];
  }
) {
  return createReviewedMerge(input, '6');
}

export function createReviewedDocumentMergeEffect(
  input: CreateSemanticMergeEffectInput & {
    rootKey: string | null;
    commands: readonly SchemaContentMigrationCommand[];
  }
) {
  return createReviewedMerge(input, '7');
}

function createReviewedMerge(
  input: CreateSemanticMergeEffectInput & {
    rootKey: string | null;
    commands: readonly SchemaContentMigrationCommand[];
  },
  version: '6' | '7'
) {
  const merged = merge(input, version);
  const definition: EffectDefinition = {
    driver: { ...refs[version] },
    inputs: [
      { role: 'merge-base', object: describeProtocolObject(input.mergeBase) },
      { role: 'merge-source', object: describeProtocolObject(input.source) },
    ],
    operations: JSON.parse(
      canonicalizeProtocolValue([
        {
          schema: operationSchema,
          decisions: (merged.effect.operations[0] as Record<string, ProtocolValue>).decisions!,
          rootKey: input.rootKey,
          commands: input.commands as unknown as ProtocolValue,
        },
      ])
    ),
  };
  const result = replay(
    input.target,
    definition,
    new Map([
      ['merge-base', input.mergeBase],
      ['merge-source', input.source],
    ]),
    reviewedMergeMutationDrivers
  );
  return {
    prepared: merged.prepared,
    result,
    content: isDocument(version)
      ? readRepositoryMergeContent(result).content
      : decodeRepositorySemanticState(result),
    effect: parseEffect({
      schema: EFFECT_SCHEMA,
      ...definition,
      base: describeProtocolObject(input.target),
      result: describeProtocolObject(result),
    }),
  };
}
