import { isDeepStrictEqual } from 'node:util';
import { MergeSchemaResolutionSchema, type MergeWorkspaceDecision } from '@t3x-dev/api-client';
import {
  compileSchemaContentMigration,
  type DraftDocument,
  mergeContentInputs,
  prepareCheckedMerge,
  prepareRepositoryYOpsMergeWrite,
  prepareRepositoryYOpsStateWrite,
  REPOSITORY_MERGE_POLICY,
  REPOSITORY_STATE_POLICY,
  RepositoryStateDecisionDeniedError,
  RepositoryStateProposalError,
  type RepositoryWriterPolicyBinding,
  readRepositoryMergeContent,
  TransitionReviewStaleError,
  writeRepositoryMergeContent,
  writtenDocument,
} from '@t3x-dev/application';
import {
  type CommitV2,
  chooseMerge,
  createRepositorySemanticState,
  createYOpsState,
  decisionFromChoices,
  decodeRepositorySemanticState,
  describeCommitV2,
  describeTransitionObject,
  executeMerge,
  flattenTrees,
  type MergeChange,
  type MergeChoices,
  type MergeDecision,
  type MergeResult,
  type MergeSummaryData,
  type ProposalStatement,
  type SemanticContent,
  type SlotValue,
  type State,
  sha256,
  type TransitionViewV1,
} from '@t3x-dev/core';
import {
  type AnyDB,
  findConversationById,
  findTurnsByConversation,
  getTransitionRefHead,
  getVerifiedTransitionCommitGraph,
  listTransitionCommitProjectIds,
  TransitionHeadConflictError,
  type VerifiedTransitionCommitGraph,
} from '@t3x-dev/storage';
import type { CanonicalTimestamp, EvidenceRef, ProtocolValue } from '@t3x-dev/transition';
import {
  followMoves,
  movedApart,
  movesOfShared,
  movesSince,
  type RecordedMove,
  reservedMergeName,
  traceMoves,
  valueAtKeys,
  writtenMovePath,
} from './recorded-moves';
import {
  advanceMergedSchemaWorkspace,
  MERGE_SCHEMA_ACTOR,
  mergedSchemaContent,
  persistRepositoryMergedSchema,
  prepareRepositorySchemaMerge,
  type RepositoryMergedSchema,
  RepositorySchemaMergeError,
  validateRepositoryMergedSchema,
} from './repository-schema-merge';
import {
  commitPreparedRepositoryTransition,
  TransitionDecisionDeniedError,
} from './transition-control-plane/lifecycle';
import { workspaceProvenance } from './workspace-provenance';

type ActorRef = ProposalStatement['actor'];

export interface CommitRepositoryYOpsStateInput {
  db: AnyDB;
  projectId: string;
  refName: string;
  /** Exact head observed by the application command; never inferred inside the write. */
  expectedHead: string | null;
  target: State;
  /** Trusted server-derived actor, never copied from a request body. */
  actor: ActorRef;
  intent?: string;
  rationale?: string;
  /** Server-resolved immutable source provenance for the Proposal claims. */
  evidence?: readonly EvidenceRef[];
  yopsLogIds?: readonly string[];
  /** Exact server-selected policy binding; compatibility callers retain the built-in policy. */
  policyBinding?: RepositoryWriterPolicyBinding;
  /**
   * `server-selected` revalidates the observed binding, including absence,
   * under the commit transaction lock. Omission preserves explicit/internal
   * policy semantics.
   */
  policyBindingSource?: 'explicit' | 'server-selected';
}

export interface CommitRepositoryYOpsStateResult {
  commit: CommitV2;
  commitDigest: string;
  transition: TransitionViewV1;
}

export class RepositoryStateDomainUnsupportedError extends Error {
  readonly code = 'UNSUPPORTED_DOMAIN';

  constructor(message: string) {
    super(message);
    this.name = 'RepositoryStateDomainUnsupportedError';
  }
}

export class RepositoryCommitMembershipAmbiguousError extends Error {
  readonly code = 'COMMIT_MEMBERSHIP_AMBIGUOUS';

  constructor(
    readonly digest: string,
    readonly projectIds: readonly string[]
  ) {
    super(`Commit ${digest} belongs to multiple projects; an explicit project is required`);
    this.name = 'RepositoryCommitMembershipAmbiguousError';
  }
}

export {
  RepositoryStateDecisionDeniedError,
  RepositoryStateProposalError,
  TransitionReviewStaleError,
};

/** Losslessly encode structured repository content in the versioned YOps State domain. */
export function createRepositoryYOpsStateFromSemanticContent(content: SemanticContent): State {
  return createRepositorySemanticState(content);
}

/** Resolve one conversation into immutable turn-level Proposal EvidenceRefs. */
export async function getRepositoryConversationEvidence(
  db: AnyDB,
  projectId: string,
  conversationId: string
): Promise<EvidenceRef[]> {
  const conversation = await findConversationById(db, conversationId);
  if (conversation === null || conversation.projectId !== projectId) return [];
  const turns = await findTurnsByConversation(db, {
    conversationId,
    order: 'asc',
    limit: 10_000,
    offset: 0,
  });
  const pendingStartedAt = conversation.commitTrackingStartedAt;
  const pendingTurns =
    pendingStartedAt === null ? [] : turns.filter((turn) => turn.createdAt >= pendingStartedAt);
  return pendingTurns.map((turn) => ({
    resource: {
      uri: `t3x://projects/${encodeURIComponent(projectId)}/conversations/${encodeURIComponent(conversationId)}/turns/${encodeURIComponent(turn.turnHash)}`,
      mediaType: 'text/plain;charset=utf-8',
      digest: `sha256:${sha256(turn.content)}` as `sha256:${string}`,
    },
    locator: {
      scheme: 't3x.text-quote/v1',
      value: { quote: turn.content },
    },
  }));
}

/** Decode only the repository SemanticContent domain; never guess another State shape. */
export function decodeRepositorySemanticContentState(state: State): SemanticContent {
  try {
    return decodeRepositorySemanticState(state);
  } catch (error) {
    throw new RepositoryStateDomainUnsupportedError(
      error instanceof Error
        ? error.message
        : 'State is not a t3x.dev/semantic-content version 1 YOps document'
    );
  }
}

export interface RepositorySemanticCommitProjection {
  digest: string;
  projectId: string;
  schema: CommitV2['schema'];
  parents: string[];
  actor: ActorRef;
  recordedAt: string;
  intent: string | null;
  rationale: string | null;
  evidence: EvidenceRef[];
  semanticContent: SemanticContent;
}

function claimValue(claim: ProposalStatement['predicate']['intent']): string | null {
  return claim.mode === 'unspecified' ? null : claim.value;
}

function claimEvidence(claim: ProposalStatement['predicate']['intent']): EvidenceRef[] {
  return claim.mode === 'unspecified' ? [] : structuredClone(claim.evidence);
}

/** Resolve one verified CommitV2 through the explicit repository semantic State codec. */
export async function getRepositorySemanticCommit(
  db: AnyDB,
  digest: string,
  projectId?: string
): Promise<RepositorySemanticCommitProjection | null> {
  let resolvedProjectId = projectId;
  if (resolvedProjectId === undefined) {
    const projectIds = await listTransitionCommitProjectIds(db, digest);
    if (projectIds.length === 0) return null;
    if (projectIds.length !== 1) {
      throw new RepositoryCommitMembershipAmbiguousError(digest, projectIds);
    }
    resolvedProjectId = projectIds[0];
  }
  const graph = await getVerifiedTransitionCommitGraph(db, resolvedProjectId, digest);
  if (graph === null) return null;
  return projectRepositoryCommit(
    graph,
    resolvedProjectId,
    digest,
    decodeRepositorySemanticContentState(graph.state)
  );
}

/** Only pull requests admit ordinary documents alongside the strict semantic codec. */
export async function getRepositoryMergeCommit(db: AnyDB, digest: string, projectId: string) {
  const graph = await getVerifiedTransitionCommitGraph(db, projectId, digest);
  if (!graph) return null;
  try {
    const { format, content } = readRepositoryMergeContent(graph.state);
    return { ...projectRepositoryCommit(graph, projectId, digest, content), format };
  } catch (error) {
    throw new RepositoryStateDomainUnsupportedError(
      error instanceof Error ? error.message : 'Unsupported merge input.'
    );
  }
}

function projectRepositoryCommit(
  graph: VerifiedTransitionCommitGraph,
  projectId: string,
  digest: string,
  semanticContent: SemanticContent
): RepositorySemanticCommitProjection {
  return {
    digest,
    projectId,
    schema: graph.commit.schema,
    parents: graph.commit.parents.map((parent) => parent.digest),
    actor: { ...graph.proposal.actor },
    recordedAt: graph.recordedAt,
    intent: claimValue(graph.proposal.predicate.intent),
    rationale: claimValue(graph.proposal.predicate.rationale),
    evidence: [
      ...claimEvidence(graph.proposal.predicate.intent),
      ...claimEvidence(graph.proposal.predicate.rationale),
    ],
    semanticContent,
  };
}

/**
 * Persist one complete YOps repository state-change graph and advance its ref.
 *
 * This is the shared one-shot application path for task-oriented commands that
 * already have an exact target State. It always creates Effect, Proposal,
 * deterministic replay Statement, accepted Decision, CommitV2, and an
 * expected-head ref CAS. External systems and protocol storage stay outside
 * the deterministic mutation driver.
 */
export async function commitRepositoryYOpsState(
  input: CommitRepositoryYOpsStateInput
): Promise<CommitRepositoryYOpsStateResult> {
  const actor = structuredClone(input.actor);
  const policyBindingSource = input.policyBindingSource ?? 'explicit';
  const policyBinding =
    input.policyBinding === undefined ? undefined : structuredClone(input.policyBinding);
  const serverPolicyBindingExpectation =
    policyBindingSource === 'server-selected'
      ? { expected: policyBinding ?? null, required: actor.kind !== 'human' }
      : undefined;
  const head = await getTransitionRefHead(input.db, {
    projectId: input.projectId,
    refName: input.refName,
  });
  if (head.head !== input.expectedHead) {
    throw new TransitionHeadConflictError(input.expectedHead, head.head);
  }

  const base = head.format === 'empty' ? createYOpsState({}) : head.state;
  const recordedAt = new Date().toISOString() as CanonicalTimestamp;
  const prepared = prepareRepositoryYOpsStateWrite({
    projectId: input.projectId,
    refName: input.refName,
    expectedHead: input.expectedHead,
    base,
    target: input.target,
    ...(head.format === 'transition_v2' ? { parentCommit: head.commit } : {}),
    actor,
    ...(input.intent === undefined ? {} : { intent: input.intent }),
    ...(input.rationale === undefined ? {} : { rationale: input.rationale }),
    ...(input.evidence === undefined ? {} : { evidence: input.evidence }),
    ...(input.yopsLogIds === undefined ? {} : { yopsLogIds: input.yopsLogIds }),
    policyBinding: policyBinding ?? REPOSITORY_STATE_POLICY,
    ...(serverPolicyBindingExpectation === undefined ? {} : { serverPolicyBindingExpectation }),
    recordedAt,
  });
  try {
    const created = await commitPreparedRepositoryTransition({
      db: input.db,
      preparedTarget: prepared.target,
      projectId: prepared.target.projectId,
      refName: prepared.target.refName,
      expectedHead: prepared.target.expectedHead,
      proposal: prepared.proposal,
      effect: prepared.effect,
      rationale: prepared.rationale,
      decidedAt: prepared.decidedAt,
      authority: prepared.authority,
      parents: prepared.parents,
      objects: prepared.objects,
      ...(prepared.yopsLogIds === undefined ? {} : { yopsLogIds: prepared.yopsLogIds }),
      ...(prepared.serverPolicyBindingExpectation === undefined
        ? {}
        : { serverPolicyBindingExpectation: prepared.serverPolicyBindingExpectation }),
    });
    return created;
  } catch (error) {
    if (error instanceof TransitionDecisionDeniedError) {
      throw new RepositoryStateDecisionDeniedError(error.failures);
    }
    throw error;
  }
}

export class RepositoryMergeCommitNotFoundError extends Error {
  readonly code = 'NOT_FOUND';

  constructor(readonly digest: string) {
    super(`CommitV2 not found in project: ${digest}`);
    this.name = 'RepositoryMergeCommitNotFoundError';
  }
}

export class RepositoryMergeInvalidError extends Error {
  readonly code = 'INVALID_REQUEST';

  constructor(message: string) {
    super(message);
    this.name = 'RepositoryMergeInvalidError';
  }
}

interface CommitDistance {
  graph: VerifiedTransitionCommitGraph;
  distance: number;
}

interface RepositoryMergeContext {
  source: VerifiedTransitionCommitGraph;
  target: VerifiedTransitionCommitGraph;
  mergeBaseState: State;
  mergeBaseDigest: string | null;
  content: ReturnType<typeof mergeContentInputs>;
  prepared: MergeResult;
  validatePaths: ReturnType<typeof prepareCheckedMerge>['validatePaths'];
  schema: RepositoryMergedSchema | null;
}

/**
 * The pinned merge drivers compare fixed paths. If one branch moved an entry that the other branch
 * edited, they would leave part of it at the old path, so stop and say how to line the branches up.
 */
function assertMergeKeepsMovedEntries(
  stored: { base: State; source: State; target: State },
  sourceMoves: readonly RecordedMove[],
  targetMoves: readonly RecordedMove[]
) {
  if (!sourceMoves.length && !targetMoves.length) return;
  const read = (state: State) => ({ value: writtenDocument(state.value as DraftDocument) });
  const states = {
    base: read(stored.base),
    source: read(stored.source),
    target: read(stored.target),
  };
  const apart = movedApart(
    movesOfShared(states.base.value, sourceMoves),
    movesOfShared(states.base.value, targetMoves)
  );
  if (apart)
    throw new RepositoryMergeInvalidError(
      `"${apart.from}" was moved to "${apart.left}" on the source branch and to "${apart.right}" on the target branch. Move it to the same path on both, then merge again.`
    );
  const check = (
    moves: readonly RecordedMove[],
    other: { value: unknown },
    moved: string,
    edited: string
  ) => {
    for (const [index, move] of moves.entries()) {
      const from = traceMoves(moves.slice(0, index), move.from);
      const to = followMoves(moves, from);
      const before = valueAtKeys(states.base.value, from);
      const after = valueAtKeys(other.value, from);
      if (
        before === undefined ||
        after === undefined ||
        writtenMovePath(from) === writtenMovePath(to) ||
        isDeepStrictEqual(before, after)
      )
        continue;
      throw new RepositoryMergeInvalidError(
        `"${writtenMovePath(from)}" was moved to "${writtenMovePath(to)}" on the ${moved} branch and edited at its old path on the ${edited} branch. Move it to the new path on the ${edited} branch too, then merge again.`
      );
    }
  };
  check(sourceMoves, states.target, 'source', 'target');
  check(targetMoves, states.source, 'target', 'source');
}

async function loadRepositoryMergeContext(input: {
  db: AnyDB;
  projectId: string;
  sourceDigest: string;
  targetDigest: string;
  decisions?: MergeDecision;
}): Promise<RepositoryMergeContext> {
  if (input.sourceDigest === input.targetDigest) {
    throw new RepositoryMergeInvalidError('Source and target CommitV2 must be different');
  }
  const cache = new Map<string, VerifiedTransitionCommitGraph>();
  const load = async (digest: string): Promise<VerifiedTransitionCommitGraph> => {
    const cached = cache.get(digest);
    if (cached !== undefined) return cached;
    const graph = await getVerifiedTransitionCommitGraph(input.db, input.projectId, digest);
    if (graph === null) throw new RepositoryMergeCommitNotFoundError(digest);
    cache.set(digest, graph);
    return graph;
  };
  const source = await load(input.sourceDigest);
  const target = await load(input.targetDigest);

  const collectAncestors = async (
    start: VerifiedTransitionCommitGraph
  ): Promise<Map<string, CommitDistance>> => {
    const distances = new Map<string, CommitDistance>();
    const queue: CommitDistance[] = [{ graph: start, distance: 0 }];
    for (let index = 0; index < queue.length; index++) {
      const current = queue[index]!;
      const digest = describeCommitV2(current.graph.commit).digest;
      const previous = distances.get(digest);
      if (previous !== undefined && previous.distance <= current.distance) continue;
      distances.set(digest, current);
      for (const parent of current.graph.commit.parents) {
        queue.push({ graph: await load(parent.digest), distance: current.distance + 1 });
      }
    }
    return distances;
  };

  const sourceAncestors = await collectAncestors(source);
  const targetAncestors = await collectAncestors(target);
  const candidates = [...sourceAncestors.entries()]
    .filter(([digest]) => targetAncestors.has(digest))
    .map(([digest, sourceDistance]) => ({
      digest,
      graph: sourceDistance.graph,
      sourceDistance: sourceDistance.distance,
      targetDistance: targetAncestors.get(digest)!.distance,
    }))
    .sort(
      (left, right) =>
        left.sourceDistance + left.targetDistance - (right.sourceDistance + right.targetDistance) ||
        Math.max(left.sourceDistance, left.targetDistance) -
          Math.max(right.sourceDistance, right.targetDistance) ||
        left.digest.localeCompare(right.digest)
    );
  const mergeBase = candidates[0]?.graph ?? null;
  const mergeBaseState =
    mergeBase?.state ?? createRepositorySemanticState({ trees: [], relations: [] });
  const mergeBaseDigest = candidates[0]?.digest ?? null;
  const [sourceMoves, targetMoves] = await Promise.all(
    [input.sourceDigest, input.targetDigest].map((digest) =>
      movesSince(input.db, input.projectId, digest, mergeBaseDigest)
    )
  );
  assertMergeKeepsMovedEntries(
    { base: mergeBaseState, source: source.state, target: target.state },
    sourceMoves!,
    targetMoves!
  );
  const reserved = await reservedMergeName(input.db, {
    projectId: input.projectId,
    base: mergeBaseState.value,
    source: { digest: input.sourceDigest, value: source.state.value },
    target: { digest: input.targetDigest, value: target.state.value },
  });
  if (reserved)
    throw new RepositoryMergeInvalidError(
      `The new file "${reserved.name}" on the ${reserved.side} branch uses the name of the file that moved to "${reserved.owner}" on the other branch. Rename the new file, then merge again.`
    );
  let content: RepositoryMergeContext['content'];
  try {
    content = mergeContentInputs(mergeBaseState, source.state, target.state);
  } catch (error) {
    throw new RepositoryMergeInvalidError(
      error instanceof Error ? error.message : 'Incompatible merge inputs.'
    );
  }
  const { prepared, validatePaths } = prepareCheckedMerge(
    content.base,
    content.source,
    content.target,
    input.projectId
  );
  const schema = await prepareRepositorySchemaMerge({
    db: input.db,
    projectId: input.projectId,
    base: mergeBase,
    source,
    target,
    resolution:
      (input.decisions as MergeWorkspaceDecision | undefined)?.schemaResolution === undefined
        ? undefined
        : MergeSchemaResolutionSchema.parse(
            (input.decisions as MergeWorkspaceDecision).schemaResolution
          ),
    allowUnresolved: true,
  });
  return {
    source,
    target,
    mergeBaseState,
    mergeBaseDigest,
    content,
    prepared,
    validatePaths,
    schema,
  };
}

/** The field that a JSON pointer inside a section starts with. */
function fieldOf(pointer: string): string {
  return (pointer.split('/')[1] ?? '').replaceAll('~1', '/').replaceAll('~0', '~');
}

/** Writes one choice per change as the decision that a merge commit stores. */
function decideMerge(
  context: RepositoryMergeContext,
  choices: MergeChoices,
  relations?: Pick<MergeDecision, 'keepRelationsFromSource' | 'keepRelationsFromTarget'>
): MergeDecision {
  const { base, source, target } = context.content;
  return decisionFromChoices(base, source, target, context.prepared, choices, relations);
}

/** The decision for these choices. Without choices, every change that does not clash is taken. */
export async function decideRepositoryYOpsMerge(
  input: Omit<PrepareRepositoryYOpsMergeInput, 'decisions'> & {
    choices: MergeChoices;
    relations?: Pick<MergeDecision, 'keepRelationsFromSource' | 'keepRelationsFromTarget'>;
  }
): Promise<MergeDecision> {
  const context = await loadRepositoryMergeContext(input);
  const decision = decideMerge(context, input.choices, input.relations);
  context.validatePaths(decision);
  return decision;
}

function mergedContentState(context: RepositoryMergeContext, decisions: MergeDecision) {
  const { format, base, source, target } = context.content;
  const merged = executeMerge(base, source, target, context.prepared, decisions);
  try {
    return writeRepositoryMergeContent(format, merged);
  } catch (error) {
    throw new RepositoryMergeInvalidError(
      error instanceof Error ? error.message : 'Invalid merge result.'
    );
  }
}

export interface PrepareRepositoryYOpsMergeInput {
  db: AnyDB;
  projectId: string;
  sourceDigest: string;
  targetDigest: string;
  decisions?: MergeDecision;
}

/** Recompute the merge plan only from verified CommitV2 graphs. */
export async function prepareRepositoryYOpsMerge(
  input: PrepareRepositoryYOpsMergeInput
): Promise<MergeResult> {
  const { prepared, nodes } = await reviewRepositoryYOpsMerge(input);
  const reviewed = new Map(nodes.map((node) => [node.path, node]));
  return {
    ...prepared,
    conflicts: prepared.conflicts.map((conflict) => {
      const node = reviewed.get(conflict.path);
      if (!node) throw new RepositoryMergeInvalidError('Missing merge review for ' + conflict.path);
      return {
        ...conflict,
        autoMergedSlots: Object.fromEntries(
          node.slots.flatMap(({ key, merged }) =>
            merged === undefined ? [] : [[key, merged] as const]
          )
        ),
      };
    }),
  };
}

/** Shared readiness/execution validation against the actual content conflict decisions. */
export async function inspectRepositoryYOpsMergeSchema(
  input: PrepareRepositoryYOpsMergeInput & { decisions?: MergeDecision }
) {
  const context = await loadRepositoryMergeContext(input);
  const decisions = input.decisions ?? decideMerge(context, {});
  context.validatePaths(decisions);
  if (!context.schema)
    return { schema: null, validation: null, before: null, after: null, error: null };
  if (context.schema.unresolved.length || context.schema.definitionError)
    return {
      schema: context.schema,
      validation: null,
      before: null,
      after: null,
      error: context.schema.definitionError,
    };
  if (context.prepared.conflicts.some((item) => !decisions.conflictResolutions[item.path]))
    return { schema: context.schema, validation: null, before: null, after: null, error: null };
  const before = mergedContentState(context, decisions);
  let result = before;
  try {
    result = migrateRepositoryMergeContent(before, context.schema.rootKey, input.decisions);
  } catch (error) {
    return {
      schema: context.schema,
      validation: null,
      before: before.value,
      after: null,
      error: error instanceof Error ? error.message : 'Invalid content migration.',
    };
  }
  return {
    schema: context.schema,
    before: before.value,
    after: result.value,
    error: null,
    validation: validateRepositoryMergedSchema(
      result,
      context.schema,
      {
        id: 'repository-merge-readiness',
        recordedAt: new Date().toISOString() as CanonicalTimestamp,
      },
      await workspaceProvenance(
        input.db,
        input.projectId,
        { sourceBundle: context.schema.contentSources },
        mergedSchemaContent(result, context.schema.rootKey).tree as ProtocolValue,
        { workspaceId: undefined }
      )
    ),
  };
}

function migrateRepositoryMergeContent(state: State, rootKey: string, decisions?: MergeDecision) {
  const resolution = (decisions as MergeWorkspaceDecision | undefined)?.schemaResolution;
  if (!resolution?.commands.length) return state;
  try {
    return createYOpsState(
      compileSchemaContentMigration(state.value as never, rootKey, resolution.commands, 'project')
        .document
    );
  } catch (error) {
    throw new RepositorySchemaMergeError(
      error instanceof Error ? error.message : 'Invalid content migration.'
    );
  }
}

type FlatNode = ReturnType<typeof flattenTrees>[number];

export interface RepositoryMergeReviewSlot {
  key: string;
  base?: SlotValue;
  source?: SlotValue;
  target?: SlotValue;
  /** Value the deterministic merge keeps; absent for conflicting slots. */
  merged?: SlotValue;
  conflict: boolean;
}

export interface RepositoryMergeReviewNode {
  path: string;
  status: 'conflict' | 'auto' | 'source_only' | 'target_only';
  presence: { base: boolean; source: boolean; target: boolean };
  slots: RepositoryMergeReviewSlot[];
}

export interface RepositoryMergeReview {
  schemaMerge?: {
    schemaHash: string;
    rootKey: string;
    changes: RepositoryMergedSchema['changes'];
    conflicts: RepositoryMergedSchema['conflicts'];
    unresolved: string[];
    definitionError: string | null;
  };
  prepared: MergeResult;
  mergeBaseDigest: string | null;
  nodes: RepositoryMergeReviewNode[];
  changes: MergeChange[];
}

function sameSlot(left: SlotValue | undefined, right: SlotValue | undefined): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

/** `result` is the section that the merge itself will write. */
function reviewSlots(
  base: FlatNode | undefined,
  source: FlatNode | undefined,
  target: FlatNode | undefined,
  result: FlatNode | undefined,
  conflictKeys: ReadonlySet<string>,
  includeUnchanged: boolean
): RepositoryMergeReviewSlot[] {
  const keys = [
    ...new Set([
      ...Object.keys(base?.slots ?? {}),
      ...Object.keys(source?.slots ?? {}),
      ...Object.keys(target?.slots ?? {}),
    ]),
  ].sort();
  return keys.flatMap((key): RepositoryMergeReviewSlot[] => {
    const baseValue = base?.slots[key];
    const sourceValue = source?.slots[key];
    const targetValue = target?.slots[key];
    if (!includeUnchanged && sameSlot(baseValue, sourceValue) && sameSlot(baseValue, targetValue))
      return [];
    const conflict = conflictKeys.has(key);
    const merged = conflict ? undefined : result?.slots[key];
    return [
      {
        key,
        ...(baseValue !== undefined ? { base: baseValue } : {}),
        ...(sourceValue !== undefined ? { source: sourceValue } : {}),
        ...(targetValue !== undefined ? { target: targetValue } : {}),
        ...(merged !== undefined ? { merged } : {}),
        conflict,
      },
    ];
  });
}

/** Explain the merge plan per node: every changed slot with its base, source, and target value. */
export async function reviewRepositoryYOpsMerge(
  input: PrepareRepositoryYOpsMergeInput
): Promise<RepositoryMergeReview> {
  const context = await loadRepositoryMergeContext(input);
  const { prepared } = context;
  // Sections missing from the clean decision are the ones that need a person.
  const clean = decideMerge(context, {});
  context.validatePaths(input.decisions ?? clean);
  const { base, source, target } = context.content;
  const frames = (content: SemanticContent) =>
    new Map(flattenTrees(content.trees).map((f) => [f.id, f]));
  const baseFrames = frames(context.content.base);
  const sourceFrames = frames(context.content.source);
  const targetFrames = frames(context.content.target);
  const { changes, trees } = chooseMerge(base, source, target);
  const mergedFrames = new Map(flattenTrees(trees).map((frame) => [frame.id, frame]));
  // A field needs a decision only when one of its changes clashes. Lists can merge item by item.
  const conflictKeys = new Map<string, Set<string>>();
  for (const change of changes) {
    if (!change.conflict) continue;
    const keys = conflictKeys.get(change.node) ?? new Set();
    if (change.path) keys.add(fieldOf(change.path));
    conflictKeys.set(change.node, keys);
  }
  const statusByPath = new Map<string, RepositoryMergeReviewNode['status']>([
    ...prepared.autoKept.map((path) => [path, 'auto'] as const),
    ...prepared.onlyInSource.map((path) => [path, 'source_only'] as const),
    ...prepared.onlyInTarget.map((path) => [path, 'target_only'] as const),
    ...prepared.conflicts.map(
      ({ path }) => [path, clean.conflictResolutions[path] ? 'auto' : 'conflict'] as const
    ),
  ]);
  const replaced = new Set(prepared.conflicts.map((conflict) => conflict.path));
  const nodes = [...statusByPath.entries()]
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .flatMap(([path, status]): RepositoryMergeReviewNode[] => {
      const base = baseFrames.get(path);
      const source = sourceFrames.get(path);
      const target = targetFrames.get(path);
      // These sections may be written as a whole, so their untouched slots are needed too.
      const slots = reviewSlots(
        base,
        source,
        target,
        mergedFrames.get(path),
        conflictKeys.get(path) ?? new Set(),
        replaced.has(path)
      );
      const presenceChanged =
        Boolean(base) !== Boolean(source) || Boolean(base) !== Boolean(target);
      if (status === 'auto' && slots.length === 0 && !presenceChanged) return [];
      return [
        {
          path,
          status,
          presence: { base: Boolean(base), source: Boolean(source), target: Boolean(target) },
          slots,
        },
      ];
    });
  return {
    prepared,
    mergeBaseDigest: context.mergeBaseDigest,
    nodes,
    changes,
    ...(context.schema
      ? {
          schemaMerge: {
            schemaHash: context.schema.schemaHash,
            rootKey: context.schema.rootKey,
            changes: context.schema.changes,
            conflicts: context.schema.conflicts,
            unresolved: context.schema.unresolved,
            definitionError: context.schema.definitionError,
          },
        }
      : {}),
  };
}

export interface CommitRepositoryYOpsMergeInput extends PrepareRepositoryYOpsMergeInput {
  refName: string;
  decisions: MergeDecision;
  /** Reviewed PR author; distinct from actor when another principal approves the merge. */
  proposalActor?: ActorRef;
  actor: ActorRef;
  message: string;
  /** Exact server-selected policy binding; compatibility callers retain the built-in policy. */
  policyBinding?: RepositoryWriterPolicyBinding;
  /** See {@link CommitRepositoryYOpsStateInput.policyBindingSource}. */
  policyBindingSource?: 'explicit' | 'server-selected';
}

export interface CommitRepositoryYOpsMergeResult {
  commit: CommitV2;
  commitDigest: string;
  recordedAt: string;
  content: SemanticContent;
  mergeSummary: MergeSummaryData;
  transition: TransitionViewV1;
}

/** Commit a deterministic two-parent merge through the complete Transition graph. */
export async function commitRepositoryYOpsMerge(
  input: CommitRepositoryYOpsMergeInput
): Promise<CommitRepositoryYOpsMergeResult> {
  return input.db.transaction(async (rawTx) =>
    commitRepositoryYOpsMergeInTransaction({ ...input, db: rawTx as AnyDB })
  );
}

async function commitRepositoryYOpsMergeInTransaction(
  input: CommitRepositoryYOpsMergeInput
): Promise<CommitRepositoryYOpsMergeResult> {
  const actor = structuredClone(input.actor);
  const policyBindingSource = input.policyBindingSource ?? 'explicit';
  const policyBinding =
    input.policyBinding === undefined ? undefined : structuredClone(input.policyBinding);
  const serverPolicyBindingExpectation =
    policyBindingSource === 'server-selected'
      ? { expected: policyBinding ?? null, required: actor.kind !== 'human' }
      : undefined;
  const head = await getTransitionRefHead(input.db, {
    projectId: input.projectId,
    refName: input.refName,
  });
  if (head.format !== 'transition_v2' || head.head !== input.targetDigest) {
    throw new TransitionHeadConflictError(input.targetDigest, head.head);
  }
  const context = await loadRepositoryMergeContext(input);
  if (
    describeTransitionObject(head.state).digest !==
    describeTransitionObject(context.target.state).digest
  ) {
    throw new TransitionHeadConflictError(input.targetDigest, head.head);
  }
  const recordedAt = new Date().toISOString() as CanonicalTimestamp;
  if (context.schema?.unresolved.length || context.schema?.definitionError)
    throw new RepositorySchemaMergeError(
      context.schema.definitionError ??
        `Schema conflicts require resolution: ${context.schema.unresolved.join(', ')}`
    );
  if (!context.schema && (input.decisions as MergeWorkspaceDecision).schemaResolution)
    throw new RepositorySchemaMergeError('Schema resolution requires a bound branch contract.');
  context.validatePaths(input.decisions);
  const mergedState = context.schema
    ? migrateRepositoryMergeContent(
        mergedContentState(context, input.decisions),
        context.schema.rootKey,
        input.decisions
      )
    : null;
  const validation =
    context.schema && mergedState
      ? validateRepositoryMergedSchema(
          mergedState,
          context.schema,
          { id: `repository-merge:${input.targetDigest}:${input.sourceDigest}`, recordedAt },
          await workspaceProvenance(
            input.db,
            input.projectId,
            { sourceBundle: context.schema.contentSources },
            mergedSchemaContent(mergedState, context.schema.rootKey).tree as ProtocolValue,
            { workspaceId: undefined }
          )
        )
      : null;
  if (validation && validation.predicate.outcome !== 'passed') {
    const details =
      validation.predicate.outcome === 'failed'
        ? [...validation.predicate.errors, ...validation.predicate.gaps]
            .map((issue) => `${issue.path}: ${issue.message}`)
            .join('; ')
        : validation.predicate.outcome;
    throw new RepositorySchemaMergeError(
      `Merged content does not pass the merged Schema: ${details}`
    );
  }
  const prepared = prepareRepositoryYOpsMergeWrite({
    projectId: input.projectId,
    refName: input.refName,
    sourceDigest: input.sourceDigest,
    targetDigest: input.targetDigest,
    sourceState: context.source.state,
    targetState: context.target.state,
    mergeBaseState: context.mergeBaseState,
    sourceCommit: context.source.commit,
    targetCommit: context.target.commit,
    decisions: input.decisions,
    ...(input.proposalActor === undefined ? {} : { proposalActor: input.proposalActor }),
    ...(context.schema
      ? {
          contentMigration: {
            rootKey: context.schema.rootKey,
            commands: (input.decisions as MergeWorkspaceDecision).schemaResolution?.commands ?? [],
          },
        }
      : {}),
    actor,
    message: input.message,
    policyBinding: policyBinding ?? REPOSITORY_MERGE_POLICY,
    ...(serverPolicyBindingExpectation === undefined ? {} : { serverPolicyBindingExpectation }),
    recordedAt,
    ...(validation
      ? { observations: [{ statement: validation, issuerContext: { actor: MERGE_SCHEMA_ACTOR } }] }
      : {}),
  });
  if (
    mergedState &&
    describeTransitionObject(mergedState).digest !==
      describeTransitionObject(prepared.result).digest
  )
    throw new RepositorySchemaMergeError('The replayed result differs from the validated merge.');
  if (context.schema)
    await persistRepositoryMergedSchema(input.db, input.projectId, context.schema);
  let created: Awaited<ReturnType<typeof commitPreparedRepositoryTransition>>;
  try {
    created = await commitPreparedRepositoryTransition({
      db: input.db,
      preparedTarget: prepared.target,
      projectId: prepared.target.projectId,
      refName: prepared.target.refName,
      expectedHead: prepared.target.expectedHead,
      proposal: prepared.proposal,
      effect: prepared.effect,
      rationale: prepared.rationale,
      decidedAt: prepared.decidedAt,
      authority: prepared.authority,
      parents: prepared.parents,
      objects: prepared.objects,
      ...(prepared.serverPolicyBindingExpectation === undefined
        ? {}
        : { serverPolicyBindingExpectation: prepared.serverPolicyBindingExpectation }),
    });
  } catch (error) {
    if (error instanceof TransitionDecisionDeniedError) {
      throw new RepositoryStateDecisionDeniedError(error.failures);
    }
    throw error;
  }

  if (context.schema)
    await advanceMergedSchemaWorkspace({
      db: input.db,
      projectId: input.projectId,
      refName: input.refName,
      expectedHead: input.targetDigest,
      commitDigest: created.commitDigest,
      result: prepared.result,
      contract: context.schema,
    });
  return {
    commit: created.commit,
    commitDigest: created.commitDigest,
    recordedAt,
    content: prepared.content,
    mergeSummary: prepared.mergeSummary,
    transition: created.transition,
  };
}
