import {
  type DraftActionLedger,
  type DraftActionRecord,
  type DraftDocument,
  parseDraftActionLedger,
  replayRevisionWindow,
} from '@t3x-dev/application';
import {
  applyNativeYOps,
  createRepositorySemanticState,
  type NativeYOp,
  type NativeYValue,
  REPOSITORY_SEMANTIC_CONTENT_DOMAIN,
  repositorySemanticYSchemaTree,
} from '@t3x-dev/core';
import { type AnyDB, findMaterialsByIds, listChangeSources } from '@t3x-dev/storage';
import { canonicalizeProtocolValue, type ProtocolValue } from '@t3x-dev/transition';
import type { ProvenanceIndex, ProvenanceRef } from '@t3x-dev/yschema';
import { isMachineIngestedMaterial } from './source-attachments';
import { schemaRootKeyFromBinding } from './yschema-registry';

function leafPaths(value: ProtocolValue, prefix = ''): string[] {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    return prefix ? [prefix] : [];
  return Object.entries(value).flatMap(([key, child]) =>
    leafPaths(child, prefix ? `${prefix}/${key}` : key)
  );
}

type Leaves = Map<string, string>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Schema-relative values of a Draft document, comparable across revisions. */
function documentLeaves(document: DraftDocument, rootKey: string): Leaves {
  const leaves: Leaves = new Map();
  if (!isRecord(document)) return leaves;
  let root: unknown;
  if (document.domain === REPOSITORY_SEMANTIC_CONTENT_DOMAIN) {
    const { content } = document;
    // The envelope exists before its root tree does during a first edit.
    if (!isRecord(content) || !Array.isArray(content.trees)) return leaves;
    if (!content.trees.some((entry) => isRecord(entry) && entry.key === rootKey)) return leaves;
    root = repositorySemanticYSchemaTree(createRepositorySemanticState(content as never), rootKey);
  } else root = Object.hasOwn(document, rootKey) ? document[rootKey] : undefined;
  if (!isRecord(root)) return leaves;
  for (const path of leafPaths(root as ProtocolValue)) {
    let value: unknown = root;
    for (const key of path.split('/')) value = (value as Record<string, unknown>)[key];
    leaves.set(path, canonicalizeProtocolValue(value as ProtocolValue));
  }
  return leaves;
}

/**
 * A person's own chat message is the source of an edit they asked for and applied. Publication
 * already bound that exact user turn to this project, so only the ledger is trusted here.
 * Unrequested recommendations and edits applied by an agent stay unsupported.
 */
function generatedEvidence(action: DraftActionRecord, operation?: number): ProvenanceRef | null {
  const generation = action.generation?.preparation;
  if (action.channel !== 'assistant' || !generation || action.actor.delegator?.kind !== 'human')
    return null;
  const bindings = generation.bindings.filter(
    (binding) => operation === undefined || binding.operationIndexes.includes(operation)
  );
  if (!bindings.length || bindings.some((binding) => binding.origin === 'recommended')) return null;
  const turn = generation.context.sources
    .map(({ uri }) => uri.match(/\/conversations\/[^/]+\/turns\/([^/]+)$/)?.[1])
    .find((hash) => hash !== undefined);
  if (!turn) return null;
  const turnHash = decodeURIComponent(turn);
  return bindings.every((binding) => binding.origin === 'source_backed')
    ? { origin: 'user_evidence', turnHash }
    : { origin: 'ai_paraphrase_approved', approved: true, turnHash };
}

/** The words that write a value given with them. Others only move or remove what exists. */
const WRITES = ['set', 'add', 'populate', 'append'];

/** A value that a person typed in T3X is their own decision, so they are its source. */
const FROM_PERSON: ProvenanceRef = { origin: 'user_evidence', approved: true };

/** The last action to change a value decides its evidence, so later edits never inherit it. */
function ledgerEvidence(
  ledger: DraftActionLedger,
  rootKey: string,
  verified: ReadonlyMap<string, ProvenanceRef>
) {
  const owners = new Map<string, ProvenanceRef | null>();
  /** Who gave each value that a path has held, so undoing an edit cannot change its source. */
  const held = new Map<string, ProvenanceRef | null | undefined>();
  const heldKey = (path: string, value: string) => JSON.stringify([path, value]);
  const recordTyped = (before: Leaves, after: Leaves, wrote: boolean) => {
    const evidence = new Map<string, ProvenanceRef | null | undefined>();
    for (const [path, value] of after) {
      if (before.get(path) === value) continue;
      const earlier = heldKey(path, value);
      if (held.has(earlier)) evidence.set(path, held.get(earlier));
      else if (wrote) evidence.set(path, FROM_PERSON);
      else {
        // A moved value keeps its source only when every place it can come from has one.
        const sources = [...before].filter((entry) => entry[1] === value);
        const refs = sources.map(([source]) => owners.get(source));
        evidence.set(path, refs.length && refs.every(Boolean) ? refs[0] : null);
      }
    }
    for (const path of before.keys()) if (!after.has(path)) owners.delete(path);
    for (const [path, ref] of evidence)
      if (ref === undefined) owners.delete(path);
      else owners.set(path, ref);
  };
  const record = (before: Leaves, after: Leaves, ref: ProvenanceRef | null) => {
    for (const path of new Set([...before.keys(), ...after.keys()]))
      if (before.get(path) !== after.get(path)) owners.set(path, ref);
  };
  const revisions = replayRevisionWindow(ledger, 0);
  let before = documentLeaves(revisions.get(0)!, rootKey);
  for (const action of ledger.actions) {
    for (const [path, value] of before) held.set(heldKey(path, value), owners.get(path));
    const after = documentLeaves(revisions.get(action.afterRevision)!, rootKey);
    const origins = new Set(
      action.generation?.preparation.bindings.map((binding) => binding.origin)
    );
    const typed =
      action.channel === 'manual' && action.actor.kind === 'human' && !action.generation;
    if (typed || origins.size > 1) {
      // One save can mix typed and moved values, and one reply requested and recommended ones.
      let document = revisions.get(action.beforeRevision) as NativeYValue;
      let current = before;
      for (const [index, operation] of action.operations.entries()) {
        const applied = applyNativeYOps(document, [operation as NativeYOp]);
        if (!applied.ok) throw new TypeError('Draft action could not be replayed for evidence');
        document = applied.doc;
        const next = documentLeaves(document as DraftDocument, rootKey);
        if (typed)
          recordTyped(
            current,
            next,
            WRITES.some((word) => Object.hasOwn(operation as object, word))
          );
        else record(current, next, generatedEvidence(action, index));
        current = next;
      }
    } else record(before, after, verified.get(action.actionId) ?? generatedEvidence(action));
    before = after;
  }
  return owners;
}

function draftEvidence(
  workspace: Record<string, unknown>,
  tree: ProtocolValue,
  committedHead: string | null,
  ledger: DraftActionLedger,
  verified: ReadonlyMap<string, ProvenanceRef>
): ProvenanceIndex {
  const rootKey = schemaRootKeyFromBinding(
    Array.isArray(workspace.schemaBindings) ? workspace.schemaBindings[0] : undefined
  );
  let owners: ReturnType<typeof ledgerEvidence>;
  let committed: Leaves;
  try {
    owners = ledgerEvidence(ledger, rootKey, verified);
    committed = committedHead ? documentLeaves(ledger.base, rootKey) : new Map();
  } catch {
    // An unreadable intermediate Draft cannot prove who supplied a value. Require evidence.
    return {};
  }
  const provenance: ProvenanceIndex = {};
  for (const path of leafPaths(tree)) {
    let value: unknown = tree;
    for (const key of path.split('/')) value = (value as Record<string, unknown>)[key];
    const owner = owners.get(path);
    if (owner) provenance[path] = [owner];
    else if (
      committed.has(path) &&
      committed.get(path) === canonicalizeProtocolValue(value as ProtocolValue)
    )
      provenance[path] = [{ origin: 'user_evidence', sourceId: `commit:${committedHead}` }];
  }
  return provenance;
}

/** Sources that an AI tool reported and a person then checked. Reporting one proves nothing. */
async function verifiedSources(
  db: AnyDB,
  projectId: string,
  workspaceId: string | undefined,
  ledger: DraftActionLedger
): Promise<Map<string, ProvenanceRef>> {
  const actionIds = ledger.actions
    .filter((action) => action.channel === 'mcp')
    .map((action) => action.actionId);
  if (!actionIds.length || !workspaceId) return new Map();
  const reported = await listChangeSources(db, { projectId, workspaceId }, actionIds);
  return new Map(
    [...reported].flatMap(([actionId, { quote, confirmation }]) =>
      confirmation
        ? [[actionId, { origin: 'user_evidence', approved: true, quote } as const] as const]
        : []
    )
  );
}

/**
 * Shared Review/preparation resolver. Client-provided provenance never grants evidence authority.
 * `workspaceId` finds the sources people verified; content without a Draft has none.
 * `committedHead` accepts values this Draft leaves as already decided in that commit. Pass it only
 * while the Schema is unchanged, since a new Schema can require evidence nobody has reviewed.
 */
export async function workspaceProvenance(
  db: AnyDB,
  projectId: string,
  workspace: Record<string, unknown>,
  tree: ProtocolValue,
  options: { workspaceId: string | undefined; committedHead?: string | null }
): Promise<ProvenanceIndex> {
  const attached = await attachedEvidence(db, projectId, workspace, tree);
  if (!workspace.authoringLedger) return attached;
  const ledger = parseDraftActionLedger(workspace.authoringLedger);
  const drafted = draftEvidence(
    workspace,
    tree,
    options.committedHead ?? null,
    ledger,
    await verifiedSources(db, projectId, options.workspaceId, ledger)
  );
  const provenance = { ...attached };
  for (const [path, refs] of Object.entries(drafted))
    provenance[path] = [...(provenance[path] ?? []), ...refs];
  return provenance;
}

const valueAt = (tree: ProtocolValue, path: string) => {
  let value: unknown = tree;
  for (const key of path.split('/')) {
    if (!isRecord(value) || !Object.hasOwn(value, key)) return undefined;
    value = value[key];
  }
  return canonicalizeProtocolValue(value as ProtocolValue);
};

/**
 * Evidence for the result of a merge: the sources of both commits, and the values that either
 * commit already decided. As in a Draft, pass a commit only when its Schema is the merged one,
 * since a new Schema can require evidence nobody has reviewed.
 */
export async function mergeProvenance(
  db: AnyDB,
  projectId: string,
  sourceBundle: unknown[],
  tree: ProtocolValue,
  commits: { digest: string; tree: ProtocolValue }[]
): Promise<ProvenanceIndex> {
  const provenance = { ...(await attachedEvidence(db, projectId, { sourceBundle }, tree)) };
  for (const path of leafPaths(tree)) {
    const value = valueAt(tree, path);
    for (const commit of commits)
      if (valueAt(commit.tree, path) === value)
        provenance[path] = [
          ...(provenance[path] ?? []),
          { origin: 'user_evidence', sourceId: `commit:${commit.digest}` },
        ];
  }
  return provenance;
}

async function attachedEvidence(
  db: AnyDB,
  projectId: string,
  workspace: Record<string, unknown>,
  tree: ProtocolValue
): Promise<ProvenanceIndex> {
  const requested = (Array.isArray(workspace.sourceBundle) ? workspace.sourceBundle : []).flatMap(
    (source) => {
      if (!source || typeof source !== 'object' || Array.isArray(source)) return [];
      const entry = source as Record<string, unknown>;
      return typeof entry.materialId === 'string' && entry.materialId.trim()
        ? [{ materialId: entry.materialId.trim(), hash: entry.contentHash }]
        : [];
    }
  );
  if (!requested.length) return {};
  const materials = await findMaterialsByIds(db, [
    ...new Set(requested.map((source) => source.materialId)),
  ]);
  const refs = requested.flatMap((source) => {
    const material = materials.find((item) => item.id === source.materialId);
    if (
      material?.project_id !== projectId ||
      isMachineIngestedMaterial(material) ||
      (typeof source.hash === 'string' && source.hash !== material.content_hash)
    )
      return [];
    return [
      {
        origin: 'user_evidence' as const,
        sourceId: `material:${material.id}@${material.content_hash}`,
      },
    ];
  });
  const unique = [...new Map(refs.map((ref) => [ref.sourceId, ref])).values()].sort((a, b) =>
    a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : 0
  );
  if (!unique.length) return {};
  return Object.fromEntries(
    leafPaths(tree).map((path) => [path, unique.map((ref) => ({ ...ref }))])
  );
}
