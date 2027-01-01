import {
  applyNativeYOps,
  canonicalNativeYValue,
  type NativeYOp,
  NativeYOpSchema,
  type NativeYValue,
  type ProposalGenerationDraftV1,
  parseNativeYOpsPath,
  REPOSITORY_SEMANTIC_CONTENT_DOMAIN,
  REPOSITORY_SEMANTIC_CONTENT_VERSION,
} from '@t3x-dev/core';
import { isItemKey, type YSchema } from '@t3x-dev/yschema';
import {
  generatedSemanticEnvelopeIssue,
  newSemanticLayoutIssues,
  type SemanticSchemaLayout,
} from './semantic-schema-layout';
import { NO_SCHEMA_NAME } from './workspace-starter-schema';

type Change = ProposalGenerationDraftV1['changes'][number];
type Scope = string[];
type Trial =
  | { ok: true; doc: NativeYValue; operations: NativeYOp[] }
  | { ok: false; message: string; issues: { path: PropertyKey[]; message: string }[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function trialOperations(
  before: NativeYValue,
  raw: Change['operations'],
  schema: YSchema,
  rootKey: string,
  checkLayout = true,
  requireEnvelope = false
): Trial {
  const parsed = NativeYOpSchema.array().safeParse(raw);
  const operations = parsed.success ? (parsed.data as NativeYOp[]) : null;
  const result = operations ? applyNativeYOps(before, operations) : null;
  if (!parsed.success || !operations || !result?.ok) {
    return {
      ok: false,
      message: 'Generated operations cannot be applied to the current Draft',
      issues: parsed.success
        ? [
            {
              path: ['changes', 'operations'],
              message: result?.error?.message ?? 'Invalid operation',
            },
          ]
        : parsed.error.issues,
    };
  }
  const envelopeIssue = requireEnvelope ? generatedSemanticEnvelopeIssue(result.doc) : undefined;
  const layoutIssues = envelopeIssue
    ? [envelopeIssue]
    : checkLayout && schema.name !== NO_SCHEMA_NAME
      ? newSemanticLayoutIssues(before, result.doc, schema, rootKey)
      : [];
  if (layoutIssues.length)
    return {
      ok: false,
      message: 'Generated operations place content outside the schema layout',
      issues: layoutIssues.map((issue) => ({
        path: ['changes', 'operations'],
        message: `${issue.code} at ${issue.path}: ${issue.message} Fix the operations so the result follows schemaLayout.`,
      })),
    };
  return { ok: true, doc: result.doc, operations };
}

function itemKey(append: Record<string, unknown>): string | undefined {
  // A malformed append can still name its intended item, e.g. key beside value.
  const key = isRecord(append.value) ? append.value.key : append.key;
  return isItemKey(key) ? key : undefined;
}

/** Single-target edits. A move or rename can write another path, too. */
function fieldEditPayload(operation: unknown) {
  if (!isRecord(operation) || Object.keys(operation).length !== 1) return;
  const payload =
    operation.set ?? operation.append ?? operation.define ?? operation.unset ?? operation.drop;
  if (!isRecord(payload) || typeof payload.path !== 'string' || !payload.path) return;
  return { path: payload.path, append: operation.append ? payload : undefined };
}

/** Check the compiled writes, including values carried inside a new tree.
 * Only an empty semantic Draft may need the envelope and missing parents.
 * Walk backwards so an empty container must lead to a real scoped write. */
export function outOfScopeOperation(
  operations: readonly unknown[],
  onlyPaths: readonly string[],
  initialLayout?: SemanticSchemaLayout
) {
  const allowed = new Set(onlyPaths);
  // Setting a whole listed slot is in scope, so changing one value inside it is too.
  const slots = onlyPaths.filter((path) => /\/slots\/./.test(path)).map((path) => `${path}/`);
  const writes = new Set<string>();
  const setup = new Set<string>();
  const parents = new Set<string>();
  function inScope(path: string) {
    if (!allowed.has(path) && !slots.some((slot) => path.startsWith(slot))) return false;
    writes.add(path);
    return true;
  }
  function initialTree(parent: string, value: unknown): boolean {
    if (
      !isRecord(value) ||
      typeof value.key !== 'string' ||
      value.key.includes('/') ||
      !isRecord(value.slots) ||
      !Array.isArray(value.children) ||
      Object.keys(value).length !== 3
    )
      return false;
    const path = parent + '/[key=' + value.key + ']';
    const node = initialLayout?.nodes.find((entry) => entry.path === path);
    if (parents.has(path) || (!node && path !== initialLayout?.rootPath)) return false;
    parents.add(path);
    if (
      !Object.keys(value.slots).every(
        (key) => !key.includes('/') && inScope(path + '/slots/' + key)
      )
    )
      return false;
    const children = path + '/children';
    if (
      value.children.length &&
      !(node?.repeated && inScope(children)) &&
      !value.children.every((child) => initialTree(children, child))
    )
      return false;
    return [...writes].some((write) => write.startsWith(path + '/'));
  }
  function initialWrite(operation: unknown) {
    if (!initialLayout || !isRecord(operation)) return false;
    if (isRecord(operation.append) && typeof operation.append.path === 'string')
      return initialTree(operation.append.path, operation.append.value);
    if (!isRecord(operation.set)) return false;
    const { path, value } = operation.set;
    if (typeof path !== 'string' || setup.has(path)) return false;
    setup.add(path);
    if (path === 'domain') return value === REPOSITORY_SEMANTIC_CONTENT_DOMAIN;
    if (path === 'version') return value === REPOSITORY_SEMANTIC_CONTENT_VERSION;
    return (
      path === 'content' &&
      isRecord(value) &&
      Object.keys(value).length === 2 &&
      Array.isArray(value.relations) &&
      !value.relations.length &&
      Array.isArray(value.trees) &&
      value.trees.every((tree) => initialTree('content/trees', tree))
    );
  }
  /** A move or rename writes two places. Both must be in scope. */
  function relocation(operation: unknown) {
    if (!isRecord(operation) || Object.keys(operation).length !== 1) return;
    const { move, rename } = operation;
    if (isRecord(move)) return [move.from, move.to];
    if (!isRecord(rename) || typeof rename.path !== 'string' || typeof rename.to !== 'string')
      return;
    const parent = rename.path.slice(0, rename.path.lastIndexOf('/') + 1);
    // A quoted name can hold a slash, which would cut the parent short.
    if (/["/]/.test(rename.to) || rename.path.endsWith('"')) return;
    return [rename.path, parent + rename.to];
  }
  for (let index = operations.length - 1; index >= 0; index--) {
    const op = operations[index];
    const places = relocation(op);
    if (places) {
      if (places.every((path) => typeof path === 'string' && inScope(path))) continue;
      return index;
    }
    const edit = fieldEditPayload(op);
    if (!edit || (!inScope(edit.path) && !initialWrite(op))) return index;
  }
  return writes.size ? -1 : 0;
}

/** Partial publication uses stable mapping keys and keyed tree nodes only. */
function editScope(operation: unknown): Scope | undefined {
  const edit = fieldEditPayload(operation);
  if (!edit) return;
  const segments = parseNativeYOpsPath(edit.path);
  const tail = segments.at(-1);
  if (
    !segments.length ||
    (tail?.type === 'key' && tail.value === 'key') ||
    segments.some(
      (segment) => segment.type === 'index' || (segment.type === 'match' && segment.key !== 'key')
    )
  )
    return;
  const scope = segments.map((segment) => JSON.stringify(segment));
  if (edit.append) {
    const key = itemKey(edit.append);
    if (key) scope.push(JSON.stringify({ type: 'match', key: 'key', value: key }));
    // A rejected append with an undecodable value cannot modify an existing keyed item.
    else if (!Object.hasOwn(edit.append, 'value')) scope.push('invalid append value');
  }
  return scope;
}

function overlaps(left: Scope, right: Scope): boolean {
  return left.slice(0, Math.min(left.length, right.length)).every((part, i) => part === right[i]);
}

function repeatedItemAppend(
  operation: unknown,
  collections: ReadonlySet<string>,
  layout: SemanticSchemaLayout
): boolean {
  if (!isRecord(operation) || !isRecord(operation.append)) return false;
  const append = operation.append;
  if (
    typeof append.path !== 'string' ||
    !itemKey(append) ||
    (isRecord(append.value) && Array.isArray(append.value.children) && append.value.children.length)
  )
    return false;
  // A bad collection path can still be isolated from valid siblings. Root and
  // schema-node creation live outside this leaf suffix.
  return (
    collections.has(append.path) ||
    (append.path.startsWith(`${layout.rootPath}/children/`) &&
      append.path.endsWith('/children') &&
      !layout.nodes.some((node) => node.path === `${append.path}/[key=${itemKey(append)}]`))
  );
}

function recoverChanges(
  draft: ProposalGenerationDraftV1,
  before: NativeYValue,
  schema: YSchema,
  layout: SemanticSchemaLayout,
  fullTrialOK: boolean,
  rejected: ReadonlyMap<string, string>
): ProposalGenerationDraftV1 | undefined {
  const collections = new Set(
    layout.nodes.filter((node) => node.repeated).map((node) => `${node.path}/children`)
  );
  const first = draft.changes[0]!;
  const startsEmpty = isRecord(before) && Object.keys(before).length === 0;
  const isItem = (operation: unknown) => repeatedItemAppend(operation, collections, layout);
  const isRejectedItem = (operation: unknown) =>
    isRecord(operation) &&
    isRecord(operation.append) &&
    typeof operation.append.path === 'string' &&
    collections.has(operation.append.path) &&
    !Object.hasOwn(operation.append, 'value');
  const firstItem = first.operations.findIndex(isItem);
  const splitAppends =
    !fullTrialOK &&
    !rejected.size &&
    draft.changes.length === 1 &&
    !first.challenges.length &&
    firstItem >= 0 &&
    first.operations.length - firstItem > 1 &&
    first.operations.slice(firstItem).every(isItem) &&
    (firstItem === 0 || startsEmpty);
  const hasSetupGroup =
    !fullTrialOK &&
    !rejected.has(first.id) &&
    !splitAppends &&
    startsEmpty &&
    draft.changes.length > 1 &&
    firstItem === -1 &&
    draft.changes
      .slice(1)
      .every((change) =>
        change.operations.every(
          (operation) => isItem(operation) || (rejected.has(change.id) && isRejectedItem(operation))
        )
      );
  const setup = splitAppends
    ? first.operations.slice(0, firstItem)
    : hasSetupGroup
      ? first.operations
      : [];
  const changes = splitAppends
    ? first.operations.slice(firstItem).map((operation, index) => ({
        ...first,
        id: `${first.id} operation ${firstItem + index + 1}`,
        operations: [operation],
      }))
    : hasSetupGroup
      ? draft.changes.slice(1)
      : draft.changes;
  if (changes.length < 2) return;

  const trialSetup = setup.length ? trialOperations(before, setup, schema, layout.rootKey) : null;
  if (trialSetup && !trialSetup.ok) return;
  let working = trialSetup?.doc ?? before;
  const skipped = new Map<number, string>();
  const failed = new Set<number>();
  for (const [index, change] of changes.entries()) {
    const rejection = rejected.get(change.id);
    if (rejection) {
      skipped.set(index, rejection);
      failed.add(index);
      continue;
    }
    const trial = trialOperations(working, change.operations, schema, layout.rootKey, !fullTrialOK);
    if (!trial.ok) {
      skipped.set(index, trial.issues[0]?.message ?? trial.message);
      failed.add(index);
    } else if (canonicalNativeYValue(trial.doc) === canonicalNativeYValue(working)) {
      skipped.set(index, 'The operations did not change the Draft');
    } else {
      working = trial.doc;
    }
  }
  if (!skipped.size) return;

  // Keep connected changes together, including a node creation and edits to that node.
  const scopes = changes.map((change) => change.operations.map(editScope));
  if (
    failed.size &&
    (scopes.some((group) => group.some((scope) => scope === undefined)) ||
      setup.some((operation) => editScope(operation) === undefined))
  )
    return;
  for (const failedIndex of failed) {
    for (const [index, group] of scopes.entries()) {
      if (
        !failed.has(index) &&
        group.some((scope) => scopes[failedIndex]!.some((dep) => overlaps(scope!, dep!)))
      ) {
        failed.add(index);
        skipped.set(index, 'Depends on another skipped change at the same path');
      }
    }
  }
  const retained = changes.filter((_, index) => !skipped.has(index));
  if (!retained.length) return;
  const survivingChanges = splitAppends
    ? [
        {
          ...first,
          reason: 'Apply the valid independent items from the requested batch.',
          operations: [...setup, ...retained.flatMap((change) => change.operations)],
        },
      ]
    : hasSetupGroup
      ? [first, ...retained]
      : retained;
  const diagnostics = [...skipped].map(([index, reason]) =>
    `Skipped ${changes[index]!.id}: ${reason}`.slice(0, 4096)
  );
  return {
    ...draft,
    rationale: { mode: 'unspecified' },
    changes: survivingChanges,
    warnings: [...diagnostics, ...draft.warnings].slice(0, 256),
  };
}

export function trialWorkspaceProposal(
  draft: ProposalGenerationDraftV1,
  before: NativeYValue,
  schema: YSchema,
  layout: SemanticSchemaLayout,
  rejected: ReadonlyMap<string, string>,
  requireEnvelope: boolean
):
  | (Trial & { draft: ProposalGenerationDraftV1 })
  | { ok: true; noChange: true; draft: ProposalGenerationDraftV1; operations: [] } {
  const trial: Trial = rejected.size
    ? {
        ok: false,
        message: 'Generated change groups failed validation',
        issues: draft.changes.flatMap((change, index) => {
          const reason = rejected.get(change.id);
          return reason ? [{ path: ['changes', index], message: `${change.id}: ${reason}` }] : [];
        }),
      }
    : trialOperations(
        before,
        draft.changes.flatMap((change) => change.operations),
        schema,
        layout.rootKey,
        true,
        requireEnvelope && draft.changes.length > 0
      );
  if (trial.ok && canonicalNativeYValue(trial.doc) === canonicalNativeYValue(before))
    return { ok: true, noChange: true, draft, operations: [] };
  if (draft.changes.length) {
    const partial = recoverChanges(draft, before, schema, layout, trial.ok, rejected);
    if (partial) {
      const replay = trialOperations(
        before,
        partial.changes.flatMap((change) => change.operations),
        schema,
        layout.rootKey,
        true,
        requireEnvelope
      );
      if (
        replay.ok &&
        canonicalNativeYValue(replay.doc) !== canonicalNativeYValue(before) &&
        (!trial.ok || canonicalNativeYValue(trial.doc) === canonicalNativeYValue(replay.doc))
      )
        return { ...replay, draft: partial };
    }
  }
  return { ...trial, draft };
}
