import { currentComposition } from '@t3x-dev/application';
import { createYOpsState } from '@t3x-dev/core';
import {
  branches,
  createMaterial,
  findWorkspaceDraft,
  getTransitionRefHead,
  insertBranch,
  insertProject,
  saveWorkspaceSchemaPreparation,
  transactWorkspaceAuthoring,
  transactWorkspaceReconciliation,
  upsertWorkspaceDraft,
} from '@t3x-dev/storage';
import { t3xPrdP0Fixtures } from '@t3x-dev/yschema';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commitRepositoryYOpsState } from '../lib/repository-state-transition';
import {
  ensureWorkspaceAuthoringSchema,
  initializeWorkspaceAuthoring,
  publishWorkspaceAuthoringAction,
  readWorkspaceAuthoring,
  workspaceAuthoringState,
} from '../lib/workspace-authoring';
import {
  decideWorkspaceReconciliation,
  prepareWorkspaceReconciliation,
  reconcileDocuments,
  reconcileWorkspaceAuthoring,
  reconcileWorkspaceSchemas,
  synchronizeCleanBranchWorkspaces,
  WorkspaceReconciliationConflictError,
  WorkspaceReconciliationValidationError,
} from '../lib/workspace-reconciliation';
import { setupTestDB } from './setup';

describe('Workspace branch reconciliation', () => {
  let setup: Awaited<ReturnType<typeof setupTestDB>>;
  const actor = { kind: 'human' as const, id: 'human:test' };
  beforeAll(async () => {
    setup = await setupTestDB();
  });
  afterAll(async () => {
    await setup?.cleanup();
  });

  async function fixture(
    initial: Record<string, unknown> = { product: { title: 'base', status: 'draft' }, keep: 1 }
  ) {
    const projectId = (await insertProject(setup.db, { name: 'Reconciliation' })).projectId;
    await insertBranch(setup.db, { projectId, name: 'main' });
    const advance = async (value: Record<string, unknown>) => {
      const head = await getTransitionRefHead(setup.db, { projectId, refName: 'main' });
      return commitRepositoryYOpsState({
        db: setup.db,
        projectId,
        refName: 'main',
        expectedHead: head.head,
        target: createYOpsState(value),
        actor,
      });
    };
    const base = await advance(initial);
    const workspaceId = 'workspace_branch:main';
    const draft = await upsertWorkspaceDraft(setup.db, {
      project_id: projectId,
      workspace_id: workspaceId,
      title: 'Main',
      target_branch: 'main',
      workspace_state: {
        targetBranch: 'main',
        sourceBundle: [{ id: 'source:keep' }],
        schemaBindings: [],
      },
    });
    const init = await initializeWorkspaceAuthoring(setup.db, {
      projectId,
      workspaceId,
      expectedWorkspaceRevision: draft.revision,
      expectedRefHead: base.commitDigest,
      actionId: 'init',
      actor,
    });
    const publish = async (value: string) =>
      publishWorkspaceAuthoringAction(setup.db, {
        projectId,
        workspaceId,
        actor,
        channel: 'manual',
        actionId: 'edit',
        operations: [{ set: { path: 'product/title', value } }],
        expectedRevision: 0,
        expectedWorkspaceRevision: init.draft.revision,
        expectedRefHead: base.commitDigest,
      });
    const read = () => findWorkspaceDraft(setup.db, projectId, workspaceId);
    return { projectId, workspaceId, base, advance, init, publish, read };
  }

  it('merges independent fields and preserves deletions, identical edits and null', () => {
    expect(
      reconcileDocuments({ a: 1, b: 1, c: 1 }, { a: 2, c: null }, { a: 1, b: 1, c: 1, d: 3 })
    ).toEqual({ current: { a: 2, c: null, d: 3 }, conflicts: [] });
    expect(reconcileDocuments({ a: 1 }, { a: 2 }, { a: 2 }).conflicts).toEqual([]);
    expect(reconcileDocuments({ a: { b: 1 } }, {}, { a: { b: 2 } }).conflicts).toMatchObject([
      { path: '/a' },
    ]);
    expect(reconcileDocuments({ a: [1] }, { a: [1, 2] }, { a: [0, 1] }).conflicts).toMatchObject([
      { path: '/a' },
    ]);
    const dangerous = JSON.parse('{"__proto__":{"old":1}}');
    expect(reconcileDocuments(dangerous, {}, dangerous).current).toEqual({});
  });

  it('merges named list items one by one without guessing a name', () => {
    const tree = (audience: string, outcome: string) => ({
      content: {
        trees: [{ key: 'prd', children: [{ key: 'summary', slots: { audience, outcome } }] }],
      },
    });
    expect(reconcileDocuments(tree('a', 'b'), tree('mine', 'b'), tree('a', 'theirs'))).toEqual({
      current: tree('mine', 'theirs'),
      conflicts: [],
    });
    const a = { key: 'a', v: 0 },
      b = { key: 'b', v: 0 };
    const mine = [{ ...a, v: 1 }, b];
    const remote = [a, { ...b, v: 2 }];
    const clashes = (list: unknown[], theirs: unknown[]) =>
      reconcileDocuments({ list } as never, { list: mine }, { list: theirs } as never);
    // A name that is used twice names nothing.
    expect(clashes([a, a], remote).conflicts).toMatchObject([{ path: '/list' }]);
    // Only the branch changed the order, and only the draft changed the first item.
    expect(clashes([a, b], [...remote].reverse())).toEqual({
      current: { list: [remote[1], mine[0]] },
      conflicts: [],
    });
    // Both added the second item, with another value.
    expect(clashes([a], remote).conflicts).toMatchObject([
      { path: '/list/1/v', source: 0, target: 2 },
    ]);
  });

  it('previews pending operations without writing and binds the decision to the exact batch', async () => {
    const f = await fixture();
    const next = await f.advance({ product: { title: 'base', status: 'live' }, keep: 1 });
    const input = {
      projectId: f.projectId,
      workspaceId: f.workspaceId,
      expectedWorkspaceRevision: f.init.draft.revision,
      expectedRefHead: next.commitDigest,
      localChanges: {
        expected_revision: 0,
        expected_ref_head: f.base.commitDigest,
        operations: [{ set: { path: 'product/title', value: 'mine' } }],
      },
    };
    const preview = await prepareWorkspaceReconciliation(setup.db, input);
    expect(preview.merged).toEqual({ product: { title: 'mine', status: 'live' }, keep: 1 });
    expect((await f.read())?.revision).toBe(input.expectedWorkspaceRevision);
    const decision = {
      ...input,
      requestId: 'local-sync',
      action: 'adopt' as const,
      actor,
      preparationDigest: preview.preparationDigest,
    };
    await expect(
      decideWorkspaceReconciliation(setup.db, {
        ...decision,
        localChanges: { ...input.localChanges, reason: 'changed' },
      })
    ).rejects.toThrow('preparation changed');
    await expect(
      prepareWorkspaceReconciliation(setup.db, {
        ...input,
        localChanges: { ...input.localChanges, expected_revision: 1 },
      })
    ).rejects.toThrow('basis changed');
    expect((await f.read())?.revision).toBe(input.expectedWorkspaceRevision);
    const result = await decideWorkspaceReconciliation(setup.db, decision);
    expect(result.value.kind).toBe('reconciled');
    expect((await decideWorkspaceReconciliation(setup.db, decision)).value.kind).toBe('reused');
    const ledger = workspaceAuthoringState((await f.read())!.workspace_state!).ledger;
    expect(ledger.actions).toHaveLength(1);
    expect(currentComposition(ledger)).toEqual(preview.merged);
  });

  it('resolves a single field in a keyed list and retains the independent branch change', async () => {
    const doc = (a: number, b: number) => ({ items: [{ key: 'card', slots: { a, b } }] });
    const f = await fixture(doc(1, 0));
    const next = await f.advance(doc(3, 9));
    const input = {
      projectId: f.projectId,
      workspaceId: f.workspaceId,
      expectedWorkspaceRevision: f.init.draft.revision,
      expectedRefHead: next.commitDigest,
      localChanges: {
        expected_revision: 0,
        expected_ref_head: f.base.commitDigest,
        operations: [{ set: { path: 'items/[key=card]/slots/a', value: 2 } }],
      },
    };
    const preview = await prepareWorkspaceReconciliation(setup.db, input);
    expect(preview.conflicts).toMatchObject([
      {
        path: '/items/[key=card]/slots/a',
        kind: 'value',
        base: { value: 1 },
        ours: { value: 2 },
        theirs: { value: 3 },
      },
    ]);
    await decideWorkspaceReconciliation(setup.db, {
      ...input,
      requestId: 'resolve-list',
      actor,
      action: 'resolve',
      preparationDigest: preview.preparationDigest,
      resolutions: [{ conflictId: preview.conflicts[0]!.id, choice: 'custom', value: 4 }],
    });
    expect(
      currentComposition(workspaceAuthoringState((await f.read())!.workspace_state!).ledger)
    ).toEqual(doc(4, 9));
  });

  it('inherits a branch Schema and requires an explicit choice for simultaneous Schema edits', () => {
    const unbound = { status: 'unbound' as const, bindings: [] };
    const branch = {
      status: 'bound' as const,
      bindings: [{ canonicalName: 'product', version: '1' }],
      schemaHash: 'sha256:branch',
      definition: { root: 'product' },
    };
    expect(
      reconcileWorkspaceSchemas({ base: unbound, ours: unbound, theirs: branch })
    ).toMatchObject({ merged: branch, conflict: null });

    const ours = { ...branch, schemaHash: 'sha256:ours' };
    const theirs = { ...branch, schemaHash: 'sha256:theirs' };
    expect(reconcileWorkspaceSchemas({ base: branch, ours, theirs })).toMatchObject({
      merged: ours,
      conflict: { scope: 'schema', kind: 'schema', path: '/schema' },
    });
  });

  it('synchronizes a clean Workspace after a Commit and permits the next edit', async () => {
    const f = await fixture();
    const next = await f.advance({ product: { title: 'remote', status: 'live' }, keep: 1 });
    expect((await readWorkspaceAuthoring(setup.db, f)).synchronization.required).toBe(true);
    await synchronizeCleanBranchWorkspaces(setup.db, {
      projectId: f.projectId,
      refName: 'main',
      refHead: next.commitDigest,
      actor,
    });
    const saved = (await f.read())!;
    const state = workspaceAuthoringState(saved.workspace_state!);
    expect(state.basis.refHead).toBe(next.commitDigest);
    expect(state.ledger.compositionRevision).toBe(0);
    expect(saved.parent_commit_hash).toBe(next.commitDigest);
    expect(saved.committed_as).toBe(f.init.draft.committed_as);
    expect(saved.workspace_state?.sourceBundle).toEqual(f.init.draft.workspace_state?.sourceBundle);
    expect(
      (saved.workspace_state?.authoringReconciliations as Array<{ ledger: unknown }>)[0].ledger
    ).toEqual(f.init.draft.workspace_state?.authoringLedger);
    const edit = await publishWorkspaceAuthoringAction(setup.db, {
      projectId: f.projectId,
      workspaceId: f.workspaceId,
      actor,
      channel: 'manual',
      actionId: 'next-edit',
      operations: [{ set: { path: 'keep', value: 2 } }],
      expectedRevision: 0,
      expectedWorkspaceRevision: saved.revision,
      expectedRefHead: next.commitDigest,
    });
    expect(edit.value.kind).toBe('published');
    expect(
      (await getTransitionRefHead(setup.db, { projectId: f.projectId, refName: 'main' })).head
    ).toBe(next.commitDigest);
  });

  it('leaves a finished Workspace as it was when the branch moves on', async () => {
    const f = await fixture();
    const workspaceId = 'workspace_finished';
    await upsertWorkspaceDraft(setup.db, {
      project_id: f.projectId,
      workspace_id: workspaceId,
      title: 'Finished',
      target_branch: 'main',
      parent_commit_hash: f.base.commitDigest,
      workspace_state: {
        targetBranch: 'main',
        schemaBindings: [],
        status: 'committed',
        lastCommitHash: f.base.commitDigest,
      },
    });
    const before = await findWorkspaceDraft(setup.db, f.projectId, workspaceId);
    const next = await f.advance({ product: { title: 'later', status: 'live' }, keep: 3 });

    await synchronizeCleanBranchWorkspaces(setup.db, {
      projectId: f.projectId,
      refName: 'main',
      refHead: next.commitDigest,
      actor,
    });

    expect(await findWorkspaceDraft(setup.db, f.projectId, workspaceId)).toEqual(before);
  });

  it('initializes an untouched Workspace from the latest committed Content and Schema', async () => {
    const f = await fixture();
    const workspaceId = 'workspace_branch:main:human:other';
    await upsertWorkspaceDraft(setup.db, {
      project_id: f.projectId,
      workspace_id: workspaceId,
      title: 'Other collaborator',
      target_branch: 'main',
      parent_commit_hash: f.base.commitDigest,
      workspace_state: { targetBranch: 'main', schemaBindings: [] },
    });
    const next = await f.advance({ product: { title: 'shared', status: 'live' }, keep: 2 });

    await synchronizeCleanBranchWorkspaces(setup.db, {
      projectId: f.projectId,
      refName: 'main',
      refHead: next.commitDigest,
      actor,
    });

    const saved = (await findWorkspaceDraft(setup.db, f.projectId, workspaceId))!;
    const state = workspaceAuthoringState(saved.workspace_state!);
    expect(state.basis.refHead).toBe(next.commitDigest);
    expect(currentComposition(state.ledger)).toEqual({
      product: { title: 'shared', status: 'live' },
      keep: 2,
    });
    expect(saved.parent_commit_hash).toBe(next.commitDigest);
    expect(saved.workspace_state?.workspaceSchemaBase).toMatchObject({
      refHead: next.commitDigest,
      snapshot: { status: 'unbound', schemaHash: null, bindings: [] },
    });
  });

  it('fast-forwards an untouched Workspace on first use after another collaborator commits', async () => {
    const f = await fixture();
    const workspaceId = 'workspace_branch:main:human:late';
    const draft = await upsertWorkspaceDraft(setup.db, {
      project_id: f.projectId,
      workspace_id: workspaceId,
      title: 'Late collaborator',
      target_branch: 'main',
      parent_commit_hash: f.base.commitDigest,
      workspace_state: {
        targetBranch: 'main',
        schemaBindings: [{ canonicalName: 't3x/prd', version: 'v2', mode: 'pinned' }],
      },
    });
    const next = await f.advance({ product: { title: 'shared', status: 'live' }, keep: 3 });

    const initialized = await initializeWorkspaceAuthoring(setup.db, {
      projectId: f.projectId,
      workspaceId,
      expectedWorkspaceRevision: draft.revision,
      expectedRefHead: f.base.commitDigest,
      actionId: 'late-init',
      actor,
    });

    expect(initialized.value.basis.refHead).toBe(next.commitDigest);
    expect(currentComposition(initialized.value.ledger)).toEqual({
      product: { title: 'shared', status: 'live' },
      keep: 3,
    });
    expect(initialized.draft.parent_commit_hash).toBe(next.commitDigest);
    expect(initialized.draft.workspace_state?.schemaBindings).toMatchObject([
      { canonicalName: 't3x/prd', version: 'v2' },
    ]);
    expect(initialized.draft.workspace_state?.workspaceSchemaBase).toMatchObject({
      refHead: next.commitDigest,
      snapshot: { status: 'bound' },
    });
    const retried = await initializeWorkspaceAuthoring(setup.db, {
      projectId: f.projectId,
      workspaceId,
      expectedWorkspaceRevision: draft.revision,
      expectedRefHead: f.base.commitDigest,
      actionId: 'late-init',
      actor,
    });
    expect(retried.draft.revision).toBe(initialized.draft.revision);
  });

  it('restores the committed Schema when Content is already at the current head', async () => {
    const f = await fixture();
    const workspaceId = 'workspace_branch:main:human:same-head';
    const draft = await upsertWorkspaceDraft(setup.db, {
      project_id: f.projectId,
      workspace_id: workspaceId,
      title: 'Same-head collaborator',
      target_branch: 'main',
      parent_commit_hash: f.base.commitDigest,
      workspace_state: {
        targetBranch: 'main',
        schemaBindings: [{ canonicalName: 't3x/prd', version: 'v2', mode: 'pinned' }],
      },
    });

    const initialized = await initializeWorkspaceAuthoring(setup.db, {
      projectId: f.projectId,
      workspaceId,
      expectedWorkspaceRevision: draft.revision,
      expectedRefHead: f.base.commitDigest,
      actionId: 'same-head-init',
      actor,
    });

    expect(initialized.draft.workspace_state?.schemaBindings).toMatchObject([
      { canonicalName: 't3x/prd', version: 'v2' },
    ]);
    expect(initialized.draft.workspace_state?.workspaceSchemaBase).toMatchObject({
      refHead: f.base.commitDigest,
      snapshot: {
        status: 'bound',
        bindings: [{ canonicalName: 't3x/prd', version: 'v2' }],
      },
    });

    const damaged = await transactWorkspaceAuthoring(
      setup.db,
      { projectId: f.projectId, workspaceId, refName: 'main' },
      async (_tx, current) => ({
        workspace: { ...current.workspace_state!, schemaBindings: [] },
        value: null,
      })
    );
    const repairedRevision = await ensureWorkspaceAuthoringSchema(setup.db, {
      projectId: f.projectId,
      workspaceId,
      expectedRevision: damaged.draft.revision,
    });
    const repaired = (await findWorkspaceDraft(setup.db, f.projectId, workspaceId))!;
    expect(repairedRevision).toBe(repaired.revision);
    expect(repaired.workspace_state?.schemaBindings).toMatchObject([
      { canonicalName: 't3x/prd', version: 'v2' },
    ]);
  });

  it('does not fast-forward an uninitialized Workspace with local edits', async () => {
    const f = await fixture();
    const workspaceId = 'workspace_branch:main:human:dirty';
    const draft = await upsertWorkspaceDraft(setup.db, {
      project_id: f.projectId,
      workspace_id: workspaceId,
      title: 'Dirty collaborator',
      target_branch: 'main',
      parent_commit_hash: f.base.commitDigest,
      workspace_state: {
        targetBranch: 'main',
        schemaBindings: [],
        yopsDraft: { operations: [{ set: { path: 'keep', value: 9 } }] },
      },
    });
    await f.advance({ product: { title: 'shared', status: 'live' }, keep: 3 });

    await expect(
      initializeWorkspaceAuthoring(setup.db, {
        projectId: f.projectId,
        workspaceId,
        expectedWorkspaceRevision: draft.revision,
        expectedRefHead: f.base.commitDigest,
        actionId: 'dirty-init',
        actor,
      })
    ).rejects.toThrow('reconcile the existing Draft');
    expect(await findWorkspaceDraft(setup.db, f.projectId, workspaceId)).toEqual(draft);
  });

  it('leaves dirty Workspaces intact during merge and explicitly carries edits forward with an immutable archive', async () => {
    const f = await fixture();
    await f.publish('local');
    const before = (await f.read())!;
    const next = await f.advance({ product: { title: 'base', status: 'live' }, keep: 1 });
    await synchronizeCleanBranchWorkspaces(setup.db, {
      projectId: f.projectId,
      refName: 'main',
      refHead: next.commitDigest,
      actor,
    });
    expect(await f.read()).toEqual(before);
    const input = {
      projectId: f.projectId,
      workspaceId: f.workspaceId,
      requestId: 'sync',
      actor,
      expectedWorkspaceRevision: before.revision,
      expectedRefHead: next.commitDigest,
    };
    const result = await reconcileWorkspaceAuthoring(setup.db, input);
    const saved = result.draft.workspace_state!;
    expect(currentComposition(workspaceAuthoringState(saved).ledger)).toEqual({
      product: { title: 'local', status: 'live' },
      keep: 1,
    });
    expect((saved.authoringReconciliations as unknown[])[0]).toMatchObject({
      ledger: before.workspace_state?.authoringLedger,
      basis: before.workspace_state?.authoringBasis,
    });
    expect((await reconcileWorkspaceAuthoring(setup.db, input)).value.kind).toBe('reused');
    expect((await f.read())?.revision).toBe(result.draft.revision);
    await expect(
      reconcileWorkspaceAuthoring(setup.db, { ...input, expectedRefHead: null })
    ).rejects.toThrow('different facts');
  });

  it('leaves a Schema-only Draft pending instead of blocking another Commit', async () => {
    const f = await fixture();
    const before = (await f.read())!;
    const dirty = await saveWorkspaceSchemaPreparation(setup.db, {
      projectId: f.projectId,
      workspaceId: f.workspaceId,
      expectedRevision: before.revision,
      schemaEditCandidate: { candidateId: 'schema-draft', revision: 1 },
    });
    const next = await f.advance({ product: { title: 'remote', status: 'live' }, keep: 1 });

    await synchronizeCleanBranchWorkspaces(setup.db, {
      projectId: f.projectId,
      refName: 'main',
      refHead: next.commitDigest,
      actor,
    });

    expect(await f.read()).toEqual(dirty);
  });

  it('rejects overlapping edits, stale Workspace revisions and changed heads without losing anything', async () => {
    const f = await fixture();
    await f.publish('local');
    const before = (await f.read())!;
    const next = await f.advance({ product: { title: 'remote', status: 'live' }, keep: 1 });
    const input = {
      projectId: f.projectId,
      workspaceId: f.workspaceId,
      requestId: 'sync',
      actor,
      expectedWorkspaceRevision: before.revision,
      expectedRefHead: next.commitDigest,
    };
    await expect(reconcileWorkspaceAuthoring(setup.db, input)).rejects.toThrow('/product/title');
    await expect(
      reconcileWorkspaceAuthoring(setup.db, {
        ...input,
        expectedWorkspaceRevision: before.revision - 1,
      })
    ).rejects.toThrow();
    await expect(
      reconcileWorkspaceAuthoring(setup.db, { ...input, expectedRefHead: f.base.commitDigest })
    ).rejects.toThrow('changed again');
    expect(await f.read()).toEqual(before);
    await expect(
      transactWorkspaceReconciliation(setup.db, { ...f, refName: 'main' }, async () => ({
        workspace: { ...before.workspace_state, authoringReconciliations: [] },
        value: null,
      }))
    ).rejects.toThrow('preserve');
  });

  it('previews Base/Ours/Theirs and records explicit cancel, adopt and discard decisions', async () => {
    const adopt = await fixture();
    await adopt.publish('local');
    let before = (await adopt.read())!;
    const advanced = await adopt.advance({
      product: { title: 'base', status: 'live' },
      keep: 1,
    });
    let preview = await prepareWorkspaceReconciliation(setup.db, {
      projectId: adopt.projectId,
      workspaceId: adopt.workspaceId,
      expectedWorkspaceRevision: before.revision,
      expectedRefHead: advanced.commitDigest,
    });
    expect(preview).toMatchObject({
      workspaceRevision: before.revision,
      baseHead: adopt.base.commitDigest,
      currentRefHead: advanced.commitDigest,
      ours: { product: { title: 'local', status: 'draft' }, keep: 1 },
      theirs: { product: { title: 'base', status: 'live' }, keep: 1 },
      merged: { product: { title: 'local', status: 'live' }, keep: 1 },
      conflicts: [],
    });
    expect(preview.preparationDigest).toMatch(/^sha256:[0-9a-f]{64}$/);

    const cancelInput = {
      projectId: adopt.projectId,
      workspaceId: adopt.workspaceId,
      requestId: 'cancel-sync',
      actor,
      expectedWorkspaceRevision: before.revision,
      expectedRefHead: advanced.commitDigest,
      preparationDigest: preview.preparationDigest,
      action: 'cancel' as const,
    };
    const cancelled = await decideWorkspaceReconciliation(setup.db, cancelInput);
    expect(cancelled.value.kind).toBe('cancelled');
    expect(workspaceAuthoringState(cancelled.draft.workspace_state!).basis.refHead).toBe(
      adopt.base.commitDigest
    );
    expect((await decideWorkspaceReconciliation(setup.db, cancelInput)).value.kind).toBe('reused');

    before = (await adopt.read())!;
    preview = await prepareWorkspaceReconciliation(setup.db, {
      projectId: adopt.projectId,
      workspaceId: adopt.workspaceId,
      expectedWorkspaceRevision: before.revision,
      expectedRefHead: advanced.commitDigest,
    });
    const adopted = await decideWorkspaceReconciliation(setup.db, {
      ...cancelInput,
      requestId: 'adopt-sync',
      expectedWorkspaceRevision: before.revision,
      preparationDigest: preview.preparationDigest,
      action: 'adopt',
    });
    expect(adopted.value.kind).toBe('reconciled');
    expect(
      currentComposition(workspaceAuthoringState(adopted.draft.workspace_state!).ledger)
    ).toEqual(preview.merged);

    const discard = await fixture();
    await discard.publish('local');
    const discardBefore = (await discard.read())!;
    const discardHead = await discard.advance({
      product: { title: 'remote', status: 'live' },
      keep: 1,
    });
    const conflicting = await prepareWorkspaceReconciliation(setup.db, {
      projectId: discard.projectId,
      workspaceId: discard.workspaceId,
      expectedWorkspaceRevision: discardBefore.revision,
      expectedRefHead: discardHead.commitDigest,
    });
    expect(conflicting.conflicts).toHaveLength(1);
    expect(conflicting.conflicts[0]).toMatchObject({ path: '/product/title' });
    await expect(
      decideWorkspaceReconciliation(setup.db, {
        projectId: discard.projectId,
        workspaceId: discard.workspaceId,
        requestId: 'adopt-conflict',
        actor,
        expectedWorkspaceRevision: discardBefore.revision,
        expectedRefHead: discardHead.commitDigest,
        preparationDigest: conflicting.preparationDigest,
        action: 'adopt',
      })
    ).rejects.toBeInstanceOf(WorkspaceReconciliationConflictError);
    const discarded = await decideWorkspaceReconciliation(setup.db, {
      projectId: discard.projectId,
      workspaceId: discard.workspaceId,
      requestId: 'discard-conflict',
      actor,
      expectedWorkspaceRevision: discardBefore.revision,
      expectedRefHead: discardHead.commitDigest,
      preparationDigest: conflicting.preparationDigest,
      action: 'discard',
    });
    expect(discarded.value.kind).toBe('discarded');
    expect(
      currentComposition(workspaceAuthoringState(discarded.draft.workspace_state!).ledger)
    ).toEqual(conflicting.theirs);
  });

  it('rejects a stale explicit preview when the Workspace revision or branch head changes', async () => {
    const f = await fixture();
    await f.publish('local');
    const before = (await f.read())!;
    const firstAdvance = await f.advance({
      product: { title: 'base', status: 'live' },
      keep: 1,
    });
    await expect(
      prepareWorkspaceReconciliation(setup.db, {
        projectId: f.projectId,
        workspaceId: f.workspaceId,
        expectedWorkspaceRevision: before.revision - 1,
        expectedRefHead: firstAdvance.commitDigest,
      })
    ).rejects.toThrow();
    const preview = await prepareWorkspaceReconciliation(setup.db, {
      projectId: f.projectId,
      workspaceId: f.workspaceId,
      expectedWorkspaceRevision: before.revision,
      expectedRefHead: firstAdvance.commitDigest,
    });
    await f.advance({
      product: { title: 'base', status: 'live' },
      keep: 2,
    });
    await expect(
      decideWorkspaceReconciliation(setup.db, {
        projectId: f.projectId,
        workspaceId: f.workspaceId,
        requestId: 'stale-preview',
        actor,
        expectedWorkspaceRevision: before.revision,
        expectedRefHead: firstAdvance.commitDigest,
        preparationDigest: preview.preparationDigest,
        action: 'adopt',
      })
    ).rejects.toThrow('changed again');
    expect(await f.read()).toEqual(before);
  });

  it('refuses automatic synchronization when the target ref no longer descends from the Draft Base', async () => {
    const f = await fixture();
    await f.publish('local');
    const before = (await f.read())!;
    await insertBranch(setup.db, { projectId: f.projectId, name: 'unrelated' });
    const unrelated = await commitRepositoryYOpsState({
      db: setup.db,
      projectId: f.projectId,
      refName: 'unrelated',
      expectedHead: null,
      target: createYOpsState({ product: { title: 'unrelated' } }),
      actor,
    });
    await setup.db
      .update(branches)
      .set({ headCommitHash: unrelated.commitDigest })
      .where(and(eq(branches.projectId, f.projectId), eq(branches.name, 'main')));
    await expect(
      prepareWorkspaceReconciliation(setup.db, {
        projectId: f.projectId,
        workspaceId: f.workspaceId,
        expectedWorkspaceRevision: before.revision,
        expectedRefHead: unrelated.commitDigest,
      })
    ).rejects.toThrow('diverged from the Draft Base');
    expect(await f.read()).toEqual(before);
  });

  it('asks only about the list item that one side removed and the other changed', async () => {
    const card = (key: string, v: number) => ({ key, v });
    const f = await fixture({ items: [card('a', 1), card('b', 1), card('c', 1)] });
    const next = await f.advance({ items: [card('a', 1), card('b', 2), card('c', 3)] });
    const input = {
      projectId: f.projectId,
      workspaceId: f.workspaceId,
      expectedWorkspaceRevision: f.init.draft.revision,
      expectedRefHead: next.commitDigest,
      localChanges: {
        expected_revision: 0,
        expected_ref_head: f.base.commitDigest,
        operations: [{ drop: { path: 'items/[key=b]' } }],
      },
    };
    const preview = await prepareWorkspaceReconciliation(setup.db, input);
    expect(preview.conflicts).toMatchObject([
      {
        path: '/items/[key=b]',
        kind: 'delete_modify',
        ours: { present: false },
        theirs: { present: true, value: card('b', 2) },
      },
    ]);
    await decideWorkspaceReconciliation(setup.db, {
      ...input,
      requestId: 'keep-removed',
      actor,
      action: 'resolve',
      preparationDigest: preview.preparationDigest,
      resolutions: [{ conflictId: preview.conflicts[0]!.id, choice: 'ours' }],
    });
    expect(
      currentComposition(workspaceAuthoringState((await f.read())!.workspace_state!).ledger)
    ).toEqual({ items: [card('a', 1), card('c', 3)] });
  });

  it('resolves every structured conflict explicitly and validates the complete result before applying', async () => {
    const projectId = (await insertProject(setup.db, { name: 'Validated resolution' })).projectId;
    await insertBranch(setup.db, { projectId, name: 'main' });
    const material = await createMaterial(setup.db, {
      project_id: projectId,
      source_type: 'document',
      title: 'prd.md',
      content_text: 'Evidence for the complete PRD fixture.',
      content_hash: 'resolution-evidence',
    });
    const baseCandidate = structuredClone(t3xPrdP0Fixtures.validCandidateTree);
    const base = await commitRepositoryYOpsState({
      db: setup.db,
      projectId,
      refName: 'main',
      expectedHead: null,
      target: createYOpsState({ candidate: baseCandidate }),
      actor,
    });
    const workspaceId = 'workspace_validated_resolution';
    const draft = await upsertWorkspaceDraft(setup.db, {
      project_id: projectId,
      workspace_id: workspaceId,
      title: 'Validated resolution',
      target_branch: 'main',
      workspace_state: {
        targetBranch: 'main',
        schemaBindings: [
          {
            canonicalName: 't3x/prd',
            schemaName: 'Candidate Schema',
            version: 'v2',
          },
        ],
        sourceBundle: [
          {
            id: `material:${material.id}`,
            materialId: material.id,
            contentHash: material.content_hash,
          },
        ],
      },
    });
    const initialized = await initializeWorkspaceAuthoring(setup.db, {
      projectId,
      workspaceId,
      expectedWorkspaceRevision: draft.revision,
      expectedRefHead: base.commitDigest,
      actionId: 'init-resolution',
      actor,
    });
    const local = await publishWorkspaceAuthoringAction(setup.db, {
      projectId,
      workspaceId,
      actor,
      channel: 'manual',
      actionId: 'local-priority',
      operations: [
        {
          set: {
            path: 'candidate/requirements/schema_contract/priority',
            value: 'should',
          },
        },
      ],
      expectedRevision: 0,
      expectedWorkspaceRevision: initialized.draft.revision,
      expectedRefHead: base.commitDigest,
    });
    const remoteCandidate = structuredClone(baseCandidate);
    remoteCandidate.requirements.schema_contract.priority = 'could';
    const remote = await commitRepositoryYOpsState({
      db: setup.db,
      projectId,
      refName: 'main',
      expectedHead: base.commitDigest,
      target: createYOpsState({ candidate: remoteCandidate }),
      actor,
    });
    const preview = await prepareWorkspaceReconciliation(setup.db, {
      projectId,
      workspaceId,
      expectedWorkspaceRevision: local.draft.revision,
      expectedRefHead: remote.commitDigest,
    });
    expect(preview.conflicts).toHaveLength(1);
    expect(preview.conflicts[0]).toMatchObject({
      path: '/candidate/requirements/schema_contract/priority',
      kind: 'value',
      base: { present: true, source: 'base', value: 'must' },
      ours: { present: true, source: 'workspace_draft', value: 'should' },
      theirs: { present: true, source: 'branch', value: 'could' },
    });
    const conflictId = preview.conflicts[0]!.id;
    await expect(
      decideWorkspaceReconciliation(setup.db, {
        projectId,
        workspaceId,
        requestId: 'incomplete-resolution',
        actor,
        expectedWorkspaceRevision: local.draft.revision,
        expectedRefHead: remote.commitDigest,
        preparationDigest: preview.preparationDigest,
        action: 'resolve',
        resolutions: [],
      })
    ).rejects.toThrow('Every conflict requires a resolution');
    await expect(
      decideWorkspaceReconciliation(setup.db, {
        projectId,
        workspaceId,
        requestId: 'invalid-resolution',
        actor,
        expectedWorkspaceRevision: local.draft.revision,
        expectedRefHead: remote.commitDigest,
        preparationDigest: preview.preparationDigest,
        action: 'resolve',
        resolutions: [{ conflictId, choice: 'custom', value: 'critical' }],
      })
    ).rejects.toBeInstanceOf(WorkspaceReconciliationValidationError);
    expect((await findWorkspaceDraft(setup.db, projectId, workspaceId))?.revision).toBe(
      local.draft.revision
    );
    const resolved = await decideWorkspaceReconciliation(setup.db, {
      projectId,
      workspaceId,
      requestId: 'valid-resolution',
      actor,
      expectedWorkspaceRevision: local.draft.revision,
      expectedRefHead: remote.commitDigest,
      preparationDigest: preview.preparationDigest,
      action: 'resolve',
      resolutions: [{ conflictId, choice: 'ours' }],
    });
    expect(resolved.value.kind).toBe('resolved');
    expect(
      currentComposition(workspaceAuthoringState(resolved.draft.workspace_state!).ledger)
    ).toMatchObject({ candidate: { requirements: { schema_contract: { priority: 'should' } } } });
    expect(
      (
        resolved.draft.workspace_state?.authoringReconciliations as Array<Record<string, unknown>>
      ).at(-1)
    ).toMatchObject({
      outcome: 'resolve',
      conflictIds: [conflictId],
      resolutions: [{ conflictId, choice: 'ours' }],
      actor,
    });
  });
});
