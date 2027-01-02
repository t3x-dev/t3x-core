import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  type WorkspaceSchemaDefinitionSnapshot,
  WorkspaceSchemaDefinitionSnapshotSchema,
} from '@t3x-dev/api-client';
import {
  assertNoHiddenEdit,
  createDraftActionLedger,
  currentComposition,
  type DraftActionActor,
  type DraftActionLedger,
  type DraftDocument,
  type DraftYOp,
  placeDraftEdits,
  publishDraftAction,
  restoreDocumentOperations,
} from '@t3x-dev/application';
import {
  applyNativeYOps,
  createYOpsState,
  describeTransitionObject,
  type MergeChange,
  mergeDocuments,
  type NativeYValue,
  yopsFieldStep,
  yopsItemStep,
} from '@t3x-dev/core';
import {
  type AnyDB,
  ConflictError,
  DraftAuthoringConflictError,
  findWorkspaceDraft,
  getTransitionCommit,
  getTransitionRefHead,
  insertDraftMoves,
  listOpenWorkspaceDrafts,
  NotFoundError,
  transactWorkspaceReconciliation,
} from '@t3x-dev/storage';
import { canonicalizeProtocolValue } from '@t3x-dev/transition';
import { itemFieldAt, normalizeYSchemaObject, validateTree } from '@t3x-dev/yschema';
import { hasWaitingSchemaEdit, withoutFinishedSchemaEdit } from './finished-schema-edit';
import {
  applyMoves,
  movedApart,
  movesOfActions,
  movesOfShared,
  movesSince,
  operationMoves,
  type RecordedMove,
} from './recorded-moves';
import { schemaContentFromDocument } from './schema-evolution-impact';
import {
  buildAuthoringEffect,
  synchronizeUninitializedWorkspace,
  type WorkspaceAuthoringBasis,
  workspaceAuthoringState,
} from './workspace-authoring';
import { workspaceProvenance } from './workspace-provenance';
import { workspaceDocumentRootKey } from './workspace-schema-content';
import { captureWorkspaceSchema, committedWorkspaceSchemaAtHead } from './workspace-schema-review';
import { schemaRootKeyFromBinding } from './yschema-registry';

export interface WorkspaceReconciliationValue {
  source: 'base' | 'workspace_draft' | 'branch' | 'resolution';
  present: boolean;
  value?: DraftDocument;
}

export interface WorkspaceReconciliationConflict {
  id: string;
  path: string;
  scope: 'content' | 'schema';
  kind: 'value' | 'type' | 'collection' | 'delete_modify' | 'schema';
  base: WorkspaceReconciliationValue;
  ours: WorkspaceReconciliationValue;
  theirs: WorkspaceReconciliationValue;
}

export interface WorkspaceReconciliationPreparation {
  schema: 't3x.application/workspace-reconciliation-preparation/v1';
  preparationDigest: string;
  workspaceRevision: number;
  refName: string;
  baseHead: string | null;
  currentRefHead: string | null;
  base: DraftDocument;
  ours: DraftDocument;
  theirs: DraftDocument;
  merged: DraftDocument;
  schemaBase: WorkspaceSchemaDefinitionSnapshot;
  schemaOurs: WorkspaceSchemaDefinitionSnapshot;
  schemaTheirs: WorkspaceSchemaDefinitionSnapshot;
  schemaMerged: WorkspaceSchemaDefinitionSnapshot;
  conflicts: WorkspaceReconciliationConflict[];
}

export type WorkspaceReconciliationResolution =
  | { conflictId: string; choice: 'base' | 'ours' | 'theirs' }
  | { conflictId: string; choice: 'custom'; value: DraftDocument };

export interface WorkspaceReconciliationValidationIssue {
  code: string;
  path: string;
  message: string;
}

export class WorkspaceReconciliationConflictError extends Error {
  readonly code = 'WORKSPACE_RECONCILIATION_CONFLICT';

  constructor(readonly preparation: WorkspaceReconciliationPreparation) {
    super('Workspace has overlapping changes. Resolve the listed conflicts or discard the Draft.');
    this.name = 'WorkspaceReconciliationConflictError';
  }
}

export class WorkspaceReconciliationValidationError extends Error {
  readonly code = 'WORKSPACE_RECONCILIATION_VALIDATION_FAILED';

  constructor(readonly issues: WorkspaceReconciliationValidationIssue[]) {
    super('Resolved Workspace content does not pass its complete bound Schema validation.');
    this.name = 'WorkspaceReconciliationValidationError';
  }
}

function digest(value: unknown): string {
  const canonical = canonicalizeProtocolValue(JSON.parse(JSON.stringify(value)));
  return `sha256:${createHash('sha256').update(canonical).digest('hex')}`;
}

function schemaIdentity(snapshot: WorkspaceSchemaDefinitionSnapshot) {
  return {
    status: snapshot.status,
    schemaHash: snapshot.schemaHash,
    rootKey: snapshot.status === 'bound' ? schemaRootKeyFromBinding(snapshot.bindings[0]) : null,
  };
}

function sameSchema(
  left: WorkspaceSchemaDefinitionSnapshot,
  right: WorkspaceSchemaDefinitionSnapshot
) {
  return isDeepStrictEqual(schemaIdentity(left), schemaIdentity(right));
}

export function reconcileWorkspaceSchemas(input: {
  base: WorkspaceSchemaDefinitionSnapshot;
  ours: WorkspaceSchemaDefinitionSnapshot;
  theirs: WorkspaceSchemaDefinitionSnapshot;
}) {
  if (sameSchema(input.ours, input.base)) return { merged: input.theirs, conflict: null };
  if (sameSchema(input.theirs, input.base) || sameSchema(input.ours, input.theirs))
    return { merged: input.ours, conflict: null };
  const values = {
    path: '/schema',
    scope: 'schema' as const,
    kind: 'schema' as const,
    base: {
      source: 'base' as const,
      present: input.base.status === 'bound',
      value: input.base as unknown as DraftDocument,
    },
    ours: {
      source: 'workspace_draft' as const,
      present: input.ours.status === 'bound',
      value: input.ours as unknown as DraftDocument,
    },
    theirs: {
      source: 'branch' as const,
      present: input.theirs.status === 'bound',
      value: input.theirs as unknown as DraftDocument,
    },
  };
  return {
    merged: input.ours,
    conflict: { id: digest(values), ...values } satisfies WorkspaceReconciliationConflict,
  };
}

async function workspaceSchemaBase(
  db: AnyDB,
  projectId: string,
  refName: string,
  refHead: string | null,
  workspace: Record<string, unknown>,
  fallback: WorkspaceSchemaDefinitionSnapshot
) {
  const stored = workspace.workspaceSchemaBase as
    | { refHead?: unknown; snapshot?: unknown }
    | undefined;
  if (stored?.refHead === refHead && stored.snapshot !== undefined)
    return WorkspaceSchemaDefinitionSnapshotSchema.parse(stored.snapshot);
  return committedWorkspaceSchemaAtHead(db, projectId, refName, refHead, fallback);
}

/** One step of a JSON pointer, as it is stored. */
const pointerSegments = (pointer: string) =>
  pointer
    .split('/')
    .slice(1)
    .map((part) => part.replaceAll('~1', '/').replaceAll('~0', '~'));

function conflictKind(
  base: WorkspaceReconciliationValue,
  ours: WorkspaceReconciliationValue,
  theirs: WorkspaceReconciliationValue
): WorkspaceReconciliationConflict['kind'] {
  if (!base.present || !ours.present || !theirs.present) return 'delete_modify';
  if ([base.value, ours.value, theirs.value].some(Array.isArray)) return 'collection';
  const type = (value: DraftDocument) => (value === null ? 'null' : typeof value);
  if (new Set([type(base.value!), type(ours.value!), type(theirs.value!)]).size > 1) return 'type';
  return 'value';
}

/** The root of a bound Schema in this document. */
function boundRootKey(snapshot: WorkspaceSchemaDefinitionSnapshot, document: DraftDocument) {
  const [binding] = snapshot.bindings;
  const explicit =
    binding && typeof binding === 'object' && !Array.isArray(binding)
      ? (binding as Record<string, unknown>).rootKey
      : undefined;
  return typeof explicit === 'string' && /^[a-z][a-z0-9_]*$/.test(explicit)
    ? schemaRootKeyFromBinding(binding)
    : (workspaceDocumentRootKey(document) ?? schemaRootKeyFromBinding(binding));
}

/** A document that is stored as trees has levels that are not part of the content. */
function contentSteps(document: DraftDocument, pointer: string): string[] {
  const steps = pointerSegments(pointer);
  if (steps[0] !== 'content' || steps[1] !== 'trees') return steps;
  const names: string[] = [];
  let at: unknown = document;
  for (const [index, step] of steps.entries()) {
    if (step === 'slots') return [...names, ...steps.slice(index + 1)];
    at = (at as Record<string, unknown> | undefined)?.[step];
    const name = (at as { key?: unknown } | undefined)?.key;
    if (typeof name === 'string') names.push(name);
  }
  return names;
}

/** What the Schema says about the names of list items. */
function itemFieldsOf(snapshot: WorkspaceSchemaDefinitionSnapshot, document: DraftDocument) {
  if (snapshot.status !== 'bound' || !snapshot.definition) return undefined;
  const schema = normalizeYSchemaObject(snapshot.definition);
  const rootKey = boundRootKey(snapshot, document);
  return (pointer: string) => {
    const [root, ...inside] = contentSteps(document, pointer);
    return root === rootKey ? itemFieldAt(schema, inside) : undefined;
  };
}

/** The place of a conflict in words that stay true when a list changes, such as `[date=2 March]`. */
function placeOfChange(
  document: DraftDocument,
  change: MergeChange,
  itemField?: (pointer: string) => string | undefined
): string {
  let at: unknown = document;
  let pointer = '';
  const nameOf = (item: unknown) => {
    for (const field of [itemField?.(pointer), 'key']) {
      const value = field && (item as Record<string, unknown> | null)?.[field];
      if (field && (typeof value === 'string' || typeof value === 'number'))
        return yopsItemStep({ field, value });
    }
    return typeof item === 'string' ? yopsItemStep({ field: null, value: item }) : undefined;
  };
  const steps = pointerSegments(change.path).map((step) => {
    const inList = Array.isArray(at);
    at = (at as Record<string, unknown> | undefined)?.[step];
    const written = (inList && nameOf(at)) || yopsFieldStep(step);
    pointer += `/${yopsFieldStep(step)}`;
    return written;
  });
  const item =
    JSON.parse(change.id)[2] === undefined ? undefined : (change.source ?? change.target);
  const last = item === undefined ? undefined : nameOf(item);
  return `/${[...steps, ...(last ? [last] : [])].join('/')}`;
}

function resolvePreparation(
  { preparation, answer }: Prepared,
  resolutions: WorkspaceReconciliationResolution[]
): { document: DraftDocument; schema: WorkspaceSchemaDefinitionSnapshot } {
  const byId = new Map<string, WorkspaceReconciliationResolution>();
  for (const resolution of resolutions) {
    if (byId.has(resolution.conflictId))
      throw new DraftAuthoringConflictError(
        `Conflict ${resolution.conflictId} has more than one resolution`
      );
    byId.set(resolution.conflictId, resolution);
  }
  const expected = new Set(preparation.conflicts.map((conflict) => conflict.id));
  const unknown = [...byId.keys()].filter((id) => !expected.has(id));
  if (unknown.length)
    throw new DraftAuthoringConflictError(
      `Unknown reconciliation conflicts: ${unknown.join(', ')}`
    );
  const missing = preparation.conflicts.filter((conflict) => !byId.has(conflict.id));
  if (missing.length)
    throw new DraftAuthoringConflictError(
      `Every conflict requires a resolution: ${missing.map((conflict) => conflict.path).join(', ')}`
    );
  const answers = new Map<string, WorkspaceReconciliationValue>();
  let schema = preparation.schemaMerged;
  for (const conflict of preparation.conflicts) {
    const resolution = byId.get(conflict.id)!;
    const selected =
      resolution.choice === 'custom'
        ? { source: 'resolution' as const, present: true, value: resolution.value }
        : conflict[resolution.choice];
    if (conflict.scope === 'schema') {
      schema = WorkspaceSchemaDefinitionSnapshotSchema.parse(selected.value);
    } else {
      answers.set(conflict.id, selected);
    }
  }
  return { document: answer(answers), schema };
}

export async function validateResolvedDocument(
  db: AnyDB,
  projectId: string,
  workspaceId: string,
  workspace: Record<string, unknown>,
  document: DraftDocument,
  snapshot: WorkspaceSchemaDefinitionSnapshot
) {
  if (snapshot.status === 'unbound') return;
  const bindings = snapshot.bindings;
  if (snapshot.status !== 'bound' || bindings.length !== 1 || !snapshot.definition)
    throw new WorkspaceReconciliationValidationError([
      {
        code: 'BOUND_SCHEMA_UNAVAILABLE',
        path: '$',
        message: 'An exact bound Workspace Schema is required before conflicts can be resolved.',
      },
    ]);
  const rootKey = boundRootKey(snapshot, document);
  let content: ReturnType<typeof schemaContentFromDocument>;
  try {
    content = schemaContentFromDocument(document as Record<string, unknown>, rootKey);
  } catch (error) {
    throw new WorkspaceReconciliationValidationError([
      {
        code: 'BOUND_ROOT_INVALID',
        path: rootKey,
        message: error instanceof Error ? error.message : 'The bound Draft root is invalid.',
      },
    ]);
  }
  const report = validateTree({
    schema: normalizeYSchemaObject(snapshot.definition),
    tree: content.tree as never,
    relations: content.relations,
    provenanceByPath: await workspaceProvenance(
      db,
      projectId,
      workspace,
      content.tree as DraftDocument,
      { workspaceId }
    ),
  });
  if (!report.valid || !report.ready)
    throw new WorkspaceReconciliationValidationError(
      [...report.errors, ...report.gaps].map(({ code, path, message }) => ({
        code,
        path: String(path),
        message,
      }))
    );
}

async function assertAncestor(
  db: AnyDB,
  projectId: string,
  ancestor: string | null,
  descendant: string | null
) {
  if (ancestor === null || ancestor === descendant) return;
  if (descendant === null)
    throw new DraftAuthoringConflictError('Target branch no longer descends from the Draft Base');
  const visited = new Set<string>();
  const queue = [descendant];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current === ancestor) return;
    if (visited.has(current)) continue;
    visited.add(current);
    const commit = await getTransitionCommit(db, projectId, current);
    if (!commit) break;
    queue.push(...commit.commit.parents.map((parent) => parent.digest));
  }
  throw new DraftAuthoringConflictError(
    'Target branch diverged from the Draft Base; automatic synchronization is not allowed'
  );
}

interface Prepared {
  preparation: WorkspaceReconciliationPreparation;
  /** The merged document with the value that somebody chose for each conflict. */
  answer(values: ReadonlyMap<string, WorkspaceReconciliationValue>): DraftDocument;
}

function preparationFromDocuments(input: {
  localChanges?: LocalChanges;
  localMoves: RecordedMove[];
  branchMoves: RecordedMove[];
  workspaceRevision: number;
  refName: string;
  baseHead: string | null;
  currentRefHead: string | null;
  base: DraftDocument;
  ours: DraftDocument;
  theirs: DraftDocument;
  schemaBase: WorkspaceSchemaDefinitionSnapshot;
  schemaOurs: WorkspaceSchemaDefinitionSnapshot;
  schemaTheirs: WorkspaceSchemaDefinitionSnapshot;
}): Prepared {
  const followed = followReconciliationMoves(input);
  const schema = reconcileWorkspaceSchemas({
    base: input.schemaBase,
    ours: input.schemaOurs,
    theirs: input.schemaTheirs,
  });
  const itemField = itemFieldsOf(schema.merged, followed.theirs);
  const result = reconcileDocuments(followed.base, followed.ours, followed.theirs, itemField);
  const changeIds = new Map<string, string>();
  const contentConflicts = result.conflicts.map((change) => {
    const read = (
      source: WorkspaceReconciliationValue['source'],
      value: unknown
    ): WorkspaceReconciliationValue =>
      value === undefined
        ? { source, present: false }
        : { source, present: true, value: value as DraftDocument };
    const values = {
      path: placeOfChange(followed.theirs, change, itemField),
      scope: 'content' as const,
      base: read('base', change.base),
      ours: read('workspace_draft', change.source),
      theirs: read('branch', change.target),
    };
    const kind = conflictKind(values.base, values.ours, values.theirs);
    const id = digest({ ...values, kind });
    changeIds.set(id, change.id);
    return { id, kind, ...values };
  });
  const conflicts = schema.conflict ? [...contentConflicts, schema.conflict] : contentConflicts;
  const payload = {
    schema: 't3x.application/workspace-reconciliation-preparation/v1' as const,
    workspaceRevision: input.workspaceRevision,
    refName: input.refName,
    baseHead: input.baseHead,
    currentRefHead: input.currentRefHead,
    base: input.base,
    ours: input.ours,
    theirs: input.theirs,
    merged: result.current,
    schemaBase: input.schemaBase,
    schemaOurs: input.schemaOurs,
    schemaTheirs: input.schemaTheirs,
    schemaMerged: schema.merged,
    conflicts,
  };
  return {
    preparation: {
      ...payload,
      preparationDigest: digest(
        input.localChanges ? { ...payload, localChanges: input.localChanges } : payload
      ),
    },
    answer: (values) =>
      reconcileDocuments(
        followed.base,
        followed.ours,
        followed.theirs,
        itemField,
        Object.fromEntries(
          [...values].map(([id, { present, value }]) => [
            changeIds.get(id)!,
            present ? { value } : {},
          ])
        )
      ).current,
  };
}

/** Compare the three versions at the paths where entries are now, so an edit follows its file. */
function followReconciliationMoves(input: {
  base: DraftDocument;
  ours: DraftDocument;
  theirs: DraftDocument;
  localMoves: RecordedMove[];
  branchMoves: RecordedMove[];
}) {
  if (!input.localMoves.length && !input.branchMoves.length)
    return { base: input.base, ours: input.ours, theirs: input.theirs };
  const localMoves = movesOfShared(input.base, input.localMoves);
  const branchMoves = movesOfShared(input.base, input.branchMoves);
  const elsewhere = movedApart(localMoves, branchMoves);
  if (elsewhere)
    throw new DraftAuthoringConflictError(
      `"${elsewhere.from}" was moved to "${elsewhere.left}" in this Draft and to "${elsewhere.right}" on the branch. Undo one of the moves before syncing.`
    );
  const all = applyMoves(applyMoves(input.base, branchMoves).document, localMoves);
  return {
    base: all.document,
    ours: applyMoves(input.ours, branchMoves).document,
    theirs: applyMoves(input.theirs, localMoves).document,
  };
}

/** Put the carried edits on the new Base. Moves are replayed as moves so they stay recorded. */
function carryForwardEdits(input: {
  base: DraftDocument;
  current: DraftDocument;
  previous: DraftActionLedger;
  moves: readonly RecordedMove[];
  actionId: string;
  actor: DraftActionActor;
  publishedAt: string;
  reason: string;
}): { ledger: DraftActionLedger; moves: RecordedMove[] } {
  const ledger = createDraftActionLedger(input.base);
  const { previous, current, ...action } = input;
  const moves = movesOfShared(previous.base, input.moves);
  const { document, steps } = applyMoves(input.base, moves);
  const placed = placeDraftEdits(input.base, steps as DraftYOp[]);
  const operations: DraftYOp[] = [
    ...placed.operations,
    ...restoreDocumentOperations(document, current),
  ];
  if (!operations.length) return { ledger, moves: [] };
  const published = publishDraftAction(ledger, {
    actionId: action.actionId,
    actor: action.actor,
    publishedAt: action.publishedAt,
    reason: action.reason,
    channel: 'import',
    operations,
    expectedRevision: 0,
  });
  if (published.kind !== 'published' && published.kind !== 'no_change')
    throw new DraftAuthoringConflictError('Workspace edits could not be carried forward');
  return { ledger: published.ledger, moves: published.kind === 'published' ? placed.moves : [] };
}

interface LocalChanges {
  expected_revision: number;
  expected_ref_head: string | null;
  operations: DraftYOp[];
  reason?: string;
}

async function prepareFromDraft(
  db: AnyDB,
  draft: NonNullable<Awaited<ReturnType<typeof findWorkspaceDraft>>>,
  input: {
    projectId: string;
    expectedWorkspaceRevision: number;
    expectedRefHead: string | null;
    localChanges?: LocalChanges;
  }
) {
  if (!draft.workspace_state) throw new NotFoundError(draft.workspace_id ?? draft.id);
  if (draft.revision !== input.expectedWorkspaceRevision)
    throw new ConflictError(draft.id, input.expectedWorkspaceRevision);
  const current = workspaceAuthoringState(draft.workspace_state);
  if (draft.target_branch !== current.basis.refName)
    throw new DraftAuthoringConflictError('Target ref changed');
  const head = await getTransitionRefHead(db, {
    projectId: input.projectId,
    refName: current.basis.refName,
  });
  if (head.head !== input.expectedRefHead)
    throw new DraftAuthoringConflictError('Branch changed again; refresh before preparing sync');
  await assertAncestor(db, input.projectId, current.basis.refHead, head.head);
  const theirs =
    head.format === 'empty' ? createYOpsState({}).value : (head.state.value as DraftDocument);
  const schemaOurs = await captureWorkspaceSchema(db, input.projectId, draft.workspace_state);
  const [schemaBase, schemaTheirs] = await Promise.all([
    workspaceSchemaBase(
      db,
      input.projectId,
      current.basis.refName,
      current.basis.refHead,
      draft.workspace_state,
      schemaOurs
    ),
    committedWorkspaceSchemaAtHead(
      db,
      input.projectId,
      current.basis.refName,
      head.head,
      schemaOurs
    ),
  ]);
  // Replay against the pinned private Draft. A preview never publishes a temporary action.
  const local = input.localChanges;
  let ours = currentComposition(current.ledger);
  if (local) {
    if (
      current.basis.refHead === head.head ||
      local.expected_ref_head !== current.basis.refHead ||
      local.expected_revision !== current.ledger.compositionRevision
    )
      throw new DraftAuthoringConflictError(
        'Draft basis changed. Review local edits before syncing.'
      );
    const applied = applyNativeYOps(ours as NativeYValue, structuredClone(local.operations));
    if (!applied.ok)
      throw new DraftAuthoringConflictError(applied.error?.message ?? 'Cannot replay local edits');
    assertNoHiddenEdit(ours, applied.doc as DraftDocument);
    ours = applied.doc as DraftDocument;
  }
  const localMoves = [
    ...(await movesOfActions(
      db,
      { projectId: input.projectId, workspaceId: draft.workspace_id! },
      current.ledger.actions
    )),
    ...operationMoves(local?.operations ?? []),
  ];
  const branchMoves = isDeepStrictEqual(ours, current.ledger.base)
    ? []
    : await movesSince(db, input.projectId, head.head, current.basis.refHead);
  return preparationFromDocuments({
    localMoves,
    branchMoves,
    ...(local ? { localChanges: local } : {}),
    workspaceRevision: draft.revision,
    refName: current.basis.refName,
    baseHead: current.basis.refHead,
    currentRefHead: head.head,
    base: current.ledger.base,
    ours,
    theirs,
    schemaBase,
    schemaOurs,
    schemaTheirs,
  });
}

export async function prepareWorkspaceReconciliation(
  db: AnyDB,
  input: {
    projectId: string;
    localChanges?: LocalChanges;
    workspaceId: string;
    expectedWorkspaceRevision: number;
    expectedRefHead: string | null;
  }
) {
  const draft = await findWorkspaceDraft(db, input.projectId, input.workspaceId);
  if (!draft?.workspace_state) throw new NotFoundError(input.workspaceId);
  return (await prepareFromDraft(db, draft, input)).preparation;
}

export async function decideWorkspaceReconciliation(
  db: AnyDB,
  input: {
    projectId: string;
    localChanges?: LocalChanges;
    workspaceId: string;
    requestId: string;
    actor: DraftActionActor;
    expectedWorkspaceRevision: number;
    expectedRefHead: string | null;
    preparationDigest: string;
    action: 'adopt' | 'cancel' | 'discard' | 'resolve' | 'reset_content';
    resolutions?: WorkspaceReconciliationResolution[];
  }
) {
  const initial = await findWorkspaceDraft(db, input.projectId, input.workspaceId);
  if (!initial?.workspace_state) throw new NotFoundError(input.workspaceId);
  const initialState = workspaceAuthoringState(initial.workspace_state);
  const facts = canonicalizeProtocolValue(JSON.parse(JSON.stringify(input)));
  return transactWorkspaceReconciliation<{
    kind: 'reused' | 'no_change' | 'reconciled' | 'resolved' | 'cancelled' | 'discarded';
    preparationDigest: string;
  }>(db, { ...input, refName: initialState.basis.refName }, async (tx, draft) => {
    const workspace = draft.workspace_state!;
    const current = workspaceAuthoringState(workspace);
    const history = (workspace.authoringReconciliations ?? []) as Array<Record<string, unknown>>;
    const receipt = history.find((entry) => entry.requestId === input.requestId);
    if (receipt) {
      if (receipt.facts !== facts)
        throw new DraftAuthoringConflictError(
          'Reconciliation decision request was reused with different facts'
        );
      return {
        workspace: null,
        value: { kind: 'reused' as const, preparationDigest: input.preparationDigest },
      };
    }
    if (input.localChanges && input.action !== 'adopt' && input.action !== 'resolve')
      throw new DraftAuthoringConflictError('Local edits require an explicit sync decision');
    const prepared = await prepareFromDraft(tx, draft, input);
    const { preparation } = prepared;
    if (preparation.preparationDigest !== input.preparationDigest)
      throw new DraftAuthoringConflictError(
        'Reconciliation preparation changed; prepare a new preview before deciding'
      );
    const resettingContent = input.action === 'reset_content';
    const sameHead = preparation.baseHead === preparation.currentRefHead;
    if (resettingContent && !sameHead)
      throw new DraftAuthoringConflictError('Sync the branch before resetting Draft Content');
    if (sameHead && (!resettingContent || current.ledger.actions.length === 0))
      return {
        workspace: null,
        value: { kind: 'no_change' as const, preparationDigest: input.preparationDigest },
      };
    if (input.action === 'adopt' && preparation.conflicts.length > 0)
      throw new WorkspaceReconciliationConflictError(preparation);
    if (input.action === 'resolve' && preparation.conflicts.length === 0)
      throw new DraftAuthoringConflictError(
        'This preparation has no conflicts; adopt it without conflict resolutions'
      );

    const resolved =
      input.action === 'resolve'
        ? resolvePreparation(prepared, input.resolutions ?? [])
        : { document: preparation.merged, schema: preparation.schemaMerged };
    if (input.action === 'adopt' || input.action === 'resolve')
      await validateResolvedDocument(
        tx,
        input.projectId,
        input.workspaceId,
        workspace,
        resolved.document,
        resolved.schema
      );

    const decidedAt = new Date().toISOString();
    const audit = {
      ...(input.localChanges ? { localChanges: input.localChanges } : {}),
      requestId: input.requestId,
      facts,
      reconciledAt: decidedAt,
      actor: input.actor,
      workspaceRevision: draft.revision,
      basis: workspace.authoringBasis,
      ledger: workspace.authoringLedger,
      schemaBindings: workspace.schemaBindings,
      workspaceSchemaBase: workspace.workspaceSchemaBase,
      nextRefHead: preparation.currentRefHead,
      preparationDigest: preparation.preparationDigest,
      outcome: input.action,
      conflictIds: preparation.conflicts.map((conflict) => conflict.id),
      ...(input.action === 'resolve'
        ? { resolutions: structuredClone(input.resolutions ?? []) }
        : {}),
    };
    if (input.action === 'cancel') {
      return {
        workspace: {
          ...workspace,
          authoringReconciliations: [...history, audit],
        },
        value: { kind: 'cancelled' as const, preparationDigest: input.preparationDigest },
      };
    }

    if (resettingContent) {
      return {
        workspace: {
          ...workspace,
          authoringLedger: createDraftActionLedger(current.ledger.base),
          authoringBasis: {
            ...current.basis,
            initialization: { requestId: input.requestId, facts },
          },
          authoringReconciliations: [...history, audit],
        },
        value: { kind: 'discarded' as const, preparationDigest: input.preparationDigest },
      };
    }

    const nextDocument = input.action === 'discard' ? preparation.theirs : resolved.document;
    const nextSchema = input.action === 'discard' ? preparation.schemaTheirs : resolved.schema;
    let ledger = createDraftActionLedger(preparation.theirs);
    if (!isDeepStrictEqual(nextDocument, preparation.theirs)) {
      const actionId = `reconcile:${input.requestId}`;
      const carried = carryForwardEdits({
        base: ledger.base,
        current: nextDocument,
        previous: current.ledger,
        moves: [
          ...(await movesOfActions(tx, input, current.ledger.actions)),
          ...operationMoves(input.localChanges?.operations ?? []),
        ],
        actionId,
        actor: input.actor,
        publishedAt: decidedAt,
        reason:
          'Carry forward Workspace edits after explicit branch synchronization; original actions remain in the reconciliation archive',
      });
      ledger = carried.ledger;
      const { projectId, workspaceId } = input;
      await insertDraftMoves(tx, { projectId, workspaceId, actionId }, carried.moves);
    }
    if (!isDeepStrictEqual(buildAuthoringEffect(ledger).result.value, nextDocument))
      throw new TypeError('Reconciled authoring replay mismatch');
    const nextBasis: WorkspaceAuthoringBasis = {
      ...current.basis,
      refHead: preparation.currentRefHead,
      baseDigest: describeTransitionObject(createYOpsState(preparation.theirs)).digest,
      initialization: { requestId: input.requestId, facts },
    };
    return {
      workspace: {
        ...withoutFinishedSchemaEdit(workspace, nextSchema.schemaHash),
        authoringLedger: ledger,
        authoringBasis: nextBasis,
        baseCommitHash: preparation.currentRefHead,
        schemaBindings: structuredClone(nextSchema.bindings),
        workspaceSchemaBase: {
          refHead: preparation.currentRefHead,
          snapshot: structuredClone(preparation.schemaTheirs),
        },
        authoringReconciliations: [...history, audit],
      },
      value: {
        kind:
          input.action === 'discard'
            ? ('discarded' as const)
            : input.action === 'resolve'
              ? ('resolved' as const)
              : ('reconciled' as const),
        preparationDigest: input.preparationDigest,
      },
    };
  });
}

/** A draft and its branch are merged with the same rule as a pull request. */
export function reconcileDocuments(
  base: DraftDocument,
  local: DraftDocument,
  remote: DraftDocument,
  itemField?: (pointer: string) => string | undefined,
  answers?: Record<string, { value?: DraftDocument }>
) {
  const { value, conflicts } = mergeDocuments(base, local, remote, answers, itemField);
  return { current: (value ?? {}) as DraftDocument, conflicts };
}

export async function reconcileWorkspaceAuthoring(
  db: AnyDB,
  input: {
    projectId: string;
    workspaceId: string;
    requestId: string;
    actor: DraftActionActor;
    expectedWorkspaceRevision: number;
    expectedRefHead: string | null;
    onlyIfClean?: boolean;
  }
) {
  const initial = await findWorkspaceDraft(db, input.projectId, input.workspaceId);
  if (!initial?.workspace_state) throw new NotFoundError(input.workspaceId);
  const { basis } = workspaceAuthoringState(initial.workspace_state);
  const facts = canonicalizeProtocolValue(JSON.parse(JSON.stringify(input)));
  return transactWorkspaceReconciliation<{
    kind: 'reused' | 'no_change' | 'pending' | 'reconciled';
  }>(db, { ...input, refName: basis.refName }, async (tx, draft) => {
    const workspace = draft.workspace_state!;
    const current = workspaceAuthoringState(workspace);
    const history = (workspace.authoringReconciliations ?? []) as Array<Record<string, unknown>>;
    const receipt = history.find((entry) => entry.requestId === input.requestId);
    if (receipt) {
      if (receipt.facts !== facts)
        throw new DraftAuthoringConflictError(
          'Reconciliation request was reused with different facts'
        );
      return { workspace: null, value: { kind: 'reused' as const } };
    }
    if (draft.revision !== input.expectedWorkspaceRevision)
      throw new ConflictError(draft.id, input.expectedWorkspaceRevision);
    if (draft.target_branch !== basis.refName || current.basis.refName !== basis.refName)
      throw new DraftAuthoringConflictError('Target ref changed');
    const local = currentComposition(current.ledger);
    if (
      input.onlyIfClean &&
      (!isDeepStrictEqual(local, current.ledger.base) ||
        hasWaitingSchemaEdit(workspace) ||
        workspace.schemaPending)
    )
      return { workspace: null, value: { kind: 'pending' as const } };
    const { preparation } = await prepareFromDraft(tx, draft, input);
    if (preparation.baseHead === preparation.currentRefHead)
      return { workspace: null, value: { kind: 'no_change' as const } };
    if (preparation.conflicts.length)
      throw new DraftAuthoringConflictError(
        `Cannot sync overlapping changes at ${preparation.conflicts.map((conflict) => conflict.path).join(', ')}. Your Workspace edits are unchanged.`
      );
    await validateResolvedDocument(
      tx,
      input.projectId,
      input.workspaceId,
      workspace,
      preparation.merged,
      preparation.schemaMerged
    );
    const reconciledAt = new Date().toISOString();
    let ledger = createDraftActionLedger(preparation.theirs);
    if (!isDeepStrictEqual(preparation.merged, preparation.theirs)) {
      const actionId = `reconcile:${input.requestId}`;
      const carried = carryForwardEdits({
        base: ledger.base,
        current: preparation.merged,
        previous: current.ledger,
        moves: await movesOfActions(tx, input, current.ledger.actions),
        actionId,
        actor: input.actor,
        publishedAt: reconciledAt,
        reason:
          'Carry forward Workspace edits after branch synchronization; original actions are retained in the reconciliation archive',
      });
      ledger = carried.ledger;
      const { projectId, workspaceId } = input;
      await insertDraftMoves(tx, { projectId, workspaceId, actionId }, carried.moves);
    }
    // Rebuild and verify the full Effect on the new Base before any write.
    if (!isDeepStrictEqual(buildAuthoringEffect(ledger).result.value, preparation.merged))
      throw new TypeError('Reconciled authoring replay mismatch');
    const nextBasis: WorkspaceAuthoringBasis = {
      ...current.basis,
      refHead: preparation.currentRefHead,
      baseDigest: describeTransitionObject(createYOpsState(preparation.theirs)).digest,
      initialization: { requestId: input.requestId, facts },
    };
    return {
      workspace: {
        ...withoutFinishedSchemaEdit(workspace, preparation.schemaMerged.schemaHash),
        authoringLedger: ledger,
        authoringBasis: nextBasis,
        baseCommitHash: preparation.currentRefHead,
        schemaBindings: structuredClone(preparation.schemaMerged.bindings),
        workspaceSchemaBase: {
          refHead: preparation.currentRefHead,
          snapshot: structuredClone(preparation.schemaTheirs),
        },
        authoringReconciliations: [
          ...history,
          {
            requestId: input.requestId,
            facts,
            reconciledAt,
            actor: input.actor,
            workspaceRevision: draft.revision,
            basis: workspace.authoringBasis,
            ledger: workspace.authoringLedger,
            schemaBindings: workspace.schemaBindings,
            workspaceSchemaBase: workspace.workspaceSchemaBase,
            nextRefHead: preparation.currentRefHead,
          },
        ],
      },
      value: { kind: 'reconciled' as const },
    };
  });
}

/** Called inside each Commit transaction after advancing its target ref. Dirty Drafts remain explicit. */
export async function synchronizeCleanBranchWorkspaces(
  db: AnyDB,
  input: {
    projectId: string;
    refName: string;
    refHead: string;
    actor: DraftActionActor;
    excludeWorkspaceId?: string;
  }
) {
  const workspaces = await listOpenWorkspaceDrafts(db, input.projectId, input.refName);
  for (const draft of workspaces) {
    if (draft.workspace_id === input.excludeWorkspaceId || !draft.workspace_state) continue;
    if (!draft.workspace_state.authoringLedger) {
      await synchronizeUninitializedWorkspace(db, {
        projectId: input.projectId,
        refName: input.refName,
        refHead: input.refHead,
        actor: input.actor,
        workspaceId: draft.workspace_id!,
        requestId: `ref-sync:${input.refHead}`,
        expectedWorkspaceRevision: draft.revision,
      });
      continue;
    }
    await reconcileWorkspaceAuthoring(db, {
      projectId: input.projectId,
      workspaceId: draft.workspace_id!,
      actor: input.actor,
      requestId: `ref-sync:${input.refHead}`,
      expectedWorkspaceRevision: draft.revision,
      expectedRefHead: input.refHead,
      onlyIfClean: true,
    });
  }
}
